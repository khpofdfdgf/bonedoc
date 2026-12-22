const test = require('node:test');
const assert = require('node:assert');
const { start: baseStart } = require('./helper');

// CRM tính ngày / giờ theo giờ Việt Nam (UTC+7), nên test cũng vậy; tắt khung yên tĩnh của tin chăm sóc để kết quả không phụ thuộc giờ chạy.
const ymd = (n = 0) => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
async function start() { const t = await baseStart(); t.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('reception.quiet_hours', '')"); return t; }
let seq = 0;
function seedPatient(t, over = {}) {
  const n = ++seq;
  return t.db.run('INSERT INTO patients(code, full_name, phone, email, marketing_consent, dob, gender) VALUES (?,?,?,?,?,?,?)',
    'KH' + Date.now() + n, over.name || 'Khách ' + n, over.phone === undefined ? '090000' + String(1000 + n) : over.phone, over.email ?? null,
    over.mk ?? 0, over.dob || '1990-05-05', over.gender || 'F').id;
}
const seedVisit = (t, pid, over = {}) => t.db.run('INSERT INTO visits(code, patient_id, status, registered_at) VALUES (?,?,?,?)',
  'V' + Date.now() + (++seq), pid, over.status || 'done', over.at || ymd() + ' 08:00:00').id;
function seedRx(t, vid, pid, doc, follow) {
  return t.db.run('INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id, followup_date) VALUES (?,?,?,?,?)', 'RX' + Date.now() + (++seq), vid, pid, doc, follow).id;
}
let rseq = 0;
// Phiếu thu thật (bảng của module tài chính): chèn thẳng, không qua route.
function seedReceipt(t, pid, due, over = {}) {
  const n = ++rseq, v = seedVisit(t, pid);
  const id = t.db.run("INSERT INTO fin_receipts(code, visit_id, patient_id, cashier_id, subtotal, patient_gross, patient_due, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    'PT' + Date.now() + n, v, pid, 1, due, due, due, over.status || 'active', new Date().toISOString()).id;
  const paid = over.paid ?? due;
  if (paid > 0) t.db.run("INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, created_at) VALUES (?,?,?,?,?,?)", 'VP' + Date.now() + n, id, 'pay', 'cash', paid, new Date().toISOString());
  if (over.refund) t.db.run("INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, created_at) VALUES (?,?,?,?,?,?)", 'VR' + Date.now() + n, id, 'refund', 'cash', over.refund, new Date().toISOString());
  return id;
}
const outbox = (t, w = '1=1') => t.db.all(`SELECT * FROM crm_outbox WHERE ${w} ORDER BY id`);

test('crm: phân quyền', async () => {
  const t = await start();
  try {
    const doc = await t.login('doctor'), pharm = await t.login('pharmacist'), rec = await t.login('receptionist');
    assert.equal((await doc.get('/api/crm/customers')).status, 403);
    assert.equal((await pharm.get('/api/crm/campaigns')).status, 403);
    assert.equal((await rec.get('/api/crm/customers')).status, 200);
    assert.equal((await rec.post('/api/crm/campaigns/1/confirm-ad', { confirm: true })).status, 403);
    assert.equal((await rec.post('/api/crm/outbox/dispatch')).status, 403);
    assert.equal((await rec.post('/api/crm/complaints/escalate')).status, 403);
  } finally { await t.stop(); }
});

test('crm: khách hàng, phân nhóm, thẻ, điểm không âm, hoàn hóa đơn', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), cash = await t.login('cashier');
    const a = seedPatient(t, { name: 'An', gender: 'M', dob: '1980-01-01' }), b = seedPatient(t, { name: 'Bình', gender: 'F', dob: '2015-01-01' });
    for (let i = 0; i < 5; i++) seedVisit(t, a);
    seedVisit(t, b, { at: '2020-01-01 08:00:00' });
    const all = (await rec.get('/api/crm/customers')).data;
    assert.equal(all.find(x => x.id === a).group, 'Thân thiết'); assert.equal(all.find(x => x.id === b).group, 'Ngủ đông');
    assert.match(all[0].phone, /^\*+\d{3}$/);
    assert.deepEqual((await rec.get('/api/crm/customers?gender=M&min_visits=3')).data.map(x => x.id), [a]);
    assert.deepEqual((await rec.get('/api/crm/customers?age_max=18')).data.map(x => x.id), [b]);
    const seg = await rec.post('/api/crm/segments', { name: 'Ngủ đông', rule: { inactive_days: 365, evil: 1 } });
    assert.deepEqual((await rec.get(`/api/crm/segments/${seg.data.id}/members`)).data.map(x => x.id), [b]);

    // tích điểm (C-3): chỉ từ phiếu thu thật, đã thu đủ, một lần cho mỗi phiếu, vai trò cashier/manager
    assert.equal((await cash.post('/api/crm/points/earn', { patient_id: a, invoice_ref: 'HD1', amount_vnd: 1000000, paid: true })).status, 400, 'số tiền do client gửi bị từ chối');
    assert.equal((await cash.post('/api/crm/points/earn', { patient_id: a, receipt_id: 99999 })).status, 404);
    assert.equal((await rec.post('/api/crm/points/earn', { receipt_id: 1 })).status, 403);
    const rUnpaid = seedReceipt(t, a, 1000000, { paid: 400000 });
    assert.equal((await cash.post('/api/crm/points/earn', { receipt_id: rUnpaid })).status, 409, 'chưa thu đủ');
    assert.equal((await cash.post('/api/crm/points/earn', { receipt_id: seedReceipt(t, a, 500000, { refund: 100000 }) })).status, 409, 'đã hoàn tiền');
    assert.equal((await cash.post('/api/crm/points/earn', { receipt_id: seedReceipt(t, a, 500000, { status: 'cancelled' }) })).status, 409, 'phiếu đã hủy');
    assert.equal((await cash.post('/api/crm/points/earn', { patient_id: b, receipt_id: seedReceipt(t, a, 500000) })).status, 400, 'sai bệnh nhân');
    const r1 = seedReceipt(t, a, 1000000);
    const e = await cash.post('/api/crm/points/earn', { patient_id: a, receipt_id: r1 });
    assert.equal(e.data.points_added, 100); assert.equal(e.data.balance, 100);
    assert.equal((await cash.post('/api/crm/points/earn', { receipt_id: r1 })).status, 409, 'chặn trùng phiếu thu');
    // thăng hạng ngay khi đạt ngưỡng (500 điểm)
    const r2 = seedReceipt(t, a, 4000000);
    const e2 = await cash.post('/api/crm/points/earn', { receipt_id: r2 });
    assert.equal(e2.data.tier, 'silver'); assert.equal(e2.data.balance, 500);
    assert.ok(t.db.get("SELECT 1 FROM crm_tier_history WHERE patient_id = ? AND to_tier = 'silver'", a));
    // bảng fin_* không tồn tại: từ chối
    t.db.exec('ALTER TABLE fin_payments RENAME TO fin_payments_off');
    assert.equal((await cash.post('/api/crm/points/earn', { receipt_id: r1 })).status, 409);
    t.db.exec('ALTER TABLE fin_payments_off RENAME TO fin_payments');    // đổi điểm: không đủ thì từ chối, số dư = tổng sổ cái
    assert.equal((await cash.post('/api/crm/points/redeem', { patient_id: a, points: 501 })).status, 400);
    assert.equal((await cash.post('/api/crm/points/redeem', { patient_id: a, points: 450 })).data.balance, 50);
    // hoàn hóa đơn: thu hồi, không âm
    const rv = (await cash.post('/api/crm/points/revoke', { patient_id: a, receipt_id: r2 })).data;
    assert.equal(rv.revoked, 50); assert.equal(rv.shortfall, 350); assert.equal(rv.balance, 0);
    assert.equal((await cash.post('/api/crm/points/revoke', { patient_id: a, receipt_id: r2 })).status, 409);
    assert.equal(t.db.get('SELECT SUM(delta) s FROM crm_points_ledger WHERE patient_id = ?', a).s, 0);
    assert.throws(() => t.db.run('DELETE FROM crm_points_ledger'), /append-only/);
    const card = (await rec.get(`/api/crm/customers/${a}`)).data.member.card_no;
    assert.equal((await rec.get(`/api/crm/members/lookup/${card}`)).data.patient.id, a);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'read' AND entity = 'patient' AND entity_id = ?", String(a)));
  } finally { await t.stop(); }
});

test('crm: nhắc tái khám (tin chăm sóc, không cần marketing consent, không trùng, hủy khi đã khám)', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), doc = await t.login('doctor');
    const p1 = seedPatient(t, { mk: 0 }), p2 = seedPatient(t, { mk: 0 }), p3 = seedPatient(t, { mk: 0, phone: null });
    seedRx(t, seedVisit(t, p1), p1, doc.userId, ymd(3));
    seedRx(t, seedVisit(t, p2), p2, doc.userId, ymd(3));
    seedRx(t, seedVisit(t, p3), p3, doc.userId, ymd(3));
    const c = (await rec.post('/api/crm/campaigns', { name: 'Tái khám', kind: 'recall', channel: 'sms', template: 'Chào {ten}, hẹn tái khám {ngay_kham} tại {chi_nhanh}' })).data;
    assert.equal(c.needs_ad_confirmation, false);
    const dry = (await rec.post(`/api/crm/campaigns/${c.id}/run`, { dry_run: true })).data;
    assert.equal(dry.queued, 2); assert.equal(outbox(t).length, 0);
    const run = (await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data;
    assert.equal(run.queued, 2); assert.equal(run.excluded.no_contact, 1);
    const rows = outbox(t);
    assert.ok(rows.every(r => r.category === 'care' && !/HUY/.test(r.body) && r.tpl === 'recall_remind'), 'SMS chăm sóc dùng mẫu cố định recall_remind');
    assert.match(rows[0].body, /nhắc bạn đến khám lại/); assert.ok(!/Chào|tại Phòng khám chính/.test(rows[0].body), 'không dùng nội dung tự soạn');
    // không gửi trùng
    const again = (await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data;
    assert.equal(again.queued, 0); assert.equal(again.excluded.duplicate, 2);
    // p1 đã khám trước hạn => tự hủy nhắc đang chờ
    seedVisit(t, p1);
    const r3 = (await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data;
    assert.equal(r3.cancelled_visited, 1);
    assert.equal(outbox(t, `patient_id = ${p1}`)[0].status, 'cancelled');
    // gửi: trạng thái lưu lại
    const mgr = await t.login('manager');
    const d = (await mgr.post('/api/crm/outbox/dispatch')).data;
    assert.equal(d.sent, 1);
    assert.equal(outbox(t, `patient_id = ${p2}`)[0].status, 'sent');
  } finally { await t.stop(); }
});

test('crm: tin tiếp thị chỉ cho khách đồng ý, cần xác nhận quảng cáo, hủy nhận tin', async () => {
  const t = await start();
  // Khung giờ quảng cáo 07:00-22:00 (NĐ 91/2020): mở cả ngày trong test này để kết quả không phụ thuộc giờ chạy.
  // Mỗi tệp test chạy trong tiến trình riêng: sửa bản đệm tham số pháp lý chỉ ảnh hưởng tệp này, khôi phục ở cuối.
  const L = require('../core/legal').get(), savedMsg = L.messaging;
  L.messaging = { ...(savedMsg || {}), marketing_window: { from: '00:00', to: '24:00' } };
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    const yes = seedPatient(t, { mk: 1, name: 'Có' }), no = seedPatient(t, { mk: 0, name: 'Không' }), yes2 = seedPatient(t, { mk: 1, name: 'Có2' });
    const c = (await rec.post('/api/crm/campaigns', { name: 'KM', kind: 'promo', channel: 'zalo', fallback_channel: 'sms', template: 'Ưu đãi cho {ten}' })).data;
    assert.equal(c.needs_ad_confirmation, true); assert.ok(c.warnings.length >= 1);
    assert.equal((await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).status, 409, 'chưa xác nhận quảng cáo');
    assert.equal((await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, {})).status, 400);
    assert.equal((await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true })).status, 200);
    // gửi thử 1 khách
    const test1 = (await rec.post(`/api/crm/campaigns/${c.id}/run`, { limit: 1 })).data;
    assert.equal(test1.queued, 1);
    const run = (await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data;
    assert.equal(run.queued, 1); assert.equal(run.excluded.no_consent, 1);
    assert.equal(outbox(t, `patient_id = ${no}`).length, 0, 'không đồng ý thì không bao giờ vào hàng đợi');
    const rows = outbox(t);
    assert.ok(rows.every(r => r.category === 'marketing' && /HUY/.test(r.body)));
    // sửa nội dung làm mất xác nhận
    await rec.put(`/api/crm/campaigns/${c.id}`, { template: 'Giảm 50% chữa bệnh {ten}' });
    assert.equal((await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).status, 409);
    // hủy nhận tin qua tin nhắn HUY: hủy hàng đợi, bỏ cờ đồng ý, lưu lịch sử bất biến
    const phone = t.db.get('SELECT phone FROM patients WHERE id = ?', yes).phone;
    const inb = (await rec.post('/api/crm/inbound', { phone, text: ' huy ' })).data;
    assert.equal(inb.handled, true); assert.equal(inb.cancelled, 1);
    assert.equal(t.db.get('SELECT marketing_consent m FROM patients WHERE id = ?', yes).m, 0);
    assert.equal(t.db.get('SELECT COUNT(*) n FROM crm_optout WHERE patient_id = ?', yes).n, 1);
    assert.equal((await rec.post('/api/crm/inbound', { phone, text: 'xin chào' })).data.handled, false);
    assert.throws(() => t.db.run('DELETE FROM crm_optout'), /append-only/);
    // dispatch: khách rút đồng ý sau khi xếp hàng thì không gửi
    const q2 = (await mgr.post('/api/crm/outbox/dispatch')).data;
    assert.equal(q2.sent, 1, 'chỉ khách còn đồng ý nhận tin');
    assert.equal(outbox(t, `patient_id = ${yes}`)[0].status, 'cancelled');
    // consent bị rút trực tiếp sau khi xếp hàng
    t.db.run("UPDATE crm_outbox SET status = 'queued', error = NULL WHERE patient_id = ?", yes2);
    t.db.run('UPDATE patients SET marketing_consent = 0 WHERE id = ?', yes2);
    await mgr.post('/api/crm/outbox/dispatch');
    assert.equal(t.db.all('SELECT status FROM crm_outbox WHERE patient_id = ?', yes2).every(r => r.status !== 'sent'), true);
  } finally { L.messaging = savedMsg; await t.stop(); }
});

test('crm: sinh nhật chỉ cho khách đồng ý; khung giờ quảng cáo; kênh dự phòng', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    const md = ymd().slice(5);
    const a = seedPatient(t, { mk: 1, dob: '1985-' + md }), b = seedPatient(t, { mk: 0, dob: '1985-' + md }), c0 = seedPatient(t, { mk: 1, dob: '1985-01-02', phone: '0900000fail' });
    t.db.run("UPDATE patients SET dob = '1985-' || ? WHERE id = ?", md, c0);
    t.db.run("UPDATE patients SET phone = '0900fail123', email = 'c@x.vn' WHERE id = ?", c0);
    const c = (await rec.post('/api/crm/campaigns', { name: 'SN', kind: 'birthday', channel: 'sms', fallback_channel: 'email', template: 'Chúc mừng sinh nhật {ten}' })).data;
    await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true });
    const run = (await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data;
    assert.equal(run.queued, 2); assert.equal(run.excluded.no_consent, 1);
    assert.equal((await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data.queued, 0, 'mỗi năm một lần');
    // khung giờ: scheduled_at luôn trong 07:00-22:00
    for (const r of outbox(t)) { const hm = r.scheduled_at.slice(11, 16); assert.ok(hm >= '07:00' && hm < '22:00', hm); }
    // đặt giờ ngoài khung, dispatch phải hoãn tin marketing
    t.db.run("UPDATE crm_outbox SET scheduled_at = '2000-01-01T00:00'");
    const d = (await mgr.post('/api/crm/outbox/dispatch')).data;
    const h = new Date().getHours();
    if (h >= 7 && h < 22) { assert.equal(d.sent, 1); assert.equal(d.failed, 1);
      const fb = outbox(t).filter(r => r.channel === 'email'); assert.equal(fb.length, 1, 'chuyển kênh dự phòng'); }
    else assert.equal(d.deferred, 2);
  } finally { await t.stop(); }
});

test('crm: khảo sát, khiếu nại, SLA và leo thang', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    const p = seedPatient(t), v = seedVisit(t, p), v2 = seedVisit(t, p, { status: 'waiting' });
    assert.equal((await rec.post('/api/crm/feedback/survey', { visit_id: v, nps: 11 })).status, 400);
    const s = await rec.post('/api/crm/feedback/survey', { visit_id: v, nps: 4, csat: { doctor: 5, wait: 2 } });
    assert.equal(s.data.alert, true);
    assert.equal((await rec.get('/api/crm/tasks')).data.length, 1);
    assert.equal((await rec.post('/api/crm/feedback/survey', { visit_id: v, nps: 9 })).status, 409, 'một khảo sát mỗi lượt khám');
    const sm = (await rec.get('/api/crm/feedback/summary')).data;
    assert.equal(sm.overall.nps, -100); assert.equal(sm.csat_avg.wait, 2);
    assert.equal((await rec.post('/api/crm/surveys/send', { visit_id: v2 })).status, 409, 'lượt khám chưa xong');
    // khiếu nại
    assert.equal((await rec.post('/api/crm/complaints', { patient_id: p, comment: '' })).status, 400);
    const k = (await rec.post('/api/crm/complaints', { patient_id: p, category: 'chờ đợi', comment: 'Chờ lâu' })).data;
    assert.match(k.code, /^KN\d{6}$/);
    const row = t.db.get('SELECT * FROM crm_feedback WHERE id = ?', k.id);
    assert.ok(Math.abs((new Date(row.due_first_response_at) - Date.now()) / 3600e3 - 24) < 0.1);
    assert.ok(Math.abs((new Date(row.due_resolve_at) - Date.now()) / 86400e3 - 5) < 0.1);
    // đang có khiếu nại: không gửi khảo sát trừ khi quản lý cho phép
    assert.equal((await rec.post('/api/crm/surveys/send', { visit_id: v, channel: 'sms' })).status, 409);
    assert.equal((await mgr.post('/api/crm/surveys/send', { visit_id: v, channel: 'sms', allow_open_complaint: true })).status, 200);
    assert.equal((await mgr.post('/api/crm/surveys/send', { visit_id: v, channel: 'sms', allow_open_complaint: true })).status, 409, 'chỉ một lần');
    // quá hạn => leo thang
    t.db.run("UPDATE crm_feedback SET due_first_response_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", k.id);
    assert.equal((await rec.get('/api/crm/complaints')).data[0].overdue_response, true);
    assert.equal((await mgr.post('/api/crm/complaints/escalate')).data.escalated, 1);
    assert.equal((await mgr.post('/api/crm/complaints/escalate')).data.escalated, 0, 'không leo thang liên tục');
    assert.equal(t.db.get('SELECT escalated_level l FROM crm_feedback WHERE id = ?', k.id).l, 1);
    // trạng thái
    assert.equal((await rec.put(`/api/crm/complaints/${k.id}`, { status: 'closed' })).status, 409);
    assert.equal((await rec.put(`/api/crm/complaints/${k.id}`, { status: 'resolved' })).status, 400, 'cần biện pháp khắc phục');
    assert.equal((await rec.put(`/api/crm/complaints/${k.id}`, { status: 'resolved', resolution: 'Xin lỗi, bố trí thêm quầy', satisfaction_after: 4 })).status, 200);
    assert.equal((await rec.put(`/api/crm/complaints/${k.id}`, { status: 'closed' })).status, 200);
    assert.equal((await rec.get('/api/crm/complaints?status=closed')).data[0].satisfaction_after, 4);
  } finally { await t.stop(); }
});


// ---- C-9: tin tiếp thị theo NĐ 91/2020 (nhãn QC, giới hạn tin/ngày, DNC, từ cấm, khung giờ) ----
async function promo(t, rec, mgr, name, template = 'Ưu đãi ' + name + ' cho {ten}') {
  const c = (await rec.post('/api/crm/campaigns', { name, kind: 'promo', channel: 'sms', template })).data;
  await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true });
  return c;
}

test('crm C-9: tin tiếp thị có tiền tố [QC] và cú pháp từ chối; tin nhắc lịch không có [QC]', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    const p = seedPatient(t, { mk: 1 });
    const c = await promo(t, rec, mgr, 'A');
    assert.equal((await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data.queued, 1);
    const row = outbox(t)[0];
    assert.ok(row.body.startsWith('[QC] '), row.body); assert.match(row.body, /HUY/);
    const doc = await t.login('doctor'), p2 = seedPatient(t, { mk: 0 });
    seedRx(t, seedVisit(t, p2), p2, doc.userId, ymd(3));
    const rc = (await rec.post('/api/crm/campaigns', { name: 'TK', kind: 'recall', channel: 'sms', template: 'Hẹn tái khám {ten}' })).data;
    await rec.post(`/api/crm/campaigns/${rc.id}/run`, {});
    assert.ok(!outbox(t, `patient_id = ${p2}`)[0].body.includes('[QC]'));
  } finally { await t.stop(); }
});

test('crm C-9: tối đa 3 tin quảng cáo/ngày/khách (khi xếp hàng và khi gửi)', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    const p = seedPatient(t, { mk: 1 });
    const out = [];
    for (const n of ['A', 'B', 'C', 'D']) { const c = await promo(t, rec, mgr, n); out.push((await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data); }
    assert.deepEqual(out.map(x => x.queued), [1, 1, 1, 0]);
    assert.equal(out[3].excluded.daily_limit, 1);
    assert.equal(outbox(t, `patient_id = ${p} AND category = 'marketing'`).length, 3);
    // khi gửi: đã gửi đủ 3 tin hôm nay thì tin thứ 4 bị hoãn, không gửi
    const now = new Date(), nowIso = `${ymd()}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    t.db.run("UPDATE crm_outbox SET status = 'sent', sent_at = ?", nowIso);
    t.db.run("INSERT INTO crm_outbox(patient_id, channel, category, to_addr, body, status, scheduled_at, dedupe_key) VALUES (?, 'sms', 'marketing', '0900', '[QC] x', 'queued', '2000-01-01T00:00', 'extra-1')", p);
    const d = (await mgr.post('/api/crm/outbox/dispatch')).data;
    assert.equal(d.sent, 0); assert.equal(d.deferred, 1);
    assert.equal(t.db.get("SELECT status FROM crm_outbox WHERE dedupe_key = 'extra-1'").status, 'queued');
  } finally { await t.stop(); }
});

test('crm C-9: danh sách không liên hệ (DNC) chặn tin tiếp thị theo khách và theo số điện thoại', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager'), doc = await t.login('doctor');
    const a = seedPatient(t, { mk: 1, phone: '0911000111' }), b = seedPatient(t, { mk: 1, phone: '0911000222' }), c0 = seedPatient(t, { mk: 1, phone: '+84 911 000 333' });
    assert.equal((await doc.post('/api/crm/dnc', { patient_id: a })).status, 403);
    const da = await rec.post('/api/crm/dnc', { patient_id: a, reason: 'Khách yêu cầu' }); assert.equal(da.status, 200);
    assert.equal((await rec.post('/api/crm/dnc', { phone: '0911000333' })).status, 200, 'DNC theo số, khớp cả định dạng +84');
    assert.equal((await rec.post('/api/crm/dnc', {})).status, 400);
    const c = await promo(t, rec, mgr, 'DNC');
    const run = (await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data;
    assert.equal(run.queued, 1); assert.equal(run.excluded.dnc, 2);
    assert.equal(outbox(t, `patient_id = ${b}`).length, 1);
    assert.equal((await rec.post(`/api/crm/dnc/${da.data.id}/remove`, { reason: 'x' })).status, 403);
    assert.equal((await mgr.post(`/api/crm/dnc/${da.data.id}/remove`, {})).status, 400, 'cần lý do');
    assert.equal((await mgr.post(`/api/crm/dnc/${da.data.id}/remove`, { reason: 'Khách xin nhận lại' })).status, 200);
    assert.equal((await rec.get('/api/crm/dnc')).data.length, 1);
    // tin HUY của khách tự vào DNC
    const phone = t.db.get('SELECT phone FROM patients WHERE id = ?', b).phone;
    await rec.post('/api/crm/inbound', { phone, text: 'HUY' });
    assert.ok(t.db.get('SELECT 1 FROM crm_dnc WHERE patient_id = ? AND removed_at IS NULL', b));
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'dnc_add'"));
  } finally { await t.stop(); }
});

test('crm C-9: chặn từ cấm trong quảng cáo dịch vụ y tế (đọc q.legal.messaging.forbidden_terms nếu có)', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    seedPatient(t, { mk: 1 });
    const c = (await rec.post('/api/crm/campaigns', { name: 'Cấm', kind: 'promo', channel: 'sms', template: 'Điều trị TỐT NHẤT, khỏi 100 % cho {ten}' })).data;
    assert.ok(c.warnings.some(w => /từ bị cấm/.test(w)));
    const r = await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true });
    assert.equal(r.status, 400); assert.match(r.data.error || JSON.stringify(r.data), /cấm/);
    assert.equal((await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).status, 409);
    await rec.put(`/api/crm/campaigns/${c.id}`, { template: 'Khám sức khỏe định kỳ cho {ten}' });
    assert.equal((await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true })).status, 200);
    // khóa tùy biến từ legal-params
    const legal = require('../core/legal'), real = legal.get;
    legal.get = () => ({ ...real(), messaging: { forbidden_terms: ['sức khỏe'] } });
    try {
      const r2 = await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true });
      assert.equal(r2.status, 400);
    } finally { legal.get = real; }
  } finally { await t.stop(); }
});

test('crm C-9: khung giờ gửi mặc định 07:00-22:00 và đọc từ legal messaging.marketing_window', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    seedPatient(t, { mk: 1 });
    const legal = require('../core/legal'), real = legal.get;
    legal.get = () => ({ ...real(), messaging: { marketing_window: { from: '07:00', to: '07:01' } } });   // khung gần như đóng
    try {
      const c = await promo(t, rec, mgr, 'W');
      const run = (await rec.post(`/api/crm/campaigns/${c.id}/run`, {})).data;
      const now = new Date(), hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (hm >= '07:01') assert.ok(run.scheduled_at > new Date().toLocaleDateString('sv-SE') + 'T' + hm, 'hẹn sang ngày mai 07:00');
      assert.equal(run.scheduled_at.slice(11, 16) === '07:00' || (hm >= '07:00' && hm < '07:01'), true);
    } finally { legal.get = real; }
  } finally { await t.stop(); }
});
test('crm: admin (quản trị hệ thống) bị 403 ở route CRM và không thể bỏ qua chặn khiếu nại', async () => {
  const t = await start();
  try {
    for (const u of ['/api/crm/customers', '/api/crm/campaigns', '/api/crm/complaints', '/api/crm/outbox', '/api/crm/feedback/summary'])
      assert.equal((await t.admin.get(u)).status, 403, u);
    assert.equal((await t.admin.post('/api/crm/surveys/send', {})).status, 403);
    const rec = await t.login('receptionist'), mgr = await t.login('manager');
    assert.equal((await rec.get('/api/crm/campaigns')).status, 200);
    assert.equal((await mgr.get('/api/crm/campaigns')).status, 200);
    assert.equal((await (await t.login('doctor')).get('/api/crm/campaigns')).status, 403);
  } finally { await t.stop(); }
});


// ===================== Phase 4: nhóm động, hồ sơ chăm sóc, voucher, điểm hết hạn, đồng ý, Zalo =====================
test('crm QL-01: nhóm động ≥5 điều kiện AND/OR, cập nhật theo lần refresh, xuất CSV đủ cột', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist'), doc = await t.login('doctor');
    const svc = t.db.run("INSERT INTO services(code, name, category, price) VALUES ('CRMXN01','Xét nghiệm máu','lab',100000)").id;
    const a = seedPatient(t, { name: 'An', gender: 'M', dob: '1980-01-01', mk: 1 });
    t.db.run("UPDATE patients SET address = 'Quận 1, TP.HCM', medical_history = 'Tăng huyết áp' WHERE id = ?", a);
    const b = seedPatient(t, { name: 'Bình', gender: 'F', dob: '2015-01-01' });
    for (let i = 0; i < 3; i++) { const v = seedVisit(t, a); if (i === 0) t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price) VALUES (?,?,1,100000)', v, svc); }
    seedVisit(t, b);
    const and5 = { op: 'and', conds: [
      { field: 'age', cmp: 'gte', value: 30 }, { field: 'gender', cmp: 'eq', value: 'M' }, { field: 'area', cmp: 'contains', value: 'quận 1' },
      { field: 'service', cmp: 'contains', value: 'xét nghiệm' }, { field: 'visits', cmp: 'gte', value: 3 }, { field: 'chronic', cmp: 'contains', value: 'huyết áp' }] };
    const s1 = await rec.post('/api/crm/segments', { name: 'AND', rule: and5 });
    assert.equal(s1.status, 200); assert.equal(s1.data.kind, 'dynamic');
    assert.deepEqual((await rec.get(`/api/crm/segments/${s1.data.id}/members`)).data.map(x => x.id), [a]);
    const s2 = await rec.post('/api/crm/segments', { name: 'OR', rule: { op: 'or', conds: [{ field: 'age', cmp: 'lte', value: 18 }, { field: 'spend', cmp: 'gt', value: 10000000 }] } });
    assert.deepEqual((await rec.get(`/api/crm/segments/${s2.data.id}/members`)).data.map(x => x.id), [b]);
    assert.equal((await rec.post('/api/crm/segments', { name: 'x', rule: { op: 'and', conds: [{ field: 'evil', cmp: 'eq', value: 1 }] } })).status, 400);
    assert.equal((await rec.post('/api/crm/segments', { name: 'x', rule: { op: 'xor', conds: [{ field: 'age', cmp: 'eq', value: 1 }] } })).status, 400);
    // thành viên chỉ đổi sau lần cập nhật đêm
    const c = seedPatient(t, { name: 'Cúc', gender: 'M', dob: '1970-01-01' });
    t.db.run("UPDATE patients SET address = 'Quận 1', medical_history = 'Tăng huyết áp' WHERE id = ?", c);
    for (let i = 0; i < 3; i++) { const v = seedVisit(t, c); if (i === 0) t.db.run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price) VALUES (?,?,1,100000)', v, svc); }
    t.db.run("UPDATE crm_segments SET refreshed_at = ? WHERE id = ?", new Date().toISOString(), s1.data.id);
    assert.deepEqual((await rec.get(`/api/crm/segments/${s1.data.id}/members`)).data.map(x => x.id), [a], 'chưa cập nhật đêm thì chưa thấy khách mới');
    assert.equal((await rec.post('/api/crm/segments/refresh')).status, 403);
    assert.equal((await mgr.post('/api/crm/segments/refresh')).data.refreshed, 2);
    assert.deepEqual((await rec.get(`/api/crm/segments/${s1.data.id}/members`)).data.map(x => x.id), [a, c]);
    // xuất CSV: mã KH, họ tên, SĐT, nhóm
    const csv = await rec.get(`/api/crm/segments/${s1.data.id}/export`);
    assert.equal(csv.status, 200);
    const lines = csv.data.replace(/^\uFEFF/, '').trim().split('\r\n');
    assert.equal(lines[0], 'Mã KH,Họ tên,SĐT,Nhóm'); assert.equal(lines.length, 3); assert.match(lines[1], /,An,\d+,AND$/);
    assert.equal((await doc.get(`/api/crm/segments/${s1.data.id}/export`)).status, 403);
    assert.ok(t.db.get("SELECT 1 FROM audit_log WHERE action = 'export' AND entity = 'crm_segment'"));
    // nhóm tĩnh chọn tay
    const st = await rec.post('/api/crm/segments', { name: 'Tay', kind: 'static', patient_ids: [b] });
    assert.deepEqual((await rec.get(`/api/crm/segments/${st.data.id}/members`)).data.map(x => x.id), [b]);
    await rec.put(`/api/crm/segments/${st.data.id}/members`, { add: [c], remove: [b] });
    assert.deepEqual((await rec.get(`/api/crm/segments/${st.data.id}/members`)).data.map(x => x.id), [c]);
  } finally { await t.stop(); }
});

test('crm QL-02: tương tác lưu người/thời gian/kênh, timeline lọc theo loại, task quá hạn báo đỏ', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), cash = await t.login('cashier'), doc = await t.login('doctor');
    const p = seedPatient(t, { name: 'Dũng' });
    assert.equal((await doc.post('/api/crm/interactions', { patient_id: p, type: 'call', content: 'x' })).status, 403);
    assert.equal((await rec.post('/api/crm/interactions', { patient_id: p, type: 'bad', content: 'x' })).status, 400);
    assert.equal((await rec.post('/api/crm/interactions', { patient_id: p, type: 'call', content: ' ' })).status, 400);
    const i = await rec.post('/api/crm/interactions', { patient_id: p, type: 'call', channel: 'phone', content: 'Gọi nhắc lịch', task: { title: 'Gọi lại', due_at: '2020-01-01T08:00' } });
    assert.equal(i.status, 200); assert.ok(i.data.task_id);
    await rec.post('/api/crm/interactions', { patient_id: p, type: 'note', content: 'Khách hỏi giá' });
    seedVisit(t, p);
    const tl = (await rec.get(`/api/crm/customers/${p}/timeline`)).data;
    assert.ok(['call', 'note', 'visit', 'task'].every(x => tl.types.includes(x)));
    const calls = (await rec.get(`/api/crm/customers/${p}/timeline?type=call`)).data.items;
    assert.equal(calls.length, 1); assert.equal(calls[0].channel, 'phone'); assert.ok(calls[0].actor && calls[0].at);
    assert.equal(tl.overdue_tasks, 1);
    assert.equal(tl.items.find(x => x.type === 'task').overdue, true);
    assert.equal((await rec.get('/api/crm/tasks')).data.find(x => x.id === i.data.task_id).overdue, true);
    assert.equal((await cash.get(`/api/crm/customers/${p}/timeline`)).status, 200);
    assert.throws(() => t.db.run('UPDATE crm_interactions SET content = ? WHERE id = ?', 'sửa', i.data.id), /append-only/);
  } finally { await t.stop(); }
});

test('crm QL-05: voucher hết hạn/hết lượt bị từ chối rõ ràng, giảm giá, báo cáo chương trình', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), cash = await t.login('cashier'), rec = await t.login('receptionist');
    const p = seedPatient(t);
    assert.equal((await rec.post('/api/crm/promotions', { name: 'x', kind: 'percent', value: 10 })).status, 403);
    assert.equal((await mgr.post('/api/crm/promotions', { name: 'x', kind: 'percent', value: 150 })).status, 400);
    const pr = (await mgr.post('/api/crm/promotions', { name: 'Giảm 10%', kind: 'percent', value: 10, min_amount: 100000, max_discount: 50000 })).data;
    const v = (await mgr.post('/api/crm/vouchers', { promotion_id: pr.id, count: 2, max_uses: 1 })).data;
    assert.equal(v.codes.length, 2);
    const ok = await cash.post('/api/crm/vouchers/validate', { code: v.codes[0], amount: 1000000 });
    assert.equal(ok.data.discount_vnd, 50000, 'chặn trần giảm tối đa'); assert.match(ok.data.label, /giảm 50\.000/);
    assert.equal((await cash.post('/api/crm/vouchers/validate', { code: v.codes[0], amount: 50000 })).status, 409, 'chưa đạt tối thiểu');
    assert.equal((await cash.post('/api/crm/vouchers/validate', { code: 'NOPE', amount: 1000000 })).status, 404);
    const r1 = await cash.post('/api/crm/vouchers/redeem', { code: v.codes[0], amount: 200000, patient_id: p });
    assert.equal(r1.status, 200); assert.equal(r1.data.discount_vnd, 20000);
    const again = await cash.post('/api/crm/vouchers/redeem', { code: v.codes[0], amount: 200000, patient_id: p });
    assert.equal(again.status, 409); assert.match(again.data.error, /hết lượt/);
    // hết hạn
    t.db.run("UPDATE crm_vouchers SET expires_at = '2020-01-01' WHERE code = ?", v.codes[1]);
    const exp = await cash.post('/api/crm/vouchers/validate', { code: v.codes[1], amount: 1000000 });
    assert.equal(exp.status, 409); assert.match(exp.data.error, /hết hạn/);
    // phiếu thu thật: số tiền lấy từ phiếu, dùng lại cùng phiếu là idempotent
    const mgrV = (await mgr.post('/api/crm/vouchers', { promotion_id: pr.id, max_uses: 5 })).data.codes[0];
    const rc = seedReceipt(t, p, 300000);
    const a1 = await cash.post('/api/crm/vouchers/redeem', { code: mgrV, receipt_id: rc, amount: 1 });
    assert.equal(a1.data.discount_vnd, 30000, 'amount của client bị bỏ qua khi có receipt_id');
    const a2 = await cash.post('/api/crm/vouchers/redeem', { code: mgrV, receipt_id: rc });
    assert.equal(a2.data.duplicate, true);
    const rep = (await mgr.get('/api/crm/promotions/report')).data.find(x => x.id === pr.id);
    assert.equal(rep.uses, 2); assert.equal(rep.discount_total, 50000); assert.equal(rep.revenue, 450000);
    assert.equal((await mgr.post(`/api/crm/vouchers/uses/${a1.data.use_id}/void`, { reason: 'Hoàn phiếu' })).status, 200);
    assert.equal((await mgr.get('/api/crm/promotions/report')).data.find(x => x.id === pr.id).uses, 1);
    // voucher riêng cho khách khác
    const other = seedPatient(t), mine = (await mgr.post('/api/crm/vouchers', { promotion_id: pr.id, patient_id: p })).data.codes[0];
    assert.equal((await cash.post('/api/crm/vouchers/validate', { code: mine, amount: 500000, patient_id: other })).status, 409);
  } finally { await t.stop(); }
});

test('crm QL-04: sinh nhật gửi đúng một lần cho khách đồng ý, mã ưu đãi tự sinh và hết hạn theo cấu hình', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager');
    const md = ymd().slice(5);
    const yes = seedPatient(t, { name: 'Có', mk: 1, dob: '1990-' + md }), no = seedPatient(t, { name: 'Không', mk: 0, dob: '1991-' + md }), other = seedPatient(t, { mk: 1, dob: '1990-01-02' === '1990-' + md ? '1990-03-03' : '1990-01-02' });
    const pr = (await mgr.post('/api/crm/promotions', { name: 'Sinh nhật', kind: 'amount', value: 50000 })).data;
    const c = (await mgr.post('/api/crm/campaigns', { name: 'SN', kind: 'birthday', channel: 'sms', template: 'Chúc mừng sinh nhật {ten}. Mã {ma_uu_dai} hết hạn {han_dung}.', promotion_id: pr.id, voucher_days: 7 })).data;
    await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true });
    const r1 = await mgr.post(`/api/crm/campaigns/${c.id}/run`, {});
    assert.equal(r1.data.queued, 1); assert.equal(r1.data.excluded.no_consent, 1);
    const r2 = await mgr.post(`/api/crm/campaigns/${c.id}/run`, {});
    assert.equal(r2.data.queued, 0, 'chạy lại không gửi trùng');
    const [m] = outbox(t, `patient_id = ${yes}`);
    const code = m.body.match(/SN[0-9A-F]{8}/)[0];
    assert.ok(m.body.includes(ymd(7)));
    const v = t.db.get('SELECT * FROM crm_vouchers WHERE code = ?', code);
    assert.equal(v.patient_id, yes); assert.equal(v.expires_at, ymd(7)); assert.equal(t.db.all('SELECT * FROM crm_vouchers').length, 1);
    assert.equal(outbox(t, `patient_id = ${no}`).length, 0); assert.equal(outbox(t, `patient_id = ${other}`).length, 0);
  } finally { await t.stop(); }
});

test('crm QL-07: điểm hết hạn đúng hạn (FIFO), thông báo trước 30 ngày, sổ cái nhất quán', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist');
    const p = seedPatient(t, { name: 'Em', mk: 1 }), p0 = seedPatient(t, { name: 'KhongDongY', mk: 0 });
    for (const [pid, d, k, at] of [[p0, 100, 'earn', null]]) t.db.run('INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, created_at) VALUES (?,?,?,?,?)', pid, d, k, null, new Date(Date.now() - 340 * 86400e3).toISOString().replace('T', ' ').slice(0, 19));
    const ago = (days) => new Date(Date.now() - days * 86400e3).toISOString().replace('T', ' ').slice(0, 19);
    const led = (d, kind, at) => t.db.run('INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, created_at) VALUES (?,?,?,?,?)', p, d, kind, null, at);
    led(100, 'earn', ago(400)); led(50, 'earn', ago(340)); led(70, 'earn', ago(10)); led(-30, 'redeem', ago(5));   // 190 điểm; 30 điểm đổi trừ vào lô cũ nhất
    const soon = (await rec.get('/api/crm/points/expiring')).data.find(x => x.patient_id === p);
    assert.equal(soon.points_expiring, 50, 'lô 340 ngày tuổi (50 điểm) sắp hết hạn trong 30 ngày; lô 400 ngày còn 70 sau khi trừ 30 đã đổi và đã quá hạn');
    assert.equal((await rec.post('/api/crm/points/expire')).status, 403);
    const ex = (await mgr.post('/api/crm/points/expire')).data;
    assert.equal(ex.points, 70);
    assert.equal((await mgr.post('/api/crm/points/expire')).data.points, 0, 'chạy lại cùng ngày không trừ thêm');
    const bal = t.db.get('SELECT SUM(delta) AS b FROM crm_points_ledger WHERE patient_id = ?', p).b;
    assert.equal(bal, 120);
    assert.equal((await rec.get(`/api/crm/customers/${p}`)).data.points, 120);
    const n = (await mgr.post('/api/crm/points/expiry-notice')).data;
    assert.equal(n.queued, 1); assert.equal(n.no_consent, 1, 'nhắc điểm là khuyến mãi: người chưa đồng ý nhận tiếp thị không được gửi');
    assert.equal((await mgr.post('/api/crm/points/expiry-notice')).data.queued, 0, 'không báo trùng trong tháng');
    const ob = outbox(t, "ref_type = 'points_expiry'");
    assert.equal(ob.length, 1); assert.equal(ob[0].patient_id, p); assert.equal(ob[0].category, 'marketing');
    assert.match(ob[0].body, /50 điểm/); assert.match(ob[0].body, /^\[QC\]/);
  } finally { await t.stop(); }
});

test('crm QL-11: lịch sử đồng ý/rút đồng ý bất biến và báo cáo theo khách', async () => {
  const t = await start();
  try {
    const rec = await t.login('receptionist'), cash = await t.login('cashier');
    const p = seedPatient(t, { name: 'Giang' });
    assert.equal((await rec.post('/api/crm/consent', { patient_id: p, action: 'x' })).status, 400);
    await rec.post('/api/crm/consent', { patient_id: p, action: 'grant', source: 'phieu_giay', evidence: 'Phiếu 0123', note: 'ký phiếu' });
    assert.equal(t.db.get('SELECT marketing_consent AS m FROM patients WHERE id = ?', p).m, 1);
    await rec.post('/api/crm/consent', { patient_id: p, action: 'withdraw' });
    assert.equal(t.db.get('SELECT marketing_consent AS m FROM patients WHERE id = ?', p).m, 0);
    const h = (await rec.get(`/api/crm/consent/${p}/history`)).data;
    assert.deepEqual(h.map(x => x.action), ['withdraw', 'grant']);
    assert.throws(() => t.db.run('DELETE FROM crm_consent_log'), /append-only/);
    const rep = (await rec.get('/api/crm/consent/report')).data;
    const row = rep.rows.find(x => x.id === p);
    assert.equal(row.last_action, 'withdraw'); assert.equal(row.in_dnc, 1); assert.equal(rep.summary.granted, 0);
    assert.equal((await cash.get('/api/crm/consent/report')).status, 403);
  } finally { await t.stop(); }
});

test('crm QL-10: thống kê chiến dịch gửi/thành công/thất bại/chi phí và trạng thái đã xem', async () => {
  const t = await start();
  try {
    const mgr = await t.login('manager');
    const a = seedPatient(t, { mk: 1 }), b = seedPatient(t, { mk: 1, phone: '0900fail1' });
    const c = (await mgr.post('/api/crm/campaigns', { name: 'KM', kind: 'promo', channel: 'sms', template: 'Ưu đãi tháng này' })).data;
    await mgr.post(`/api/crm/campaigns/${c.id}/confirm-ad`, { confirm: true });
    assert.equal((await mgr.post(`/api/crm/campaigns/${c.id}/run`, { limit: 1 })).data.queued, 1, 'gửi thử 1 khách');
    await mgr.post(`/api/crm/campaigns/${c.id}/run`, {});
    t.db.run("UPDATE crm_outbox SET scheduled_at = '2000-01-01T00:00'");
    t.db.run("UPDATE crm_campaigns SET status = 'active' WHERE id = ?", c.id);
    const w = await mgr.post('/api/crm/outbox/dispatch');
    assert.ok(w.data.sent + w.data.failed + w.data.deferred >= 1);
    const sent = outbox(t, "status = 'sent'");
    if (sent.length) {
      assert.equal((await mgr.post(`/api/crm/outbox/${sent[0].id}/delivery`, { status: 'read' })).status, 200);
      const s = (await mgr.get('/api/crm/campaigns')).data.find(x => x.id === c.id).summary;
      assert.equal(s.sent, sent.length); assert.equal(s.read, 1); assert.equal(s.cost_vnd, 350 * sent.length);
    }
  } finally { await t.stop(); }
});

test('crm QL-28: ZNS mock, callback có chữ ký, tin khách nhắn gắn đúng hồ sơ, token tự làm mới và cảnh báo hết hạn', async () => {
  const crypto = require('node:crypto');
  process.env.ZALO_WEBHOOK_SECRET = 'test-secret';
  const t = await start();
  try {
    const mgr = await t.login('manager'), rec = await t.login('receptionist');
    const p = seedPatient(t, { name: 'Hà', phone: '0912345678' });
    const st = (await rec.get('/api/crm/zalo/status')).data;
    assert.equal(st.connected, true); assert.equal(st.mode, 'mock');
    const z = await rec.post('/api/crm/zalo/zns/send', { patient_id: p, template_id: 'APPT01', params: { ngay: '2026-12-25' }, idempotency_key: 'k1' });
    assert.equal(z.status, 200);
    assert.equal((await rec.post('/api/crm/zalo/zns/send', { patient_id: p, template_id: 'APPT01', idempotency_key: 'k1' })).status, 409);
    assert.equal((await rec.post('/api/crm/zalo/zns/send', { patient_id: p, template_id: 'bad id!' })).status, 400);
    const call = (b, signed = true) => { const x = { timestamp: Date.now(), ...b }; if (signed) x.signature = crypto.createHmac('sha256', process.env.ZALO_WEBHOOK_SECRET).update([x.timestamp, x.event_name, x.msg_id || '', x.sender || ''].join('.')).digest('hex'); return t.client().post('/api/crm/zalo/callback', x); };
    assert.equal((await call({ event_name: 'zns_status', msg_id: z.data.provider_id, status: 'read' }, false)).status, 401);
    assert.equal((await call({ event_name: 'zns_status', msg_id: z.data.provider_id, status: 'delivered', timestamp: Date.now() - 3600e3 })).status, 400);
    const ok = await call({ event_name: 'zns_status', msg_id: z.data.provider_id, status: 'read' });
    assert.equal(ok.data.matched, 1);
    assert.equal(t.db.get('SELECT delivery_status AS d FROM crm_outbox WHERE id = ?', z.data.id).d, 'read');
    const inb = await call({ event_name: 'user_send_text', msg_id: 'm1', sender: '+84912345678', text: 'Cho tôi đổi lịch' });
    assert.equal(inb.data.linked, true);
    const box = (await rec.get('/api/crm/inbox')).data;
    assert.equal(box[0].patient_id, p); assert.equal(box[0].body, 'Cho tôi đổi lịch');
    // token: sắp hết hạn thì tự làm mới khi gửi
    t.db.run("UPDATE crm_zalo_token SET expires_at = ? WHERE id = 1", new Date(Date.now() + 600e3).toISOString());
    assert.equal((await rec.post('/api/crm/zalo/zns/send', { patient_id: p, template_id: 'APPT01' })).status, 200);
    assert.ok((await rec.get('/api/crm/zalo/status')).data.hours_left > 20);
    // hết hạn không làm mới được: cảnh báo, chặn gửi
    await mgr.post('/api/crm/zalo/token/expire');
    const bad = (await rec.get('/api/crm/zalo/status')).data;
    assert.equal(bad.connected, false); assert.match(bad.warning, /hết hạn/);
    assert.equal((await rec.post('/api/crm/zalo/zns/send', { patient_id: p, template_id: 'APPT01' })).status, 409);
    delete process.env.ZALO_WEBHOOK_SECRET;
    assert.equal((await t.client().post('/api/crm/zalo/callback', { event_name: 'zns_status' })).status, 503);
  } finally { delete process.env.ZALO_WEBHOOK_SECRET; await t.stop(); }
});
