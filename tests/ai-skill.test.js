const test = require('node:test');
const assert = require('node:assert');
const { startPA, client } = require('./pa_helper');

async function sys(base) {
  const c = client(base);
  assert.equal((await c.post('/api/platform/login', { username: 'sysadmin', password: process.env.PLATFORM_ADMIN_PASSWORD })).status, 200);
  return c;
}
async function addMock(a) {
  const r = await a.post('/api/platform/ai/providers', { provider: 'mock', label: 'Mock', api_key: '', model: 'mock' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
}
const longBody = (tail) => 'Tài liệu thử nghiệm RAG. '.repeat(400) + tail + ' Hết phần đuôi.';

test('RAG: sửa tài liệu dài giữ 100% body, FTS, version và audit không chép nội dung', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    await addMock(await sys(s.base));
    const chu = await s.staff('PKA', 'chu');
    const tail = 'xquangdactrung';
    const body = longBody(tail);
    const created = await chu.post('/api/ai/knowledge', {
      scope: 'clinic', category: 'medical', audience: 'staff', title: 'Tài liệu dài', body,
    });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const id = created.data.id;

    const list = await chu.get('/api/ai/knowledge');
    const item = list.data.items.find((x) => x.id === id);
    assert.ok(item);
    assert.equal(item.body, undefined);
    assert.ok(item.preview.length <= 240);
    assert.equal(item.body_length, body.length);

    const detail = await chu.get(`/api/ai/knowledge/${id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.body, body);

    const upd = await chu.put(`/api/ai/knowledge/${id}`, { title: 'Tài liệu dài đã sửa', body: detail.data.body });
    assert.equal(upd.status, 200, JSON.stringify(upd.data));
    assert.equal(upd.data.version, 2);
    const after = await chu.get(`/api/ai/knowledge/${id}`);
    assert.equal(after.data.body, body);
    assert.equal(after.data.version, 2);

    const ai = s.p.tenants.open('PKA').app.ctx.platform.services.ai;
    const hits = ai.rag.search({ tenant: 'PKA', realm: 'staff', roles: ['doctor'], query: tail });
    assert.ok(hits.some((h) => h.id === id), JSON.stringify(hits));

    const db = s.p.tenants.open('PKA').app.ctx.db;
    const row = db.get("SELECT * FROM audit_log WHERE entity = 'ai_knowledge' AND action = 'update' AND entity_id = ? ORDER BY id DESC LIMIT 1", String(id));
    assert.ok(row, 'thiếu audit update');
    const audit = JSON.parse(row.detail);
    assert.equal(audit.version, 2);
    assert.ok(audit.changes.body.to.sha256);
    assert.ok(!JSON.stringify(audit).includes(tail), 'audit không được chép toàn bộ body');
  } finally { await s.stop(); }
});

test('RAG: ma trận clinic/global, tenant A/B và từ chối placeholder', async () => {
  const s = await startPA({ clinics: ['PKA', 'PKB'] });
  try {
    await addMock(await sys(s.base));
    const ownerA = await s.staff('PKA', 'chu');
    const managerA = await s.staff('PKA', 'quanly');
    const managerB = await s.staff('PKB', 'quanly');
    const doctorA = await s.staff('PKA', 'bacsi');
    const accountantA = await s.staff('PKA', 'ketoan');

    const global = await ownerA.post('/api/ai/knowledge', {
      scope: 'global', category: 'medical', audience: 'all', title: 'Tri thức global',
      body: 'Nội dung y khoa dùng chung đủ dài để kiểm tra quyền.',
    });
    assert.equal(global.status, 200, JSON.stringify(global.data));
    const gid = global.data.id;
    assert.equal((await managerA.put(`/api/ai/knowledge/${gid}`, { title: 'Manager sửa global' })).status, 403);
    assert.equal((await managerA.del(`/api/ai/knowledge/${gid}`)).status, 403);
    assert.equal((await doctorA.put(`/api/ai/knowledge/${gid}`, { title: 'Doctor sửa global' })).status, 403);
    assert.equal((await ownerA.put(`/api/ai/knowledge/${gid}`, { body: 'Liên hệ 0912345678 để biết thêm thông tin.' })).status, 400);

    const managerGlobal = await managerA.post('/api/ai/knowledge', {
      scope: 'global', category: 'medical', title: 'Manager thêm global', body: 'Nội dung đủ dài để thêm tri thức global.',
    });
    assert.equal(managerGlobal.status, 200, JSON.stringify(managerGlobal.data));
    assert.equal((await managerA.put(`/api/ai/knowledge/${managerGlobal.data.id}`, { title: 'Manager sửa bài mình' })).status, 403);

    const clinic = await ownerA.post('/api/ai/knowledge', {
      scope: 'clinic', category: 'medical', title: 'Tri thức PKA',
      body: 'Nội dung riêng phòng khám PKA đủ dài để kiểm tra tenant.',
    });
    assert.equal(clinic.status, 200, JSON.stringify(clinic.data));
    const cid = clinic.data.id;
    assert.equal((await managerA.put(`/api/ai/knowledge/${cid}`, { title: 'Manager PKA sửa' })).status, 200);
    assert.equal((await managerB.get(`/api/ai/knowledge/${cid}`)).status, 404);
    assert.equal((await managerB.put(`/api/ai/knowledge/${cid}`, { title: 'Manager PKB sửa' })).status, 404);
    assert.equal((await managerB.del(`/api/ai/knowledge/${cid}`)).status, 404);

    const rev = await accountantA.post('/api/ai/knowledge', {
      scope: 'clinic', category: 'revenue', title: 'Doanh thu PKA', body: 'Kế toán được thêm tri thức doanh thu phòng khám.',
    });
    assert.equal(rev.status, 200, JSON.stringify(rev.data));
    assert.equal((await accountantA.post('/api/ai/knowledge', {
      scope: 'clinic', category: 'hr', title: 'Nhân sự PKA', body: 'Kế toán không được thêm tri thức nhân sự.',
    })).status, 403);
    assert.equal((await accountantA.post('/api/ai/knowledge', {
      scope: 'global', category: 'medical', title: 'Global Kế toán', body: 'Kế toán không được thêm tri thức global.',
    })).status, 403);

    const placeholder = await ownerA.post('/api/ai/knowledge', {
      scope: 'clinic', category: 'medical', title: 'PDF giả',
      body: '[PDF: x.pdf] - Cần PDF parser để đọc nội dung',
    });
    assert.equal(placeholder.status, 400, JSON.stringify(placeholder.data));
  } finally { await s.stop(); }
});

test('Skill: CRUD, quyền clinic/global, tenant và AI chỉ dùng skill bật đúng trigger', async () => {
  const s = await startPA({ clinics: ['PKA', 'PKB'] });
  try {
    await addMock(await sys(s.base));
    const ownerA = await s.staff('PKA', 'chu');
    const managerA = await s.staff('PKA', 'quanly');
    const managerB = await s.staff('PKB', 'quanly');

    assert.equal((await managerA.post('/api/ai/skills', {
      scope: 'global', name: 'Skill global bị cấm', content: 'Quản lý không được tạo skill global.',
    })).status, 403);

    const a = await managerA.post('/api/ai/skills', {
      scope: 'clinic', name: 'Skill PKA', description: 'Hỏi thêm đau họng',
      trigger: 'dau hong', content: 'Hỏi thời gian khởi phát và sốt.', enabled: true,
    });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    const aid = a.data.id;
    assert.equal(a.data.version, 1);

    const g = await ownerA.post('/api/ai/skills', {
      scope: 'global', name: 'Skill global', description: 'Luôn dùng',
      trigger: '', content: 'Luôn hỏi tiền sử dị ứng.', enabled: true,
    });
    assert.equal(g.status, 200, JSON.stringify(g.data));
    const gid = g.data.id;

    const listB = await managerB.get('/api/ai/skills');
    assert.ok(listB.data.items.some((x) => x.id === gid));
    assert.ok(!listB.data.items.some((x) => x.id === aid));
    assert.equal((await managerB.get(`/api/ai/skills/${aid}`)).status, 404);

    const upd = await managerA.put(`/api/ai/skills/${aid}`, {
      scope: 'clinic', name: 'Skill PKA', description: 'Hỏi thêm đau họng',
      trigger: 'dau hong', content: 'Hỏi thời gian khởi phát, sốt và nuốt đau.', enabled: true,
    });
    assert.equal(upd.status, 200, JSON.stringify(upd.data));
    assert.equal(upd.data.version, 2);
    assert.equal((await managerA.put(`/api/ai/skills/${gid}`, { name: 'Sửa global' })).status, 403);
    assert.equal((await managerA.del(`/api/ai/skills/${gid}`)).status, 403);

    const off = await managerA.post('/api/ai/skills', {
      scope: 'clinic', name: 'Skill tắt', trigger: '', content: 'Skill này không được dùng.', enabled: false,
    });
    assert.equal(off.status, 200, JSON.stringify(off.data));

    const newline = await managerA.post('/api/ai/skills', {
      scope: 'clinic', name: 'Skill xuống dòng', trigger: 'dau hong\nsot, ho; cam',
      content: 'Hỏi thêm triệu chứng hô hấp.', enabled: true,
    });
    assert.equal(newline.status, 200, JSON.stringify(newline.data));
    assert.equal(newline.data.trigger, 'dau hong\nsot, ho; cam');
    const newlineDetail = await managerA.get(`/api/ai/skills/${newline.data.id}`);
    assert.equal(newlineDetail.data.trigger, 'dau hong\nsot, ho; cam');

    const oneChar = await managerA.post('/api/ai/skills', {
      scope: 'clinic', name: 'Skill một ký tự', trigger: 'x',
      content: 'Nội dung kiểm tra trigger một ký tự.', enabled: true,
    });
    assert.equal(oneChar.status, 200, JSON.stringify(oneChar.data));
    assert.equal(oneChar.data.trigger, 'x');

    const ai = s.p.tenants.open('PKA').app.ctx.platform.services.ai;
    const matched = ai.skills.promptFor({ tenant: 'PKA', message: 'Bệnh nhân đau họng và sốt' });
    assert.ok(matched.includes('Skill PKA'));
    assert.ok(matched.includes('Skill global'));
    assert.ok(!matched.includes('Skill tắt'));
    assert.ok(matched.includes('Skill xuống dòng'));
    const notMatched = ai.skills.promptFor({ tenant: 'PKA', message: 'Khám tổng quát' });
    assert.ok(!notMatched.includes('Skill PKA'));
    assert.ok(notMatched.includes('Skill global'));
    assert.ok(!notMatched.includes('eval'));
    assert.ok(!notMatched.includes('Skill xuống dòng'));

    const secondLine = ai.skills.promptFor({ tenant: 'PKA', message: 'Bệnh nhân bị sốt' });
    assert.ok(secondLine.includes('Skill xuống dòng'));
    const thirdTerm = ai.skills.promptFor({ tenant: 'PKA', message: 'Bệnh nhân ho nhiều' });
    assert.ok(thirdTerm.includes('Skill xuống dòng'));
    const fourthTerm = ai.skills.promptFor({ tenant: 'PKA', message: 'Bé bị cảm' });
    assert.ok(fourthTerm.includes('Skill xuống dòng'));
    const withOneChar = ai.skills.promptFor({ tenant: 'PKA', message: 'Cần chụp x quang' });
    assert.ok(withOneChar.includes('Skill một ký tự'));
    const withoutOneChar = ai.skills.promptFor({ tenant: 'PKA', message: 'Đau bụng vùng hạ vị' });
    assert.ok(!withoutOneChar.includes('Skill một ký tự'));

    assert.equal((await ownerA.put(`/api/ai/skills/${gid}`, {
      scope: 'global', name: 'Skill global', description: 'Luôn dùng', trigger: '',
      content: 'Luôn hỏi tiền sử dị ứng và thuốc đang dùng.', enabled: true,
    })).status, 200);
    assert.equal((await ownerA.del(`/api/ai/skills/${gid}`)).status, 200);
    assert.equal((await managerA.del(`/api/ai/skills/${aid}`)).status, 200);
  } finally { await s.stop(); }
});

test('AI Agent: đường duyệt knowledge giữ quyền, tenant và version', async () => {
  const s = await startPA({ clinics: ['PKA', 'PKB'] });
  try {
    await addMock(await sys(s.base));
    const ownerA = await s.staff('PKA', 'chu');
    const managerA = await s.staff('PKA', 'quanly');
    const managerB = await s.staff('PKB', 'quanly');

    const created = await ownerA.post('/api/ai/agent/pending', {
      type: 'create', tool: 'add_knowledge', target_type: 'knowledge', target_id: null,
      new_data: { scope: 'clinic', category: 'medical', audience: 'staff', title: 'Agent knowledge', body: 'Nội dung đủ dài từ agent để kiểm tra.' },
      description: 'Thêm tri thức', risk_level: 'medium', requires_approval: true,
    });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const pid = created.data.pending_id || created.data.id;
    assert.ok(pid, JSON.stringify(created.data));
    const approved = await ownerA.post(`/api/ai/agent/pending/${pid}/approve`, {});
    assert.equal(approved.status, 200, JSON.stringify(approved.data));
    const doc = approved.data.result.document;
    assert.equal(doc.title, 'Agent knowledge');

    const upd = await ownerA.post('/api/ai/agent/pending', {
      type: 'update', tool: 'add_knowledge', target_type: 'knowledge', target_id: doc.id,
      new_data: { title: 'Agent updated', body: 'Nội dung agent cập nhật đủ dài để kiểm tra version.' },
      description: 'Sửa tri thức', risk_level: 'medium', requires_approval: true,
    });
    const upid = upd.data.pending_id || upd.data.id;
    const upOk = await ownerA.post(`/api/ai/agent/pending/${upid}/approve`, {});
    assert.equal(upOk.status, 200, JSON.stringify(upOk.data));
    assert.equal(upOk.data.result.updated.version, 2);

    const global = await ownerA.post('/api/ai/knowledge', {
      scope: 'global', category: 'medical', title: 'Global cần bảo vệ',
      body: 'Nội dung global đủ dài để kiểm tra quyền agent.',
    });
    const del = await managerA.post('/api/ai/agent/pending', {
      type: 'delete', tool: 'add_knowledge', target_type: 'knowledge', target_id: global.data.id,
      new_data: null, description: 'Xóa global', risk_level: 'medium', requires_approval: true,
    });
    const did = del.data.pending_id || del.data.id;
    assert.equal((await managerA.post(`/api/ai/agent/pending/${did}/approve`, {})).status, 403);
    assert.ok((await ownerA.get('/api/ai/knowledge')).data.items.some((x) => x.id === global.data.id));

    const cross = await ownerA.post('/api/ai/agent/pending', {
      type: 'delete', tool: 'add_knowledge', target_type: 'knowledge', target_id: doc.id,
      new_data: null, description: 'Xóa chéo tenant', risk_level: 'medium', requires_approval: true,
    });
    const xid = cross.data.pending_id || cross.data.id;
    assert.equal((await managerB.post(`/api/ai/agent/pending/${xid}/approve`, {})).status, 404);
  } finally { await s.stop(); }
});