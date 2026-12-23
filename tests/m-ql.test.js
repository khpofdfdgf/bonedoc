// App Quản lý trên điện thoại (nhóm QL, đợt 4): /api/m/ql/{today,approvals,approvals/count,alerts} + nguồn tin đẩy modules/push/sources/ql.js.
// Trọng tâm: đúng quyền từng loại việc (như route gốc), phạm vi khu vực, không lộ việc của chi nhánh khác, quyết định đi qua route gốc (có nhật ký).
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helper');

let seq = 0;
const nowLocal = (offsetMin = 0) => { const d = new Date(Date.now() + offsetMin * 60000), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
const dayLocal = (n = 0) => nowLocal(n * 1440).slice(0, 10);

// Tài khoản ở một chi nhánh, đăng nhập sẵn (đổi mật khẩu tạm như helper.login).
async function mk(t, name, roles, branch_id = 1, extra = {}) {
  const password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username: name, full_name: name, password, roles, branch_id, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client();
  await c.post('/api/auth/login', { username: name, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  c.userId = r.data.id;
  return t.relogging(c, name, password + 'x');
}
// Khu vực 2 + chi nhánh 2 bằng route của chủ.
async function region2(t) {
  const rg = await t.admin.post('/api/regions', { code: 'KV2', name: 'Khu vực 2' });
  assert.equal(rg.status, 200, JSON.stringify(rg.data));
  const b = await t.admin.post('/api/adm/branches', { code: 'CN02', name: 'Chi nhánh 2', region_id: rg.data.id });
  assert.equal(b.status, 200, JSON.stringify(b.data));
  return { region: rg.data.id, branch: b.data.id };
}
const emp = (t, { branch = 1, user = null, name = 'Nhân viên ' + (++seq) } = {}) => t.db.run(
  'INSERT INTO hr_employees(code, user_id, branch_id, full_name, dob, national_id_enc, national_id_hash, position, join_date) VALUES (?,?,?,?,?,?,?,?,?)',
  'NV' + (++seq), user, branch, name, '1990-01-01', 'enc', 'h' + seq, 'Điều dưỡng', '2020-01-01').id;
const leave = (t, e, extra = {}) => t.db.run("INSERT INTO hr_leaves(employee_id, type, from_date, to_date, days, reason) VALUES (?,?,?,?,?,?)", e, extra.type || 'annual', dayLocal(3), dayLocal(4), 2, extra.reason || 'Việc gia đình').id;
const types = (r) => [...new Set(r.data.items.map((x) => x.type))].sort();
const act = (c, item, ok, note) => {
  const d = item.decide, body = { ...(ok ? d.approve_body : d.reject_body) };
  if (note) body[d.reason_field] = note;
  return c.post(ok ? d.url : d.reject_url, body);
};
const auditOf = (t, entity, id) => t.db.all('SELECT user_id, action FROM audit_log WHERE entity = ? AND entity_id = ?', entity, String(id));
const batch = (t, branch = 1, extra = {}) => t.db.run('INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,?)',
  extra.drug || 1, branch, 'L' + (++seq), extra.expiry || '2031-01-01', extra.qty ?? 100, extra.cost ?? 1000).id;
const adjReq = (t, { branch = 1, by, delta = -2, controlled = 0 } = {}) => {
  const b = batch(t, branch);
  return t.db.run('INSERT INTO ph_adjustment_requests(code, at, branch_id, batch_id, drug_id, qty_delta, value, reason, controlled, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
    'YC' + (++seq), nowLocal(), branch, b, 1, delta, 2000, 'Hỏng vỡ khi vận chuyển', controlled, by).id;
};

test('QL: chỉ owner/admin/manager gọi được; vai trò khác 403, chưa đăng nhập 401', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor'), rec = await t.login('receptionist'), mgr = await t.login('manager');
    for (const u of ['/api/m/ql/today', '/api/m/ql/approvals', '/api/m/ql/approvals/count', '/api/m/ql/alerts']) {
      assert.equal((await doc.get(u)).status, 403, 'bác sĩ ' + u);
      assert.equal((await rec.get(u)).status, 403, 'tiếp tân ' + u);
      assert.equal((await mgr.get(u)).status, 200, 'quản lý ' + u);
      assert.equal((await t.admin.get(u)).status, 200, 'chủ ' + u);
      assert.equal((await t.client().get(u)).status, 401, 'chưa đăng nhập ' + u);
    }
    assert.equal((await mgr.get('/api/m/ql/approvals?type=khong_co')).status, 400);
    // module không khai báo menu (kiểm thử tích hợp: mọi mục menu phải có trang)
    assert.ok(!t.app.menus?.some?.((m) => m.module === 'm_ql'));
  } finally { await t.stop(); }
});

test('QL: nghỉ phép/tăng ca/ứng lương/điều chỉnh: đúng quyền từng loại, quyết qua route gốc có nhật ký', async () => {
  const t = await start();
  try {
    const mgr = await mk(t, 'ql_mgr', ['manager']), hr = await mk(t, 'ql_hr', ['hr']), acc = await mk(t, 'ql_acc', ['accountant']);
    const e1 = emp(t, { name: 'Lê Thị Hoa' });
    const lv = leave(t, e1);
    const ot = t.db.run("INSERT INTO hr_overtime(employee_id, work_date, hours, day_type, reason, consent_at, consent_by) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP,?)", e1, dayLocal(1), 3, 'weekday', 'Kiểm kê cuối tháng', 1).id;
    const otNoConsent = t.db.run("INSERT INTO hr_overtime(employee_id, work_date, hours, day_type, reason) VALUES (?,?,?,?,?)", e1, dayLocal(2), 2, 'weekday', 'Chưa đồng ý').id;
    const adj = t.db.run("INSERT INTO hr_adjustments(employee_id, month, kind, amount, reason, status, created_by) VALUES (?,?,?,?,?,'pending',?)", e1, dayLocal(0).slice(0, 7), 'bonus', 500000, 'Hoàn thành chỉ tiêu', hr.userId).id;
    const adv = t.db.run("INSERT INTO hr_advances(employee_id, amount, installments, reason, requested_by) VALUES (?,?,?,?,?)", e1, 2000000, 2, 'Việc gia đình', hr.userId).id;

    // quản lý: thấy cả bốn loại
    const r = await mgr.get('/api/m/ql/approvals');
    assert.deepEqual(types(r), ['hr_adjustment', 'hr_advance', 'hr_leave', 'hr_overtime']);
    const byType = Object.fromEntries(r.data.items.map((x) => [x.type + ':' + x.id, x]));
    assert.equal(r.data.items.length, 5);
    assert.equal(byType['hr_overtime:' + otNoConsent].blocked.includes('đồng ý làm thêm giờ'), true, 'thiếu đồng ý: báo trước, route gốc cũng chặn');
    assert.equal(byType['hr_overtime:' + ot].blocked, null);
    assert.equal(byType['hr_leave:' + lv].decide.url, `/api/hr/leaves/${lv}/decide`);
    assert.equal(byType['hr_adjustment:' + adj].decide.reason_required, true);
    assert.equal((await mgr.get('/api/m/ql/approvals/count')).data.count, 5);
    assert.deepEqual((await mgr.get('/api/m/ql/approvals?type=hr_leave')).data.items.map((x) => x.id), [lv]);

    // hr (không phải manager): thấy việc nhân sự (nghỉ phép, tăng ca), không thấy duyệt thưởng/ứng (perm hr.adjust.approve chỉ accountant, manager)
    assert.equal((await hr.get('/api/m/ql/approvals')).status, 403, 'vai trò hr không có app Quản lý');
    // chủ phòng khám (owner, admin, không có vai trò manager/hr): route gốc không cho duyệt nên danh sách trống
    const own = await t.admin.get('/api/m/ql/approvals');
    assert.equal(own.data.items.length, 0);
    assert.equal((await t.admin.post(`/api/hr/leaves/${lv}/decide`, { approve: true })).status, 403, 'đúng như danh sách: chủ không duyệt được');
    assert.equal((await acc.get('/api/m/ql/approvals')).status, 403);

    // quyết định bằng route gốc (đúng thân yêu cầu trong decide)
    assert.equal((await act(mgr, byType['hr_leave:' + lv], true)).status, 200);
    assert.equal(t.db.get('SELECT status FROM hr_leaves WHERE id = ?', lv).status, 'approved');
    assert.ok(auditOf(t, 'hr_leave', lv).some((a) => a.user_id === mgr.userId && a.action === 'approved'), 'nhật ký duyệt nghỉ phép');
    assert.equal((await act(mgr, byType['hr_overtime:' + otNoConsent], true)).status, 409, 'route gốc chặn tăng ca chưa có đồng ý');
    assert.equal((await act(mgr, byType['hr_overtime:' + otNoConsent], false)).status, 200, 'từ chối thì được');
    // từ chối khoản điều chỉnh: route gốc bắt buộc lý do
    assert.equal((await act(mgr, byType['hr_adjustment:' + adj], false)).status, 400);
    assert.equal((await act(mgr, byType['hr_adjustment:' + adj], false, 'Chưa đủ căn cứ')).status, 200);
    assert.ok(auditOf(t, 'hr_adjustment', adj).some((a) => a.user_id === mgr.userId && a.action === 'rejected'));
    assert.equal((await act(mgr, byType['hr_advance:' + adv], true)).status, 200);
    // đã quyết xong thì rời danh sách
    assert.deepEqual(types(await mgr.get('/api/m/ql/approvals')), ['hr_overtime']);
  } finally { await t.stop(); }
});

test('QL: không tự duyệt việc của chính mình hoặc do mình lập (như route gốc)', async () => {
  const t = await start();
  try {
    const mgr = await mk(t, 'ql_self', ['manager']), other = await mk(t, 'ql_other', ['manager']);
    const me = emp(t, { user: mgr.userId, name: 'Quản lý tự xin nghỉ' });
    const lv = leave(t, me);
    const adv = t.db.run("INSERT INTO hr_advances(employee_id, amount, installments, requested_by) VALUES (?,?,?,?)", me, 1000000, 1, mgr.userId).id;
    assert.equal((await mgr.get('/api/m/ql/approvals')).data.items.length, 0, 'không liệt kê việc của chính mình');
    assert.equal((await mgr.post(`/api/hr/leaves/${lv}/decide`, { approve: true })).status, 403, 'route gốc cũng cấm');
    assert.equal((await mgr.post(`/api/hr/advances/${adv}/decide`, { approve: true })).status, 403);
    const o = await other.get('/api/m/ql/approvals');
    assert.deepEqual(types(o), ['hr_advance', 'hr_leave'], 'người khác thấy');
    // điều chỉnh kho do chính mình lập
    const ph = await mk(t, 'ql_ph', ['pharmacist']);
    const mine = adjReq(t, { by: mgr.userId }), theirs = adjReq(t, { by: ph.userId });
    assert.deepEqual((await mgr.get('/api/m/ql/approvals?type=ph_adjust')).data.items.map((x) => x.id), [theirs]);
    assert.equal((await mgr.post(`/api/ph/adjustments/requests/${mine}/approve`, {})).status, 403);
  } finally { await t.stop(); }
});

test('QL: điều chỉnh tồn kho: duyệt đổi tồn qua route gốc; từ chối cần lý do; thuốc kiểm soát cần dược sĩ có chứng chỉ', async () => {
  const t = await start();
  try {
    const mgr = await mk(t, 'ql_m2', ['manager']), ph = await mk(t, 'ql_ph2', ['pharmacist']);
    const a = adjReq(t, { by: ph.userId, delta: -3 }), b = adjReq(t, { by: ph.userId, delta: -1 }), c = adjReq(t, { by: ph.userId, delta: -1, controlled: 1 });
    const batchOf = (id) => t.db.get('SELECT b.id, b.qty_on_hand FROM ph_adjustment_requests x JOIN ph_batches b ON b.id = x.batch_id WHERE x.id = ?', id);
    const items = (await mgr.get('/api/m/ql/approvals?type=ph_adjust')).data.items;
    assert.equal(items.length, 3);
    const ia = items.find((x) => x.id === a), ib = items.find((x) => x.id === b), ic = items.find((x) => x.id === c);
    assert.equal(ia.decide.url, `/api/ph/adjustments/requests/${a}/approve`);
    assert.equal(ia.decide.reject_url, `/api/ph/adjustments/requests/${a}/reject`);
    assert.equal(ia.blocked, null);
    assert.match(ic.blocked, /dược sĩ/, 'quản lý không phải dược sĩ: không duyệt được thuốc kiểm soát, báo trước');
    assert.equal((await act(mgr, ic, true)).status, 403, 'route gốc cũng chặn');
    const before = batchOf(a).qty_on_hand;
    assert.equal((await act(mgr, ia, true)).status, 200);
    assert.equal(batchOf(a).qty_on_hand, before - 3, 'tồn kho đã đổi');
    assert.ok(auditOf(t, 'ph_batch', batchOf(a).id).some((x) => x.user_id === mgr.userId || x.action === 'adjust'));
    assert.equal((await act(mgr, ib, false)).status, 400, 'từ chối cần lý do');
    assert.equal((await act(mgr, ib, false, 'Không đủ chứng từ')).status, 200);
    assert.equal(t.db.get('SELECT status, decision_note FROM ph_adjustment_requests WHERE id = ?', b).status, 'rejected');
    assert.deepEqual((await mgr.get('/api/m/ql/approvals?type=ph_adjust')).data.items.map((x) => x.id), [c]);
  } finally { await t.stop(); }
});

test('QL: phạm vi khu vực: quản lý khu vực 1 không thấy việc của chi nhánh khu vực 2 (nhân sự và kho)', async () => {
  const t = await start();
  try {
    const g = await region2(t);
    const m1 = await mk(t, 'ql_kv1', ['manager'], 1), m2 = await mk(t, 'ql_kv2', ['manager'], g.branch), ph2 = await mk(t, 'ql_ph_kv2', ['pharmacist'], g.branch);
    const e1 = emp(t, { branch: 1, name: 'NV khu vực 1' }), e2 = emp(t, { branch: g.branch, name: 'NV khu vực 2' });
    const l1 = leave(t, e1), l2 = leave(t, e2);
    const a2 = adjReq(t, { branch: g.branch, by: ph2.userId });
    const idsOf = (r, ty) => r.data.items.filter((x) => x.type === ty).map((x) => x.id);
    const r1 = await m1.get('/api/m/ql/approvals'), r2 = await m2.get('/api/m/ql/approvals');
    assert.deepEqual(idsOf(r1, 'hr_leave'), [l1]);
    assert.deepEqual(idsOf(r2, 'hr_leave'), [l2]);
    assert.deepEqual(idsOf(r1, 'ph_adjust'), [], 'không lộ yêu cầu kho của chi nhánh khác');
    assert.deepEqual(idsOf(r2, 'ph_adjust'), [a2]);
    assert.ok(!JSON.stringify(r1.data).includes('NV khu vực 2'));
    assert.equal((await m1.get('/api/m/ql/approvals/count')).data.count, 1);
    // route gốc cũng từ chối (nên danh sách không "hứa" quá quyền)
    assert.equal((await m1.post(`/api/ph/adjustments/requests/${a2}/approve`, {})).status, 403);
    assert.notEqual((await m1.post(`/api/hr/leaves/${l2}/decide`, { approve: true })).status, 200);
    // chủ thấy cả hai khu vực ở phần số liệu; quản lý liên kết khu vực (region_links) thì thấy thêm: không kiểm tra ở đây
    const today = await m1.get('/api/m/ql/today');
    assert.equal(today.data.branches.length, 0, 'chỉ một chi nhánh trong phạm vi: không có ô chọn chi nhánh');
    assert.equal((await m1.get('/api/m/ql/today?branch_id=' + g.branch)).status, 403, 'chi nhánh ngoài phạm vi');
    const own = await t.admin.get('/api/m/ql/today');
    assert.equal(own.data.branches.length, 2, 'chủ chọn được cả hai chi nhánh');
  } finally { await t.stop(); }
});

test('QL: đủ các loại việc chờ duyệt, bảng module khác chưa có thì bỏ qua loại đó', async () => {
  const t = await start();
  try {
    const mgr = await mk(t, 'ql_all', ['manager']), ph = await mk(t, 'ql_all_ph', ['pharmacist']), cash = await mk(t, 'ql_all_cash', ['cashier']);
    const e = emp(t, { name: 'Trần Văn Nam' });
    leave(t, e);
    t.db.run("INSERT INTO hr_overtime(employee_id, work_date, hours, day_type, consent_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)", e, dayLocal(1), 2, 'weekday');
    t.db.run("INSERT INTO hr_adjustments(employee_id, month, kind, amount, reason, status, created_by) VALUES (?,?,?,?,?,'pending',?)", e, dayLocal(0).slice(0, 7), 'bonus', 100000, 'Thưởng', ph.userId);
    t.db.run("INSERT INTO hr_advances(employee_id, amount, installments, requested_by) VALUES (?,?,?,?)", e, 500000, 1, ph.userId);
    t.db.run("INSERT INTO hr_profile_changes(employee_id, field, old_value, new_value, requested_by) VALUES (?,?,?,?,?)", e, 'bank_account', '0123456789', '9876543210', ph.userId);
    const sh = t.db.run("INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time) VALUES (?,?,?,?)", e, dayLocal(2), '08:00', '12:00').id;
    t.db.run("INSERT INTO hr_shift_swaps(shift_id, from_employee_id, to_employee_id) VALUES (?,?,?)", sh, e, emp(t, { name: 'Phạm Thu' }));
    t.db.run("INSERT INTO hr_trusted_devices(employee_id, fingerprint, label) VALUES (?,?,?)", e, 'fp-12345678', 'iPhone của Nam');
    adjReq(t, { by: ph.userId });
    const sb = batch(t), st = t.db.run("INSERT INTO ph_stocktakes(code, branch_id, created_by, started_at) VALUES ('KK1', 1, ?, ?)", ph.userId, nowLocal()).id;
    t.db.run('INSERT INTO ph_stocktake_items(stocktake_id, batch_id, drug_id, system_qty, counted_qty, diff) VALUES (?,?,?,?,?,?)', st, sb, 1, 100, 98, -2);
    const st2 = t.db.run("INSERT INTO ph_stocktakes(code, branch_id, created_by, started_at) VALUES ('KK2', 1, ?, ?)", ph.userId, nowLocal()).id;   // còn dòng chưa đếm: chưa duyệt được
    t.db.run('INSERT INTO ph_stocktake_items(stocktake_id, batch_id, drug_id, system_qty) VALUES (?,?,?,?)', st2, sb, 1, 100);
    t.db.run("INSERT INTO ph_destructions(code, branch_id, reason, total_value, created_by, created_at) VALUES ('PH1', 1, 'Hết hạn', 50000, ?, ?)", ph.userId, nowLocal());
    const sup = t.db.run("INSERT INTO ph_suppliers(code, name) VALUES ('NCC1', 'Dược Hà Nội')").id;
    t.db.run("INSERT INTO ph_po(code, supplier_id, branch_id, total, status, created_by) VALUES ('PO1', ?, 1, 9000000, 'pending', ?)", sup, ph.userId);
    const rc = t.db.run("INSERT INTO ph_receipts(code, branch_id, supplier_id, received_at, total) VALUES ('NH1', 1, ?, ?, 100000)", sup, nowLocal()).id;
    t.db.run("INSERT INTO ph_supplier_returns(code, receipt_id, supplier_id, branch_id, at, reason, total, created_by) VALUES ('TH1', ?, ?, 1, ?, 'Lỗi bao bì', 100000, ?)", rc, sup, nowLocal(), ph.userId);
    t.db.run("INSERT INTO fin_approvals(type, amount, reason, requested_by) VALUES ('discount', 200000, 'Khách thân thiết', ?)", cash.userId);
    // hoàn tiền + truy cập khẩn cấp cần bệnh nhân/lượt khám
    const pid = t.db.run("INSERT INTO patients(code, full_name, branch_id) VALUES ('P-QL-1', 'Bệnh nhân Thử', 1)").id;
    t.db.run("INSERT INTO clinical_break_glass(user_id, user_branch_id, patient_id, patient_branch_id, reason, granted_at, expires_at) VALUES (?,?,?,?,?,?,?)", ph.userId, 1, pid, 1, 'Cấp cứu ngoài giờ cần xem dị ứng', nowLocal(), nowLocal(60));
    const r = await mgr.get('/api/m/ql/approvals');
    assert.deepEqual(types(r), ['bg_review', 'fin_approval', 'hr_adjustment', 'hr_advance', 'hr_leave', 'hr_overtime', 'hr_profile', 'hr_swap', 'hr_device', 'ph_adjust', 'ph_destruction', 'ph_po', 'ph_return', 'ph_stocktake'].sort());
    assert.equal(r.data.items.filter((x) => x.type === 'ph_stocktake').length, 1, 'chỉ đợt đã đếm xong');
    assert.ok(!JSON.stringify(r.data).includes('9876543210') && !JSON.stringify(r.data).includes('0123456789'), 'số tài khoản bị che');
    for (const x of r.data.items) {
      assert.ok(x.decide.url.startsWith('/api/'), x.type);
      assert.ok(x.title && x.type_label && x.desktop.startsWith('#'), x.type);
      assert.equal(typeof x.decide.reason_required, 'boolean');
    }
    const bg = r.data.items.find((x) => x.type === 'bg_review');
    assert.equal(bg.decide.approve_note_required, true);
    assert.ok(!JSON.stringify(bg).includes('Bệnh nhân Thử'), 'chỉ mã bệnh nhân, không tên');
    // duyệt/từ chối phá kính qua route gốc: cần nhận xét; "Vi phạm" = từ chối
    assert.equal((await act(mgr, bg, false)).status, 400);
    assert.equal((await act(mgr, bg, false, 'Không có lý do chuyên môn')).status, 200);
    assert.equal(t.db.get('SELECT review_outcome FROM clinical_break_glass').review_outcome, 'violation');
    // quyết định thu chi: người đề nghị khác người duyệt
    const fin = r.data.items.find((x) => x.type === 'fin_approval');
    assert.equal((await act(mgr, fin, true)).status, 200);
    assert.ok(auditOf(t, 'approval', fin.id).some((x) => x.user_id === mgr.userId));
    // kiểm kê: không có "từ chối" ở route gốc
    const stk = r.data.items.find((x) => x.type === 'ph_stocktake');
    assert.equal(stk.decide.reject_url, null);
    // bảng chưa có: bỏ qua loại đó, các loại khác vẫn chạy
    t.db.exec('DROP TABLE hr_trusted_devices; DROP TABLE hr_shift_swaps');
    const r2 = await mgr.get('/api/m/ql/approvals');
    assert.equal(r2.status, 200);
    assert.ok(!types(r2).includes('hr_device') && !types(r2).includes('hr_swap') && types(r2).includes('hr_leave'));
  } finally { await t.stop(); }
});

test('QL: đơn mua thuốc (perm), bán buôn (perm + tính năng): chỉ người có quyền thấy; hoàn tiền dịch vụ đã thực hiện cần quyền riêng', async () => {
  const t = await start();
  try {
    const mgr = await mk(t, 'ql_perm', ['manager']), ph = await mk(t, 'ql_perm_ph', ['pharmacist']);
    const sup = t.db.run("INSERT INTO ph_suppliers(code, name) VALUES ('NCC2', 'NCC Hai')").id;
    const po = t.db.run("INSERT INTO ph_po(code, supplier_id, branch_id, total, status, created_by) VALUES ('PO2', ?, 1, 8000000, 'pending', ?)", sup, ph.userId).id;
    const r = await mgr.get('/api/m/ql/approvals?type=ph_po');
    assert.equal(r.data.items.length, 1);
    assert.equal(r.data.items[0].decide.reject_url, `/api/ph/po/${po}/cancel`, 'không có "từ chối": thay bằng hủy đơn, cần lý do');
    assert.equal(r.data.items[0].decide.reason_field, 'reason');
    assert.equal((await act(mgr, r.data.items[0], false)).status, 400);
    assert.equal((await act(mgr, r.data.items[0], false, 'Giá cao')).status, 200);
    // thu hồi quyền duyệt đơn mua của quản lý này: không còn thấy (và route gốc cũng 403)
    const po2 = t.db.run("INSERT INTO ph_po(code, supplier_id, branch_id, total, status, created_by) VALUES ('PO3', ?, 1, 7000000, 'pending', ?)", sup, ph.userId).id;
    assert.equal((await t.admin.put(`/api/users/${mgr.userId}/permissions`, { deny: ['pharmacy.po_approve'] })).status, 200);
    assert.deepEqual((await mgr.get('/api/m/ql/approvals?type=ph_po')).data.items, []);
    assert.equal((await mgr.post(`/api/ph/po/${po2}/approve`, {})).status, 403);
    // cấp quyền cho tài khoản quản trị khu vực (admin): thấy đúng loại có perm, không thấy loại cần vai trò manager
    const adm = await mk(t, 'ql_perm_adm', ['admin']);
    assert.deepEqual((await adm.get('/api/m/ql/approvals')).data.items, []);
    assert.equal((await t.admin.put(`/api/users/${adm.userId}/permissions`, { grant: ['pharmacy.po_approve'] })).status, 200);
    const ga = await adm.get('/api/m/ql/approvals');
    assert.deepEqual(types(ga), ['ph_po']);
    assert.equal((await act(adm, ga.data.items[0], true)).status, 200, 'route gốc cho duyệt');
    assert.equal(t.db.get('SELECT status FROM ph_po WHERE id = ?', po2).status, 'approved');
    // đơn bán buôn đối tác: perm pharmacy.b2b_approve
    const pt = t.db.run("INSERT INTO ph_partners(code, name, types) VALUES ('DT1', 'Phòng khám Đối Tác', 'buyer')").id;
    const od = t.db.run("INSERT INTO ph_b2b_orders(code, partner_id, branch_id, status, total, created_at) VALUES ('BB1', ?, 1, 'pending', 3000000, ?)", pt, nowLocal()).id;
    const ob = await mgr.get('/api/m/ql/approvals?type=ph_b2b');
    assert.equal(ob.data.items.length, 1);
    assert.equal(ob.data.items[0].decide.reason_field, 'reason');
    assert.equal((await act(mgr, ob.data.items[0], false)).status, 400, 'từ chối cần lý do');
    assert.equal((await act(mgr, ob.data.items[0], false, 'Vượt hạn mức công nợ')).status, 200);
    assert.equal(t.db.get('SELECT status, reject_reason FROM ph_b2b_orders WHERE id = ?', od).reject_reason, 'Vượt hạn mức công nợ');
    // hoàn tiền: dịch vụ đã thực hiện cần quyền finance.refund_done
    const cash = await mk(t, 'ql_perm_cash', ['cashier']);
    const pid = t.db.run("INSERT INTO patients(code, full_name, branch_id) VALUES ('P-RF', 'BN hoàn tiền', 1)").id;
    const vid = t.db.run("INSERT INTO visits(code, branch_id, patient_id, status, registered_at) VALUES ('V-RF', 1, ?, 'done', ?)", pid, nowLocal()).id;
    const rc = t.db.run("INSERT INTO fin_receipts(code, visit_id, patient_id, branch_id, cashier_id, subtotal, patient_gross, patient_due, created_at) VALUES ('RC-RF', ?, ?, 1, ?, 500000, 500000, 500000, ?)", vid, pid, cash.userId, nowLocal()).id;
    t.db.run("INSERT INTO fin_refunds(receipt_id, amount, method, reason, needs_special, requested_by) VALUES (?,?,?,?,?,?)", rc, 100000, 'cash', 'Khách đổi ý', 0, cash.userId);
    t.db.run("INSERT INTO fin_refunds(receipt_id, amount, method, reason, needs_special, requested_by) VALUES (?,?,?,?,?,?)", rc, 200000, 'cash', 'Dịch vụ đã làm', 1, cash.userId);
    const rf = (await mgr.get('/api/m/ql/approvals?type=fin_refund')).data.items;
    assert.equal(rf.length, 2);
    const plain = rf.find((x) => x.amount === 100000), special = rf.find((x) => x.amount === 200000);
    assert.equal(plain.blocked, null);
    assert.equal(special.blocked, null, 'quản lý có finance.refund_done theo vai trò');
    assert.equal((await act(mgr, plain, true)).status, 200);
    assert.equal(t.db.get("SELECT status FROM fin_refunds WHERE amount = 100000").status, 'approved');
    assert.ok(auditOf(t, 'refund', plain.id).some((x) => x.user_id === mgr.userId));
    assert.equal((await t.admin.put(`/api/users/${mgr.userId}/permissions`, { deny: ['finance.refund_done'] })).status, 200);
    const sp2 = (await mgr.get('/api/m/ql/approvals?type=fin_refund')).data.items[0];
    assert.match(sp2.blocked, /finance|quyền/);
    assert.equal((await act(mgr, sp2, true)).status, 403, 'route gốc chặn đúng như đã báo');  } finally { await t.stop(); }
});

test('QL: hôm nay: lượt khám, chờ khám, lịch hẹn, doanh thu theo quyền và phạm vi', async () => {
  const t = await start();
  try {
    const mgr = await mk(t, 'ql_today', ['manager']), acc = await mk(t, 'ql_today_acc', ['admin'], 1);
    const p = (n) => t.db.run("INSERT INTO patients(code, full_name, branch_id) VALUES (?,?,1)", 'P-QT-' + n, 'BN ' + n).id;
    const visit = (n, status, regMin, extra = {}) => t.db.run('INSERT INTO visits(code, branch_id, patient_id, status, registered_at, started_at) VALUES (?,?,?,?,?,?)', 'V-QT-' + n, 1, p(n), status, nowLocal(regMin), extra.started ?? null).id;
    visit(1, 'waiting', -20); visit(2, 'waiting', -40); visit(3, 'examining', -50, { started: nowLocal(-30) }); visit(4, 'done', -90, { started: nowLocal(-70) });
    const doc = await mk(t, 'ql_today_doc', ['doctor']);
    t.db.run("INSERT INTO appointments(code, branch_id, patient_id, doctor_id, start_at, end_at, duration_min, status) VALUES ('LH1', 1, ?, ?, ?, ?, 15, 'pending')", p(5), doc.userId, dayLocal(0) + 'T23:00', dayLocal(0) + 'T23:15');
    t.db.run("INSERT INTO appointments(code, branch_id, patient_id, doctor_id, start_at, end_at, duration_min, status) VALUES ('LH2', 1, ?, ?, ?, ?, 15, 'confirmed')", p(6), doc.userId, dayLocal(0) + 'T22:00', dayLocal(0) + 'T22:15');
    const r = await mgr.get('/api/m/ql/today');
    assert.equal(r.status, 200);
    assert.equal(r.data.scope, 'management');
    assert.equal(r.data.visits.total, 4);
    assert.equal(r.data.visits.waiting_now, 2);
    assert.equal(r.data.visits.by_status.examining, 1);
    assert.ok(r.data.visits.wait_avg_min >= 29 && r.data.visits.wait_avg_min <= 31, 'chờ TB 30 phút: ' + r.data.visits.wait_avg_min);
    assert.ok(r.data.visits.wait_max_min >= 39 && r.data.visits.wait_max_min <= 41);
    assert.equal(r.data.visits.served_wait_avg_min, 20, 'từ lúc đăng ký đến lúc khám');
    assert.equal(r.data.appointments.total, 2);
    assert.equal(r.data.appointments.pending, 1);
    assert.deepEqual(Object.keys(r.data.revenue).sort(), ['receipts_today', 'today', 'trend', 'yesterday']);
    assert.ok(!JSON.stringify(r.data).includes('BN 1'), 'chỉ số liệu, không có tên bệnh nhân');
    // admin khu vực (không có vai trò quản lý, kế toán): không có số liệu chuyên môn như bảng tổng quan gốc
    const ad = await acc.get('/api/m/ql/today');
    assert.equal(ad.data.scope, 'system');
    assert.equal(ad.data.visits, null); assert.equal(ad.data.revenue, null); assert.equal(ad.data.appointments, null);
    // chủ: số lượng lượt khám + doanh thu (như finance/dashboard cho owner)
    const ow = await t.admin.get('/api/m/ql/today');
    assert.equal(ow.data.visits.total, 4);
    assert.ok(ow.data.revenue);
  } finally { await t.stop(); }
});

test('QL: cảnh báo: nguy kịch chưa xác nhận quá 30 phút (không lộ nội dung), kho, chứng chỉ, quản trị, kiosk, bảo trì, phá kính', async () => {
  const t = await start();
  try {
    const g = await region2(t);
    const mgr = await mk(t, 'ql_al', ['manager']), m2 = await mk(t, 'ql_al2', ['manager'], g.branch);
    const doc = await mk(t, 'ql_al_doc', ['doctor']), doc2 = await mk(t, 'ql_al_doc2', ['doctor'], g.branch);
    const oldTs = new Date(Date.now() - 45 * 60000).toISOString().replace('T', ' ').slice(0, 19), newTs = new Date(Date.now() - 5 * 60000).toISOString().replace('T', ' ').slice(0, 19);
    const ca = (doctor, created, ack) => t.db.run("INSERT INTO clinical_alerts(kind, doctor_id, message, created_at, ack_at) VALUES ('lab_critical', ?, ?, ?, ?)", doctor, 'Kết quả nguy kịch (trả): BN001 Nguyễn Văn Bí - Kali: 7.1 mmol/L', created, ack).id;
    ca(doc.userId, oldTs, null); ca(doc.userId, newTs, null); ca(doc.userId, oldTs, '2026-01-01 00:00:00'); ca(doc2.userId, oldTs, null);
    // kho: tồn thấp + lô hết hạn
    t.db.run('INSERT INTO ph_stock_levels(drug_id, branch_id, min_qty, reorder_qty) VALUES (1, 1, 50, 100)');
    batch(t, 1, { expiry: '2020-01-01', qty: 5 });
    // chứng chỉ sắp hết hạn
    const e = emp(t, { name: 'BS Lê Minh' });
    t.db.run("INSERT INTO hr_licenses(employee_id, type, number, expires_at) VALUES (?,?,?,?)", e, 'practice', 'CCHN-001', dayLocal(10));
    t.db.run("INSERT INTO hr_licenses(employee_id, type, number, expires_at) VALUES (?,?,?,?)", e, 'practice', 'CCHN-XA', dayLocal(200));
    // quản trị, kiosk, bảo trì
    t.db.run("INSERT INTO adm_alerts(kind, severity, message) VALUES ('rpo_breach', 'high', 'Bản sao lưu gần nhất vượt mục tiêu RPO')");
    const k = t.db.run("INSERT INTO reception_kiosks(name, token_hash, branch_id) VALUES ('Kiosk sảnh', 'h1', 1)").id;
    t.db.run("INSERT INTO reception_kiosk_alerts(kiosk_id, kind) VALUES (?, 'paper_out')", k);
    const k2 = t.db.run("INSERT INTO reception_kiosks(name, token_hash, branch_id) VALUES ('Kiosk KV2', 'h2', ?)", g.branch).id;
    t.db.run("INSERT INTO reception_kiosk_alerts(kiosk_id, kind) VALUES (?, 'printer_error')", k2);
    t.db.run("INSERT INTO reception_maintenance(target_type, target, from_at, to_at, reason) VALUES ('room', 'P01', ?, ?, 'Bảo trì điều hòa')", dayLocal(0) + 'T08:00', dayLocal(0) + 'T09:00');
    // phá kính chưa xem lại
    const pid = t.db.run("INSERT INTO patients(code, full_name, branch_id) VALUES ('P-AL', 'Bệnh nhân AL', 1)").id;
    t.db.run("INSERT INTO clinical_break_glass(user_id, user_branch_id, patient_id, patient_branch_id, reason, granted_at, expires_at) VALUES (?,?,?,?,?,?,?)", doc.userId, 1, pid, 1, 'Cấp cứu cần xem dị ứng thuốc', nowLocal(), nowLocal(60));

    const r = await mgr.get('/api/m/ql/alerts');
    assert.equal(r.status, 200);
    const kinds = r.data.items.map((x) => x.kind);
    for (const k0 of ['critical_unacked', 'low_stock', 'expired', 'license', 'admin', 'kiosk', 'maintenance', 'break_glass']) assert.ok(kinds.includes(k0) || k0 === 'admin', 'thiếu ' + k0 + ': ' + kinds);
    assert.equal(r.data.items.filter((x) => x.kind === 'critical_unacked').length, 1, 'quá 30 phút, chưa xác nhận, cùng khu vực');
    const text = JSON.stringify(r.data);
    assert.ok(!text.includes('Nguyễn Văn Bí') && !text.includes('Kali') && !text.includes('BN001'), 'không lộ kết quả/bệnh nhân');
    assert.ok(!text.includes('Kiosk KV2') && !text.includes('printer'), 'không lộ kiosk khu vực khác');
    assert.equal(r.data.items.filter((x) => x.kind === 'license').length, 1, 'chỉ chứng chỉ sắp hết hạn trong 30 ngày');
    assert.equal(r.data.high, r.data.items.filter((x) => x.severity === 'high').length);
    for (const x of r.data.items) assert.ok(x.title && x.severity && x.key, JSON.stringify(x));
    assert.ok(r.data.items.every((x) => !x.desktop || x.desktop.startsWith('#')));
    // quản lý (không phải quản trị) không thấy cảnh báo quản trị; chủ có vai trò admin thấy
    assert.ok(!kinds.includes('admin'));
    const own = await t.admin.get('/api/m/ql/alerts');
    assert.ok(own.data.items.some((x) => x.kind === 'admin'));
    assert.ok(!own.data.items.some((x) => x.kind === 'critical_unacked'), 'chủ không phải quản lý: không thêm quyền xem cảnh báo lâm sàng');
    // khu vực 2: chỉ thấy phần của mình
    const r2 = await m2.get('/api/m/ql/alerts');
    assert.equal(r2.data.items.filter((x) => x.kind === 'critical_unacked').length, 1);
    assert.ok(r2.data.items.some((x) => x.kind === 'kiosk' && x.title.includes('Kiosk KV2')));
    assert.ok(!r2.data.items.some((x) => x.kind === 'license'), 'nhân sự khu vực 1');
    assert.ok(!r2.data.items.some((x) => x.kind === 'expired' || x.kind === 'low_stock'), 'kho của chi nhánh khác');
  } finally { await t.stop(); }
});

test('QL: nguồn tin đẩy ql: hợp đồng 6.1, tin trung tính, đúng người nhận, bỏ người lập, không cột mã hóa', async () => {
  const t = await start();
  try {
    const sources = require('../modules/push/sources/ql.js');
    const { normalize } = require('../modules/push/loader.js');
    const keys = new Set();
    for (const s of sources) {
      const n = normalize(s);
      assert.ok(!keys.has(n.key), 'trùng key ' + n.key); keys.add(n.key);
      assert.ok(n.key.startsWith('ql_'));
      assert.ok(n.title.length <= 40 && n.body(1).length <= 100 && n.body(7).length <= 100);
      assert.doesNotMatch(n.title + n.body(1) + n.body(7), /bệnh nhân|kết quả|xét nghiệm|thuốc|₫|\d{3}/i, 'trung tính');
      assert.equal(n.ref.startsWith('#ql_'), true);
      assert.ok(n.every >= 15);
    }
    const hr = await mk(t, 'ql_push_hr', ['hr']), mgr = await mk(t, 'ql_push_m', ['manager']);
    const byKey = Object.fromEntries(sources.map((s) => [s.key, s]));
    const lv = byKey.ql_approvals_leave;
    const mark = lv.start(t.db);
    assert.equal(mark, 0);
    const e = emp(t, { user: mgr.userId });
    const id = leave(t, e);
    leave(t, emp(t, { name: 'Khác' }));
    const out = lv.scan(t.db, mark);
    assert.equal(out.length, 2);
    assert.deepEqual(out[0], { id, roles: ['manager'], branch_id: 1, except: [mgr.userId] }, 'bỏ chính người xin nghỉ');
    assert.deepEqual(out[1].except, []);
    assert.ok(Object.keys(out[0]).every((k) => ['id', 'roles', 'branch_id', 'except'].includes(k)), 'không tên/cột khác');
    assert.deepEqual(lv.scan(t.db, out[1].id), []);
    // đơn đã quyết thì không đẩy
    t.db.run("UPDATE hr_leaves SET status = 'approved' WHERE id = ?", id);
    assert.deepEqual(lv.scan(t.db, mark).map((x) => x.id), [out[1].id]);
    // kho: người lập bị bỏ; chi nhánh đúng
    const g = await region2(t);
    const ph = await mk(t, 'ql_push_ph', ['pharmacist'], g.branch);
    const ad = byKey.ql_approvals_ph_adjust, m0 = ad.start(t.db);
    const rid = adjReq(t, { branch: g.branch, by: ph.userId });
    assert.deepEqual(ad.scan(t.db, m0), [{ id: rid, roles: ['manager'], branch_id: g.branch, except: [ph.userId] }]);
    // nguy kịch chưa ai xác nhận quá 30 phút
    const cr = byKey.ql_critical_unacked, c0 = cr.start(t.db);
    const doc = await mk(t, 'ql_push_doc', ['doctor']);
    const old = new Date(Date.now() - 40 * 60000).toISOString().replace('T', ' ').slice(0, 19), young = new Date(Date.now() - 2 * 60000).toISOString().replace('T', ' ').slice(0, 19);
    const a1 = t.db.run("INSERT INTO clinical_alerts(kind, doctor_id, message, created_at) VALUES ('lab_critical', ?, 'x', ?)", doc.userId, old).id;
    t.db.run("INSERT INTO clinical_alerts(kind, doctor_id, message, created_at) VALUES ('lab_critical', ?, 'x', ?)", doc.userId, young);
    assert.deepEqual(cr.scan(t.db, c0), [{ id: a1, roles: ['manager'], branch_id: 1 }]);
    assert.equal(cr.urgent, true);
    // mọi nguồn chạy được trên CSDL thật (cú pháp SQL) và bảng khai báo tồn tại
    for (const s of sources) {
      for (const tb of s.tables) assert.ok(t.db.get("SELECT 1 FROM sqlite_master WHERE name = ?", tb), `${s.key}: thiếu bảng ${tb}`);
      const m = s.start(t.db); assert.equal(typeof m, 'number');
      assert.ok(Array.isArray(s.scan(t.db, 0)), s.key);
    }
    void hr;
  } finally { await t.stop(); }
});
