// NS-27: ctx.services.accounting.postJournal (sổ cái) + hàng đợi tích hợp của nhân sự gửi được bút toán lương.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');

let t, svc, acc;
const J = (extra = {}) => ({ source: 'hr_payroll', ref: 'R' + Math.random().toString(36).slice(2), date: '2027-06-30',
  lines: [{ account: '6421', debit: 1000000, credit: 0, branch_id: 1, note: 'Chi phí lương' }, { account: '334', debit: 0, credit: 1000000, note: 'Phải trả người lao động' }], ...extra });
const status = (fn) => { try { fn(); return null; } catch (e) { return e; } };
const count = (src, ref) => t.db.get('SELECT COUNT(*) n FROM fin_journal WHERE source_type = ? AND source_code = ?', src, ref).n;

test.before(async () => { t = await start(); svc = t.app.ctx.services.accounting; acc = await t.login('accountant'); });
test.after(() => t.stop());

test('dịch vụ kế toán có sẵn và ghi bút toán cân vào sổ cái', () => {
  assert.equal(typeof svc?.postJournal, 'function');
  const o = J(), r = svc.postJournal(o);
  assert.equal(r.duplicate, false); assert.equal(r.period, '2027-06'); assert.equal(r.debit, 1000000); assert.equal(r.credit, 1000000);
  const e = t.db.get('SELECT * FROM fin_journal WHERE id = ?', r.id);
  assert.equal(e.source_type, 'hr_payroll'); assert.equal(e.source_code, o.ref); assert.equal(e.entry_date, '2027-06-30'); assert.equal(e.kind, 'auto'); assert.equal(e.branch_id, 1);
  const ls = t.db.all('SELECT account, debit, credit, memo FROM fin_journal_lines WHERE entry_id = ? ORDER BY line_no', r.id);
  assert.deepEqual(ls.map(l => [l.account, l.debit, l.credit]), [['6421', 1000000, 0], ['334', 0, 1000000]]);
  assert.equal(ls[0].memo, 'Chi phí lương');
});

test('từ chối: không cân, thiếu dòng, thiếu nguồn / ref, ngày sai, số tiền sai, một dòng hai bên', () => {
  assert.match(status(() => svc.postJournal(J({ lines: [{ account: '6421', debit: 100 }, { account: '334', credit: 90 }] }))).message, /không cân/);
  assert.match(status(() => svc.postJournal(J({ lines: [{ account: '6421', debit: 100 }] }))).message, /ít nhất 2 dòng/);
  assert.match(status(() => svc.postJournal(J({ source: '' }))).message, /nguồn/);
  assert.match(status(() => svc.postJournal(J({ ref: '' }))).message, /tham chiếu/);
  assert.match(status(() => svc.postJournal(J({ date: '30/06/2027' }))).message, /YYYY-MM-DD/);
  assert.match(status(() => svc.postJournal(J({ lines: [{ account: '6421', debit: 10.5 }, { account: '334', credit: 10.5 }] }))).message, /số nguyên/);
  assert.match(status(() => svc.postJournal(J({ lines: [{ account: '6421', debit: 10, credit: 10 }, { account: '334', credit: 0, debit: 0 }] }))).message, /đúng một bên/);
  assert.match(status(() => svc.postJournal(null)).message, /nguồn/);
  assert.equal(status(() => svc.postJournal(J({ lines: [{ account: '6421', debit: 5, branch_id: 999 }, { account: '334', credit: 5 }] }))).status, 400);
});

test('từ chối tài khoản chưa có trong hệ thống tài khoản (nêu rõ mã), không tự tạo tài khoản', () => {
  const before = t.db.get('SELECT COUNT(*) n FROM fin_accounts').n, o = J({ lines: [{ account: '6425', debit: 10 }, { account: '3399', credit: 10 }] });
  const e = status(() => svc.postJournal(o));
  assert.equal(e.status, 400); assert.match(e.message, /chưa có tài khoản 6425, 3399/);
  assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_accounts').n, before); assert.equal(count(o.source, o.ref), 0);
  t.db.run("UPDATE fin_accounts SET active = 0 WHERE code = '3388'");
  assert.match(status(() => svc.postJournal(J({ lines: [{ account: '6421', debit: 10 }, { account: '3388', credit: 10 }] }))).message, /3388 đã ngưng/);
  t.db.run("UPDATE fin_accounts SET active = 1 WHERE code = '3388'");
});

test('từ chối kỳ đã khóa, không dời sang kỳ sau', () => {
  t.db.run("INSERT INTO fin_periods(period, status, closed_at) VALUES ('2025-03', 'closed', '2025-04-01')");
  const o = J({ date: '2025-03-31' }), e = status(() => svc.postJournal(o));
  assert.equal(e.status, 409); assert.match(e.message, /2025-03 đã khóa/);
  assert.equal(count(o.source, o.ref), 0); assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_journal WHERE period = '2025-04'").n, 0);
});

test('chống ghi trùng source + ref: gửi lại cùng nội dung trả bút toán cũ, khác nội dung thì 409', () => {
  const o = J(), a = svc.postJournal(o), b = svc.postJournal(JSON.parse(JSON.stringify(o)));
  assert.equal(a.duplicate, false); assert.equal(b.duplicate, true); assert.equal(b.id, a.id); assert.equal(b.code, a.code);
  assert.equal(count(o.source, o.ref), 1);
  const o2 = { ...o, lines: [{ account: '6421', debit: 2000000, branch_id: 1 }, { account: '334', credit: 2000000 }] }, e = status(() => svc.postJournal(o2));
  assert.equal(e.status, 409); assert.match(e.message, new RegExp(a.code)); assert.equal(count(o.source, o.ref), 1);
  assert.equal(svc.postJournal({ ...o, source: 'khac' }).duplicate, false, 'cùng ref nhưng khác nguồn là bút toán khác');
  // kỳ đóng sau khi đã ghi: gửi lại vẫn trả bút toán cũ (không lỗi)
  t.db.run("INSERT INTO fin_periods(period, status, closed_at) VALUES ('2027-06', 'closed', '2027-07-01')");
  assert.equal(svc.postJournal(o).duplicate, true);
  assert.equal(status(() => svc.postJournal(J())).status, 409, 'kỳ 2027-06 giờ đã khóa');
});

test('sổ ghi bút toán ngoài không sửa / xóa được (bảng fin_ext_posted chỉ thêm)', () => {
  assert.throws(() => t.db.run("DELETE FROM fin_ext_posted"), /chỉ thêm/);
  assert.throws(() => t.db.run("UPDATE fin_ext_posted SET ref = 'x'"), /chỉ thêm/);
});

// ---- hàng đợi tích hợp của nhân sự (modules/hr/ext.js, chỉ đọc): gửi nguyên kết quả journalOf, không kèm source/ref/date
const payroll = (month, extra = {}) => ({ period: month, status: 'locked', slips: 2, balanced: true, total_debit: 5000000, total_credit: 5000000, lines: [
  { account: '6421', debit: 4000000, credit: 0, memo: 'Chi phí lương', cost_center: 'Khám bệnh', branch_id: 1 }, { account: '6421', debit: 1000000, credit: 0, memo: 'BH phần đơn vị', branch_id: 1 },
  { account: '334', debit: 0, credit: 3000000, memo: 'Phải trả người lao động' }, { account: '3383', debit: 0, credit: 1000000, memo: 'BH phần đơn vị' }, { account: '112', debit: 0, credit: 1000000, memo: 'Chuyển khoản lương' }], ...extra });
const enqueue = (ref, payload) => t.db.run(`INSERT INTO hr_outbox(kind, ref, payload_json, next_at) VALUES ('payroll_journal', ?, ?, '2000-01-01T00:00:00.000Z')`, ref, JSON.stringify(payload)).id;
const box = (id) => t.db.get('SELECT status, attempts, last_error FROM hr_outbox WHERE id = ?', id);

test('hàng đợi nhân sự gửi bút toán lương: ghi vào sổ cái đúng tài khoản, gửi lại không ghi trùng', async () => {
  const id = enqueue('2027-07:all', payroll('2027-07'));
  const run = await acc.post('/api/hr/outbox/run', {});
  assert.equal(run.status, 200, JSON.stringify(run.data)); assert.ok(run.data.sent >= 1);
  assert.equal(box(id).status, 'sent', JSON.stringify(box(id)));
  const e = t.db.get("SELECT * FROM fin_journal WHERE source_type = 'hr_payroll' AND period = '2027-07'");
  assert.ok(e, 'có bút toán lương'); assert.equal(e.entry_date, '2027-07-31'); assert.equal(e.source_code, '2027-07:all', 'ref lấy từ dòng hàng đợi (ổn định theo kỳ), không theo băm nội dung');
  const tot = t.db.get('SELECT SUM(debit) d, SUM(credit) c FROM fin_journal_lines WHERE entry_id = ?', e.id); assert.equal(tot.d, 5000000); assert.equal(tot.c, 5000000);
  assert.deepEqual(t.db.all('SELECT account FROM fin_journal_lines WHERE entry_id = ? ORDER BY line_no', e.id).map(x => x.account), ['6421', '6421', '334', '3383', '112']);
  // cùng kỳ, cùng nội dung được đưa vào hàng đợi lần nữa (vd. gọi lại sau lỗi mạng): đánh dấu đã gửi, sổ không thêm bút toán
  const again = enqueue('2027-07:all', payroll('2027-07'));
  await acc.post('/api/hr/outbox/run', {});
  assert.equal(box(again).status, 'sent');
  assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_journal WHERE source_type = 'hr_payroll' AND period = '2027-07'").n, 1);
  // tính lại kỳ lương ra số khác, gửi lại cùng ref: KHÔNG thành bút toán thứ hai, báo lỗi 409 của sổ cái để kế toán xử lý
  const changed = payroll('2027-07'); changed.lines[0].debit = 4100000; changed.lines[2].credit = 3100000;
  const diff = enqueue('2027-07:all', changed);
  await acc.post('/api/hr/outbox/run', {});
  assert.equal(box(diff).status, 'failed'); assert.match(box(diff).last_error, /đã ghi .* với nội dung khác/);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_journal WHERE source_type = 'hr_payroll' AND period = '2027-07'").n, 1);
});

test('hàng đợi nhân sự: bút toán lương bị từ chối (thiếu tài khoản, kỳ khóa, không cân) ghi lỗi rõ và chờ gọi lại', async () => {
  const bad = payroll('2027-08'); bad.lines[4].account = '1129';
  const a = enqueue('2027-08:a', bad);
  t.db.run("INSERT INTO fin_periods(period, status, closed_at) VALUES ('2027-09', 'closed', '2027-10-01')");
  const b = enqueue('2027-09:all', payroll('2027-09'));
  const unbal = payroll('2027-10'); unbal.lines[2].credit = 1;
  const c = enqueue('2027-10:all', unbal);
  const run = await acc.post('/api/hr/outbox/run', {});
  assert.ok(run.data.failed >= 3);
  assert.equal(box(a).status, 'failed'); assert.match(box(a).last_error, /chưa có tài khoản 1129/);
  assert.equal(box(b).status, 'failed'); assert.match(box(b).last_error, /2027-09 đã khóa/);
  assert.equal(box(c).status, 'failed'); assert.match(box(c).last_error, /không cân/);
  assert.equal(t.db.get("SELECT COUNT(*) n FROM fin_journal WHERE source_type = 'hr_payroll' AND period IN ('2027-08','2027-09','2027-10')").n, 0);
  // kế toán thêm tài khoản còn thiếu, gọi lại: ghi được
  t.db.run("INSERT INTO fin_accounts(code, name, type, normal) VALUES ('1129', 'Tiền gửi khác', 'asset', 'debit')");
  t.db.run("UPDATE hr_outbox SET next_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", a);
  await acc.post('/api/hr/outbox/run', {});
  assert.equal(box(a).status, 'sent');
});
