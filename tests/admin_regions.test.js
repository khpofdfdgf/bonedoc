// Quản trị khu vực, liên khu vực, phạm vi khu vực của CRM, dịch vụ voucher của CRM.
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

// Tạo tài khoản ở một chi nhánh và đăng nhập (đổi mật khẩu tạm như helper.login).
async function mk(t, name, roles, branch_id, extra = {}) {
  const password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username: name, full_name: name, password, roles, branch_id, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client();
  await c.post('/api/auth/login', { username: name, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = r.data.id;
  return c;
}
// Khu vực 2 + chi nhánh 2 (và tùy chọn khu vực 3 + chi nhánh 3) bằng route của chủ.
async function regions(t, n = 2) {
  const out = { b: { 1: 1 } };
  for (let i = 2; i <= n; i++) {
    const rg = await t.admin.post('/api/regions', { code: 'KV' + i, name: 'Khu vực ' + i });
    assert.equal(rg.status, 200, JSON.stringify(rg.data));
    const b = await t.admin.post('/api/adm/branches', { code: 'CN0' + i, name: 'Chi nhánh ' + i, region_id: rg.data.id });
    assert.equal(b.status, 200, JSON.stringify(b.data));
    out.b[i] = b.data.id; out['r' + i] = rg.data.id;
  }
  return out;
}
let seq = 0;
const patient = (t, branch, name) => t.db.run('INSERT INTO patients(code, full_name, phone, branch_id, marketing_consent) VALUES (?,?,?,?,1)', 'P' + Date.now() + (++seq), name, '09123' + String(10000 + seq), branch).id;

test('khu vực: chủ tạo, quản trị khu vực chỉ chi nhánh/tài khoản khu vực mình, việc chỉ chủ làm', async () => {
  const t = await start();
  try {
    const g = await regions(t);
    const kv2 = await mk(t, 'adm_kv2', ['admin'], g.b[2]);
    const staff1 = await mk(t, 'nv_kv1', ['receptionist'], 1), staff2 = await mk(t, 'nv_kv2', ['receptionist'], g.b[2]);
    // danh sách tài khoản: admin KV2 chỉ thấy KV2; can_manage đúng
    const list = (await kv2.get('/api/adm/users')).data;
    assert.ok(list.some(u => u.username === 'nv_kv2' && u.can_manage === true));
    assert.ok(!list.some(u => u.username === 'nv_kv1'), 'không thấy khu vực khác');
    assert.ok(!list.some(u => u.kind === 'owner'));
    const owner = (await t.admin.get('/api/adm/users')).data;
    assert.equal(owner.find(u => u.username === 'nv_kv1').region_id, 1);
    assert.equal((await t.admin.get('/api/adm/users?region_id=' + g.r2)).data.every(u => u.region_id === g.r2), true);
    // chi nhánh
    assert.equal((await kv2.post('/api/adm/branches', { code: 'CNX', name: 'X', region_id: 1 })).status, 403, 'khu vực khác');
    assert.equal((await kv2.post('/api/adm/branches', { code: 'CN2B', name: 'KV2 thứ hai', region_id: g.r2 })).status, 200);
    assert.equal((await kv2.put('/api/adm/branches/1', { name: 'đổi' })).status, 403);
    assert.equal((await kv2.put('/api/adm/branches/' + g.b[2], { region_id: 1 })).status, 403, 'chỉ chủ chuyển khu vực');
    assert.deepEqual((await kv2.get('/api/adm/branches')).data.map(b => b.region_id), [g.r2, g.r2]);
    assert.equal((await t.admin.put('/api/adm/branches/' + g.b[2], { region_id: 1 })).status, 200);
    assert.equal((await t.admin.put('/api/adm/branches/' + g.b[2], { region_id: g.r2 })).status, 200);
    // cấu hình toàn phòng khám, sao lưu: chỉ chủ
    assert.equal((await kv2.put('/api/adm/config', { clinic_name: 'x' })).status, 403);
    assert.equal((await kv2.get('/api/adm/backups')).status, 403);
    assert.equal((await kv2.post('/api/adm/backups')).status, 403);
    assert.equal((await t.admin.put('/api/adm/config', { clinic_name: 'PK' })).status, 200);
    // vai trò owner/partner không gán qua danh sách; admin KV2 không cấp admin
    assert.equal((await t.admin.put(`/api/adm/users/${staff2.userId}/roles`, { roles: ['owner'] })).status, 403);
    assert.equal((await t.admin.put(`/api/adm/users/${staff2.userId}/roles`, { roles: ['partner'] })).status, 403);
    assert.equal((await kv2.put(`/api/adm/users/${staff2.userId}/roles`, { roles: ['admin'] })).status, 403);
    assert.equal((await kv2.put(`/api/adm/users/${staff1.userId}/roles`, { roles: ['cashier'] })).status, 403, 'khác khu vực');
    assert.equal((await kv2.put(`/api/adm/users/${staff2.userId}/roles`, { roles: ['cashier'] })).status, 200);
    // khu vực thêm: admin KV2 gán khu vực mình; giao quyền quản trị khu vực chỉ chủ
    assert.equal((await kv2.put(`/api/users/${staff2.userId}/regions`, { regions: [1] })).status, 403, 'không gán khu vực mình không quản trị');
    assert.equal((await t.admin.put(`/api/users/${staff1.userId}/regions`, { regions: [g.r2] })).status, 200);
    assert.equal((await t.admin.get('/api/adm/users?region_id=' + g.r2)).data.some(u => u.username === 'nv_kv1'), true, 'lọc theo khu vực thêm');
    assert.equal((await kv2.put(`/api/users/${staff2.userId}/regions`, { regions: [{ region_id: g.r2, is_admin: true }] })).status, 403);
    // đặt lại 2FA
    t.db.run('UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?', 'ABC', staff2.userId);
    assert.equal((await kv2.put('/api/users/' + staff2.userId, { reset_2fa: true })).status, 200);
    assert.equal(t.db.get('SELECT totp_enabled t FROM users WHERE id = ?', staff2.userId).t, 0);
    assert.equal((await kv2.put('/api/users/' + staff1.userId, { reset_2fa: true })).status, 403, 'khác khu vực');
    assert.equal((await kv2.put('/api/users/1', { reset_2fa: true })).status, 403, 'không đụng chủ');
    // tài khoản đối tác + hạn dùng
    // Đợt 5 (bảo mật): tài khoản đối tác thấy ca của mọi chi nhánh, nên admin khu vực KHÔNG tạo được; chủ tạo, và đối tác phải có thật trong danh bạ
    const pr0 = await kv2.post('/api/users', { kind: 'partner', partner_type: 'buyer', partner_id: 7, username: 'doitac1', full_name: 'Nhà thuốc A', password: 'Passw0rd123', branch_id: g.b[2] });
    assert.equal(pr0.status, 403, JSON.stringify(pr0.data));
    const ph7 = t.db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT-AR1','Nhà thuốc A','buyer')").id;
    const pr = await t.admin.post('/api/users', { kind: 'partner', partner_type: 'buyer', partner_id: ph7, username: 'doitac1', full_name: 'Nhà thuốc A', password: 'Passw0rd123', branch_id: g.b[2], expires_at: '2099-01-01T00:00:00Z' });
    assert.equal(pr.status, 200, JSON.stringify(pr.data));
    const row = (await kv2.get('/api/adm/users?kind=partner')).data[0];
assert.equal(row.kind, 'partner'); assert.equal(row.partner_id, ph7); assert.equal(row.roles, 'partner');
    assert.equal((await kv2.get('/api/adm/partner-profiles')).status, 200);
    // nhật ký theo khu vực
    const a2 = (await kv2.get('/api/adm/audit')).data, uids = new Set(a2.map(x => x.user_id));
    assert.ok(a2.length > 0);
    for (const id of uids) if (id) assert.notEqual(t.db.get('SELECT branch_id b FROM users WHERE id = ?', id).b, 1, 'không thấy thao tác của khu vực 1');
    assert.ok((await t.admin.get('/api/adm/audit')).data.some(x => x.username === 'admin'));
    // tổng quan theo khu vực
    const dsh = (await kv2.get('/api/adm/dashboard')).data;
    assert.deepEqual(dsh.by_region.map(x => x.id), [g.r2]);
    assert.equal((await t.admin.get('/api/adm/dashboard')).data.by_region.length, 2);
    assert.ok(dsh.system.backups === null, 'sao lưu chỉ chủ');
  } finally { await t.stop(); }
});

test('liên khu vực: CRM chỉ thấy khách trong phạm vi, không bắc cầu, chiến dịch gửi đúng phạm vi', async () => {
  const t = await start();
  try {
    const g = await regions(t, 3);
    const m1 = await mk(t, 'ql_kv1', ['manager'], 1), m3 = await mk(t, 'ql_kv3', ['manager'], g.b[3]);
    const p1 = patient(t, 1, 'Khách Một'), p2 = patient(t, g.b[2], 'Khách Hai'), p3 = patient(t, g.b[3], 'Khách Ba');
    const names = async (c) => (await c.get('/api/crm/customers')).data.map(x => x.full_name).sort();
    assert.deepEqual(await names(m1), ['Khách Một']);
    assert.equal((await m1.get('/api/crm/customers/' + p2)).status, 403);
    assert.equal((await t.admin.put('/api/users/1', { roles: ['admin', 'manager'] })).status, 200);   // chủ kiêm quản lý để vào CRM
    assert.equal((await t.admin.get('/api/crm/customers/' + p2)).status, 200, 'chủ thấy mọi khu vực');
    // nhóm 1-2 dùng chung 'records' (không phải bệnh nhân): vẫn 403
    const l = await t.admin.post('/api/region-links', { name: '1-2', region_ids: [1, g.r2], scopes: ['records'] });
    assert.equal(l.status, 200, JSON.stringify(l.data));
    assert.equal((await m1.get('/api/crm/customers/' + p2)).status, 403, 'sai phần dùng chung');
    assert.equal((await t.admin.put('/api/region-links/' + l.data.id, { name: '1-2', region_ids: [1, g.r2], scopes: ['patients'] })).status, 200);
    assert.deepEqual(await names(m1), ['Khách Hai', 'Khách Một']);
    assert.equal((await m1.get('/api/crm/customers/' + p2)).status, 200);
    // nhóm 2-3 không cho KV1 thấy KV3
    assert.equal((await t.admin.post('/api/region-links', { name: '2-3', region_ids: [g.r2, g.r3], scopes: ['patients'] })).status, 200);
    assert.equal((await m1.get('/api/crm/customers/' + p3)).status, 403, 'không bắc cầu');
    assert.deepEqual(await names(m3), ['Khách Ba', 'Khách Hai']);
    // chiến dịch tiếp thị của quản lý KV1 chỉ xếp tin cho khách KV1 + KV2 (đã liên kết), không KV3
    const c = (await m1.post('/api/crm/campaigns', { name: 'KM', kind: 'promo', channel: 'sms', template: 'Ưu đãi tháng này' })).data;
    t.db.run("UPDATE crm_campaigns SET ad_confirmed_at = ?, ad_confirmed_by = 1, ad_content_hash = ? WHERE id = ?", new Date().toISOString(), require('node:crypto').createHash('sha256').update(`${c.id}|sms|Ưu đãi tháng này`).digest('hex'), c.id);
    const run = await m1.post(`/api/crm/campaigns/${c.id}/run`, { dry_run: true });
    assert.equal(run.status, 200, JSON.stringify(run.data));
    assert.equal(run.data.queued, 2, 'KV1 + KV2, không KV3');
    // nhóm khách
    const sg = (await m1.post('/api/crm/segments', { name: 'Tất cả', rule: { conds: [{ field: 'visits', cmp: 'gte', value: 0 }], op: 'and' } })).data;
    assert.deepEqual((await m1.get(`/api/crm/segments/${sg.id}/members`)).data.map(x => x.full_name).sort(), ['Khách Hai', 'Khách Một']);
    assert.equal((await m1.post('/api/crm/interactions', { patient_id: p3, type: 'note', content: 'x' })).status, 403);
  } finally { await t.stop(); }
});

test('CRM là nguồn voucher duy nhất: ctx.services.vouchers check / redeem / void', async () => {
  const t = await start();
  try {
    const svc = t.app.ctx.services.vouchers;
    assert.ok(svc && svc.check && svc.redeem && svc.void);
    const mgr = await t.login('manager'), cash = await t.login('cashier');
    const promo = (await mgr.post('/api/crm/promotions', { name: 'Giảm 10%', kind: 'percent', value: 10, max_discount: 50000 })).data;
    const codes = (await mgr.post('/api/crm/vouchers', { promotion_id: promo.id, count: 1 })).data.codes;
    const code = codes[0], uid = t.db.get('SELECT id FROM users WHERE username = ?', 'admin').id;
    const q = { user: { id: uid }, audit: () => {} };
    const c = svc.check(code, 200000, null);
    assert.equal(c.discount_vnd, 20000); assert.equal(c.final_amount, 180000); assert.match(c.label, /giảm 20\.000/);
    const r1 = svc.redeem(q, { code, amount: 200000, patient_id: null, ref: 'RC1' });
    assert.equal(r1.discount_vnd, 20000); assert.ok(r1.use_id);
    assert.equal(svc.redeem(q, { code, amount: 200000, ref: 'RC1' }).duplicate, true, 'cùng ref không trừ hai lần');
    assert.throws(() => svc.check(code, 200000), /hết lượt/);
    assert.throws(() => svc.check('KHONGCO', 1000), /Mã không đúng: không có voucher này/);
    assert.deepEqual(svc.void(q, r1.use_id, 'hoàn hóa đơn'), { ok: true });
    assert.equal(svc.check(code, 200000).discount_vnd, 20000, 'trả lại lượt dùng');
    assert.throws(() => svc.void(q, r1.use_id, 'lần hai'), /Không thấy/);
    // route cũ vẫn dùng cùng lõi
    assert.equal((await cash.post('/api/crm/vouchers/redeem', { code, amount: 100000, ref: 'X1' })).data.discount_vnd, 10000);
    assert.equal((await cash.post('/api/crm/vouchers/redeem', { code, amount: 100000, ref: 'X2' })).status, 409);
  } finally { await t.stop(); }
});

test('QL-08: khảo sát tự gửi kèm liên kết một lần, câu hỏi tùy chỉnh, báo cáo theo chi nhánh và bác sĩ', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist');
    const doc = t.db.run("INSERT INTO users(username, full_name, password_hash, roles) VALUES ('bs1','BS Một','x','doctor')").id;
    const p = patient(t, 1, 'Khách KS');
    const fin = new Date(Date.now() - 30 * 60e3), loc = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const v = t.db.run("INSERT INTO visits(code, patient_id, status, doctor_id, registered_at, finished_at) VALUES ('VKS1',?, 'done', ?, ?, ?)", p, doc, loc(fin), loc(fin)).id;
    assert.equal((await mgr.put('/api/crm/survey-forms', { title: 'KS', questions: [{ id: 'nps', type: 'nps', text: 'Giới thiệu?' }, { id: 'doctor', type: 'csat', topic: 'doctor', text: 'BS' }] })).status, 200);
    assert.equal((await mgr.put('/api/crm/survey-forms', { title: 'KS', questions: [{ id: 'a', type: 'csat', text: 'x' }] })).status, 400, 'thiếu câu NPS');
    const auto = (await rec.post('/api/crm/surveys/auto', {})).data;
    assert.equal(auto.queued, 1); assert.equal(auto.within_sla, 1);
    assert.equal((await rec.post('/api/crm/surveys/auto', {})).data.queued, 0, 'không gửi lại');
    const body = t.db.get("SELECT body FROM crm_outbox WHERE dedupe_key = ?", 'survey:' + v).body;
    const token = body.match(/khao-sat\/([A-Za-z0-9_-]{16,128})/)[1];
    const pub = t.client();
    assert.equal((await pub.get('/api/crm/survey/' + token)).data.questions.length, 2);
    assert.equal((await pub.post('/api/crm/survey/' + token, { answers: { nps: 4, doctor: 2 } })).status, 200);
    assert.equal((await pub.post('/api/crm/survey/' + token, { answers: { nps: 9 } })).status, 409, 'liên kết một lần');
    assert.equal(t.db.get("SELECT COUNT(*) n FROM crm_tasks WHERE source = 'survey_low'").n, 1, 'điểm thấp tạo nhiệm vụ');
    const rep = (await mgr.get('/api/crm/surveys/report')).data;
    assert.equal(rep.overall.n, 1); assert.equal(rep.by_doctor[0].name, 'BS Một'); assert.equal(rep.by_branch.length, 1); assert.equal(rep.by_doctor[0].nps, -100);
  } finally { await t.stop(); }
});
