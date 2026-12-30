// Trợ lý AI + RAG: nhà cung cấp xoay khóa, tri thức dùng chung / riêng, phân quyền, MCP, chat nhân viên và bệnh nhân.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { startPA, client } = require('./pa_helper');

async function sys(base) {
  const c = client(base);
  assert.equal((await c.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
  return c;
}
const addMock = async (a) => {
  const r = await a.post('/api/platform/ai/providers', { provider: 'mock', label: 'Mock', api_key: '', model: 'mock' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};

test('AI: thêm khóa (mã hóa), trạng thái, tri thức RAG và chat có công cụ', async () => {
  const s = await startPA({ clinics: ['PKA', 'PKB'] });
  try {
    const a = await sys(s.base);
    await addMock(a);
    const st = await a.get('/api/platform/ai/status');
    assert.equal(st.status, 200);
    assert.ok(st.data.providers.some((p) => p.provider === 'mock'));
    const raw = s.p.pdb.all('SELECT * FROM ai_providers');
    assert.ok(!JSON.stringify(raw).includes('mock-key'));

    const chu = await s.staff('PKA', 'chu');
    const ktv = await s.staff('PKA', 'ktv');
    const doc = await chu.post('/api/ai/knowledge', {
      scope: 'global', category: 'medical', audience: 'all', title: 'Sốt xuất huyết: dấu hiệu cần đi khám',
      body: 'Sốt xuất huyết dengue có thể gây đau đầu, đau sau hốc mắt, buồn nôn, xuất huyết. Người bệnh cần đi khám khi có dấu hiệu nặng.',
      source_name: 'Tài liệu thử', source_url: 'https://example.com/sot-xuat-huyet',
    });
    assert.equal(doc.status, 200, JSON.stringify(doc.data));
    assert.equal(doc.data.scope, 'global');
    assert.equal((await ktv.post('/api/ai/knowledge', { scope: 'global', category: 'medical', title: 'Không được thêm', body: 'Nội dung đủ dài để thử quyền.' })).status, 403);
    const badId = await chu.post('/api/ai/knowledge', { scope: 'global', category: 'medical', title: 'Có số điện thoại', body: 'Liên hệ 0912345678 để biết thêm.' });
    assert.equal(badId.status, 400, JSON.stringify(badId.data));

    const chat = await chu.post('/api/ai/chat', { message: 'TOOL:knowledge_search {"query":"sot xuat huyet dau dau"}' });
    assert.equal(chat.status, 200, JSON.stringify(chat.data));
    assert.equal(chat.data.pending.length, 0);
    assert.ok(chat.data.sources.some((x) => /Sốt xuất huyết/.test(x.title)), JSON.stringify(chat.data.sources));
    assert.match(chat.data.text, /Kết quả công cụ/);
    const conv = await chu.get('/api/ai/conversations/' + chat.data.conversation_id);
    assert.equal(conv.status, 200);
    assert.equal(conv.data.messages.length, 2);
    await a.put('/api/platform/ai/settings', { patient_context: 0 });
    const blocked = await chu.post('/api/ai/chat', { message: 'TOOL:patient_lookup {"query":"Nguyen"}' });
    assert.equal(blocked.status, 200);
    assert.match(blocked.data.text, /tắt việc AI đọc dữ liệu bệnh nhân/);
    await a.put('/api/platform/ai/settings', { patient_context: 1 });

    const upd = await chu.put(`/api/ai/knowledge/${doc.data.id}`, { title: 'Sốt xuất huyết: bản đã sửa', body: 'Nội dung đã sửa đủ dài để kiểm tra cập nhật tri thức và chỉ mục tìm kiếm.' });
    assert.equal(upd.status, 200, JSON.stringify(upd.data));
    assert.equal(upd.data.title, 'Sốt xuất huyết: bản đã sửa');
    assert.ok((await chu.get('/api/ai/knowledge')).data.items.some((x) => x.title === 'Sốt xuất huyết: bản đã sửa'));
    const del = await chu.del(`/api/ai/knowledge/${doc.data.id}`);
    assert.equal(del.status, 200, JSON.stringify(del.data));
    assert.ok(!(await chu.get('/api/ai/knowledge')).data.items.some((x) => x.id === doc.data.id));
  } finally { await s.stop(); }
});

test('AI: tri thức doanh thu/nhân sự chỉ ở phòng khám, không lộ sang phòng khác', async () => {
  const s = await startPA({ clinics: ['PKA', 'PKB'] });
  try {
    await addMock(await sys(s.base));
    const chuA = await s.staff('PKA', 'chu');
    const hrA = await s.staff('PKA', 'quanly');
    const chuB = await s.staff('PKB', 'chu');
    const r = await hrA.post('/api/ai/knowledge', { scope: 'clinic', category: 'hr', title: 'Quy trình nghỉ phép PKA', body: 'Nhân viên gửi đơn trước ba ngày làm việc. Quản lý duyệt trên phần mềm.' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const listA = await chuA.get('/api/ai/knowledge');
    assert.ok(listA.data.items.some((x) => x.title === 'Quy trình nghỉ phép PKA'));
    const listB = await chuB.get('/api/ai/knowledge');
    assert.ok(!listB.data.items.some((x) => x.title === 'Quy trình nghỉ phép PKA'));
    // Tìm trực tiếp trong dịch vụ cũng không vượt phòng khám.
    const ai = s.p.tenants.open('PKB').app.ctx.platform.services.ai;
    const hits = ai.rag.search({ tenant: 'PKB', realm: 'staff', roles: ['hr'], query: 'nghi phep' });
    assert.ok(!hits.some((h) => h.title === 'Quy trình nghỉ phép PKA'));
  } finally { await s.stop(); }
});

test('AI: bệnh nhân hỏi lịch, đặt lịch qua bước xác nhận', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    await addMock(await sys(s.base));
    const bn = await s.patient('0901234567', { full_name: 'Bệnh Nhân Thử', dob: '1990-01-15', gender: 'female' });
    const me = await bn.me();
    const profileId = me.profiles[0].id;
    const d = new Date(Date.now() + 2 * 864e5);
    while (d.getDay() === 0) d.setDate(d.getDate() + 1);
    const day = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const start = `${day}T09:00`;
    const chat = await bn.post('/api/patient/ai/chat', { message: 'TOOL:book_appointment ' + JSON.stringify({ clinic_code: 'PKA', start_at: start, reason: 'Khám tổng quát' }), profile_id: profileId });
    assert.equal(chat.status, 200, JSON.stringify(chat.data));
    assert.equal(chat.data.pending.length, 1, JSON.stringify(chat.data));
    const p = chat.data.pending[0];
    assert.match(p.summary, /PKA/);
    const done = await bn.post('/api/patient/ai/confirm', { id: p.id, profile_id: profileId, consent_version: '1.0' });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.ok(done.data.appointment?.code);
  } finally { await s.stop(); }
});

test('AI: MCP cần token; tools/list và knowledge_search chạy', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const a = await sys(s.base);
    await addMock(a);
    const chu = await s.staff('PKA', 'chu');
    await chu.post('/api/ai/knowledge', { scope: 'global', category: 'medical', audience: 'all', title: 'Vitamin D', body: 'Vitamin D cần cho xương. Thiếu kéo dài có thể gây yếu cơ và loãng xương.' });
    const t = await a.post('/api/platform/ai/mcp-tokens', { label: 'test', can_write: 1 });
    assert.equal(t.status, 200);
    const token = t.data.token;
    const anon = client(s.base);
    assert.equal((await anon.post('/api/platform/ai/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 401);
    const list = await anon.post('/api/platform/ai/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { Authorization: 'Bearer ' + token });
    assert.equal(list.status, 200, JSON.stringify(list.data));
    assert.ok(list.data.result.tools.some((x) => x.name === 'knowledge_search'));
    const call = await anon.post('/api/platform/ai/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'knowledge_search', arguments: { query: 'vitamin d xuong' } } }, { Authorization: 'Bearer ' + token });
    assert.equal(call.status, 200);
    assert.match(call.data.result.content[0].text, /Vitamin D/);
  } finally { await s.stop(); }
});

test('AI: lỗi dịch vụ trả đúng mã, không thành 500', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const chu = await s.staff('PKA', 'chu');
    const bad = await chu.post('/api/ai/knowledge', { scope: 'clinic', category: 'medical', title: 'x', body: 'ngắn' });
    assert.equal(bad.status, 400, JSON.stringify(bad.data));
    const conv = await chu.get('/api/ai/conversations/deadbeef');
    assert.equal(conv.status, 404, JSON.stringify(conv.data));
    const cf = await chu.post('/api/ai/confirm', { id: 'deadbeef' });
    assert.equal(cf.status, 404, JSON.stringify(cf.data));
  } finally { await s.stop(); }
});

test('AI: Gemini native generateContent + function call', async () => {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ functionCall: { name: 'knowledge_search', args: { query: 'sot' } } }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 } }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const old = process.env.AI_ALLOW_LOCAL;
  process.env.AI_ALLOW_LOCAL = '1';
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const a = await sys(s.base);
    const base = `http://127.0.0.1:${srv.address().port}`;
    await a.post('/api/platform/ai/providers', { provider: 'gemini', label: 'gem', api_key: 'k', model: 'gemini-test', base_url: base });
    const ai = s.p.tenants.open('PKA').app.ctx.platform.services.ai;
    const r = await ai.providers.complete({ messages: [{ role: 'user', content: 'tìm sốt' }], tools: [{ name: 'knowledge_search', description: 'tìm', parameters: { type: 'object', properties: { query: { type: 'string' } } } }] });
    assert.equal(r.provider, 'gemini');
    assert.equal(r.toolCalls[0].name, 'knowledge_search');
    assert.deepEqual(r.toolCalls[0].args, { query: 'sot' });
  } finally {
    await s.stop();
    await new Promise((r) => srv.close(r));
    if (old === undefined) delete process.env.AI_ALLOW_LOCAL; else process.env.AI_ALLOW_LOCAL = old;
  }
});

test('AI: Gemini gửi lại thought_signature khi gọi công cụ', async () => {
  const bodies = [];
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      bodies.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (bodies.length === 1) {
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ functionCall: { name: 'knowledge_search', args: { query: 'sot' } }, thoughtSignature: 'SIG-123' }] } }] }));
      } else {
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Đã tìm xong' }] } }] }));
      }
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const old = process.env.AI_ALLOW_LOCAL;
  process.env.AI_ALLOW_LOCAL = '1';
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const a = await sys(s.base);
    const base = `http://127.0.0.1:${srv.address().port}`;
    await a.post('/api/platform/ai/providers', { provider: 'gemini', label: 'gem', api_key: 'k', model: 'gemini-test', base_url: base });
    const ai = s.p.tenants.open('PKA').app.ctx.platform.services.ai;
    const r = await ai.runChat({
      realm: 'staff', tenant: 'PKA', system: 'Bạn là trợ lý.', messages: [{ role: 'user', content: 'tìm sốt' }],
      tools: [{ name: 'knowledge_search', description: 'tìm', parameters: { type: 'object', properties: { query: { type: 'string' } } } }],
      executeTool: async () => ({ ok: true, items: [] }), maxTurns: 3,
    });
    assert.equal(r.text, 'Đã tìm xong');
    assert.equal(bodies.length, 2);
    const callPart = bodies[1].contents.find((c) => c.role === 'model')?.parts?.find((p) => p.functionCall);
    assert.equal(callPart.thoughtSignature, 'SIG-123');
  } finally {
    await s.stop();
    await new Promise((r) => srv.close(r));
    if (old === undefined) delete process.env.AI_ALLOW_LOCAL; else process.env.AI_ALLOW_LOCAL = old;
  }
});

test('AI: xoay khóa khi nhà cung cấp đầu bị 429', async () => {
  const hits = [];
  const mk = (code, body) => http.createServer((req, res) => { hits.push(code); res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); });
  const bad = mk(429, { error: { message: 'rate limited' } });
  const good = mk(200, { choices: [{ message: { content: 'ok từ khóa hai' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
  await new Promise((r) => bad.listen(0, '127.0.0.1', r));
  await new Promise((r) => good.listen(0, '127.0.0.1', r));
  const old = process.env.AI_ALLOW_LOCAL;
  process.env.AI_ALLOW_LOCAL = '1';
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const a = await sys(s.base);
    const base = (srv) => `http://127.0.0.1:${srv.address().port}`;
    await a.post('/api/platform/ai/providers', { provider: 'openai', label: 'bad', api_key: 'k1', model: 'm', base_url: base(bad) });
    await a.post('/api/platform/ai/providers', { provider: 'openai', label: 'good', api_key: 'k2', model: 'm', base_url: base(good) });
    const ai = s.p.tenants.open('PKA').app.ctx.platform.services.ai;
    const r = await ai.providers.complete({ messages: [{ role: 'user', content: 'xin chào' }] });
    assert.equal(r.text, 'ok từ khóa hai');
    assert.ok(hits.includes(429) && hits.includes(200));
  } finally {
    await s.stop();
    await new Promise((r) => bad.close(r)); await new Promise((r) => good.close(r));
    if (old === undefined) delete process.env.AI_ALLOW_LOCAL; else process.env.AI_ALLOW_LOCAL = old;
  }
});