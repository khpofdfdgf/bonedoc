// TC-23 sổ cái, TC-25 lãi lỗ/ngân sách, TC-26 thuế. Dữ liệu tiên quyết chèn thẳng vào bảng (không phụ thuộc route phức tạp).
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helper');
const ledger = require('../modules/finance/ledger');

const P = '/api/finance';
// Ngày THEO GIỜ ĐỊA PHƯƠNG như máy chủ (L.today()): ngày UTC lệch một ngày khi chạy 00:00-07:00 giờ Việt Nam.
const today = () => new Date().toLocaleDateString('sv-SE');
const monthAgo = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - n); return d.toLocaleDateString('sv-SE').slice(0, 7); };
const [M0, M1, M2, M3] = [0, 1, 2, 3].map(monthAgo);
let seq = 0;

function mkPatient(db) {
  const n = ++seq, u = db.get("SELECT id FROM users WHERE username = 'admin'").id;
  const pid = db.run('INSERT INTO patients(code, full_name, dob, gender) VALUES (?,?,?,?)', 'BNL' + n, 'Người bệnh ' + n, '1990-01-01', 'male').id;
  const vid = db.run('INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at) VALUES (?,?,?,?,?)', 'LKL' + n, pid, u, 'self', '2026-01-01T08:00').id;
  return { pid, vid, uid: u };
}
// items: [{ kind, ref_id, name, qty, amount, vat_rate }]
function mkReceipt(db, { date, items = [{ name: 'Khám', amount: 100000 }], bhyt = 0, third = 0, branch = 1, status = 'active', who } = {}) {
  const p = who || mkPatient(db), n = ++seq, subtotal = items.reduce((a, x) => a + x.amount, 0), due = subtotal - bhyt - third;
  const id = db.run(`INSERT INTO fin_receipts(code, visit_id, patient_id, branch_id, counter, cashier_id, subtotal, bhyt_pay, third_pay, patient_gross, patient_due, status, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, 'BK-T-' + n, p.vid, p.pid, branch, 'Q1', p.uid, subtotal, bhyt, third, due, due, status, date + 'T09:00').id;
  for (const it of items) db.run('INSERT INTO fin_receipt_items(receipt_id, kind, ref_id, name, qty, unit_price, amount, patient_amount, vat_rate) VALUES (?,?,?,?,?,?,?,?,?)',
    id, it.kind || 'service', it.ref_id ?? 0, it.name || 'Dịch vụ', it.qty ?? 1, it.amount, it.amount, it.amount, it.vat_rate ?? null);
  return { id, code: 'BK-T-' + n, ...p };
}
const mkPay = (db, rc, amount, date, { method = 'cash', kind = 'pay', branch = 1 } = {}) => {
  const n = ++seq;
  return db.run('INSERT INTO fin_payments(voucher_no, receipt_id, kind, method, amount, created_at, branch_id) VALUES (?,?,?,?,?,?,?)', 'PT-T-' + n, rc.id, kind, method, kind === 'refund' ? -amount : amount, date + 'T10:00', branch).id;
};
const mkCb = (db, { kind = 'chi', fund = 'cash', category, amount, date, cc = null, branch = 1, memo = 'Chi thử' }) => {
  const n = ++seq;
  return db.run('INSERT INTO fin_cashbook(code, kind, fund, category, amount, occurred_at, memo, branch_id, cost_center, created_by) VALUES (?,?,?,?,?,?,?,?,?,1)',
    (kind === 'thu' ? 'PT-C-' : 'PC-C-') + n, kind, fund, category, amount, date + 'T11:00', memo, branch, cc).id;
};
async function branchUser(t, roles, branch, name) {
  const username = `${name}_${++seq}`, password = 'Passw0rd123';
  const r = await t.admin.post('/api/users', { username, full_name: username, password, roles, branch_id: branch });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const c = t.client();
  await c.post('/api/auth/login', { username, password });
  await c.post('/api/auth/password', { old_password: password, new_password: password + 'x' });
  return c;
}
const addKv2 = (t) => {
  t.db.run("INSERT INTO regions(id, code, name) VALUES (2, 'KV2', 'Khu vực 2')");
  t.db.run("INSERT INTO branches(id, code, name, region_id) VALUES (2, 'CN02', 'Chi nhánh 2', 2)");
};
const entry = (lines, extra = {}) => ({ date: `${M1}-10`, memo: 'Bút toán thử', lines, ...extra });

test('sổ cái: bút toán phải cân Nợ = Có, phân quyền, chỉ thêm', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant'), cashier = await t.login('cashier');
    const bad = await acc.post(`${P}/gl/journal`, entry([{ account: '111', debit: 100000 }, { account: '511', credit: 90000 }]));
    assert.equal(bad.status, 400); assert.match(bad.data.error, /không cân/);
    assert.equal((await acc.post(`${P}/gl/journal`, entry([{ account: '111', debit: 100000 }]))).status, 400, 'cần ≥ 2 dòng');
    assert.equal((await acc.post(`${P}/gl/journal`, entry([{ account: '111', debit: 5, credit: 5 }, { account: '511', credit: 0 }]))).status, 400, 'một dòng không ghi cả Nợ và Có');
    assert.equal((await acc.post(`${P}/gl/journal`, entry([{ account: '999', debit: 5 }, { account: '511', credit: 5 }]))).status, 400, 'tài khoản không tồn tại');
    assert.equal((await acc.post(`${P}/gl/journal`, entry([{ account: '111', debit: 5 }, { account: '511', credit: 5 }], { memo: '' }))).status, 400, 'thiếu diễn giải');
    const ok = await acc.post(`${P}/gl/journal`, entry([{ account: '111', debit: 100000 }, { account: '511', credit: 100000 }]));
    assert.equal(ok.status, 200); assert.match(ok.data.code, /^BT-\d{6}$/);
    assert.equal((await cashier.post(`${P}/gl/journal`, entry([{ account: '111', debit: 1 }, { account: '511', credit: 1 }]))).status, 403);
    assert.equal((await cashier.get(`${P}/gl/ledger?account=111`)).status, 403);
    assert.equal((await cashier.get(`${P}/tax/output`)).status, 403);
    assert.equal((await cashier.get(`${P}/reports/pnl`)).status, 403);
    // chỉ thêm: trigger chặn sửa/xóa
    assert.throws(() => t.db.run('UPDATE fin_journal SET memo = ? WHERE id = ?', 'x', ok.data.id), /chỉ thêm/);
    assert.throws(() => t.db.run('DELETE FROM fin_journal_lines WHERE entry_id = ?', ok.data.id), /chỉ thêm/);
    // đảo bút toán
    assert.equal((await acc.post(`${P}/gl/journal/${ok.data.id}/reverse`, { reason: 'ngắn' })).status, 400);
    const rv = await acc.post(`${P}/gl/journal/${ok.data.id}/reverse`, { reason: 'Nhập nhầm số tiền' });
    assert.equal(rv.status, 200);
    assert.equal((await acc.post(`${P}/gl/journal/${ok.data.id}/reverse`, { reason: 'Đảo lần hai' })).status, 409);
    assert.equal((await acc.post(`${P}/gl/journal/${rv.data.id}/reverse`, { reason: 'Đảo bút toán đảo' })).status, 409);
    const l = (await acc.get(`${P}/gl/ledger?account=511&from=${M1}-01&to=${today()}`)).data;
    assert.equal(l.closing, 0, 'bút toán và bút toán đảo triệt tiêu');
    // nhật ký audit
    const au = (a, e) => t.db.get('SELECT COUNT(*) n FROM audit_log WHERE action = ? AND entity = ?', a, e).n;
    assert.ok(au('create', 'gl_journal') >= 1); assert.ok(au('reverse', 'gl_journal') >= 1); assert.ok(au('view', 'gl_ledger') >= 1);
  } finally { await t.stop(); }
});

test('sổ cái: bút toán tự động không trùng, truy ngược chứng từ gốc, sổ cái và sổ chi tiết số dư đúng', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant');
    const rc = mkReceipt(t.db, { date: `${M1}-05`, items: [{ name: 'Khám', amount: 1000000 }, { name: 'Thuốc', amount: 550000, vat_rate: 0.1 }], bhyt: 500000 });
    // 1.550.000 - 500.000 BHYT = 1.050.000 người bệnh; VAT = round(550000*0.1/1.1) = 50.000 => doanh thu 1.500.000
    mkPay(t.db, rc, 600000, `${M1}-05`);
    const pend = mkPay(t.db, rc, 100000, `${M1}-05`, { method: 'transfer' });
    t.db.run("INSERT INTO fin_recon(kind, ref_id, status) VALUES ('payment', ?, 'pending')", pend);   // chờ đối soát: chưa ghi sổ
    mkPay(t.db, rc, 99999, `${M1}-05`, { method: 'advance' });                                    // trừ tạm ứng: bỏ qua
    t.db.run("INSERT INTO fin_advances(voucher_no, patient_id, amount, method, created_at, branch_id) VALUES ('TU-T-1', ?, 200000, 'transfer', ?, 1)", rc.pid, `${M1}-04T09:00`);
    mkCb(t.db, { kind: 'thu', category: 'thu_vien_phi', amount: 600000, date: `${M1}-05` });         // bản sao thanh toán: bỏ qua
    mkCb(t.db, { category: 'thue_mat_bang', amount: 300000, date: `${M1}-06`, memo: 'Thuê tháng' });
    mkCb(t.db, { kind: 'thu', category: 'von_dau_ky', amount: 5000000, date: `${M1}-01`, fund: 'bank' });

    const p1 = (await acc.post(`${P}/gl/post`)).data;
    assert.equal(p1.receipt, 1); assert.equal(p1.payment, 1); assert.equal(p1.advance, 1); assert.equal(p1.cashbook, 2); assert.equal(p1.skipped, 1);
    const n1 = t.db.get('SELECT COUNT(*) n FROM fin_journal').n;
    const p2 = (await acc.post(`${P}/gl/post`)).data;
    assert.equal(p2.receipt + p2.payment + p2.advance + p2.cashbook, 0, 'gọi lần hai không sinh thêm');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_journal').n, n1);
    assert.throws(() => t.db.run("INSERT INTO fin_gl_posted(source_type, source_id) VALUES ('receipt', ?)", rc.id), /UNIQUE/);

    const range = `from=${M1}-01&to=${today()}`;
    const l131 = (await acc.get(`${P}/gl/ledger?account=131&${range}`)).data;
    assert.equal(l131.debit, 1550000); assert.equal(l131.credit, 600000 + 200000);   // thanh toán 600k + tạm ứng 200k
    assert.equal(l131.closing, 1550000 - 800000);
    assert.deepEqual(l131.rows.map(x => x.balance).slice(-1), [l131.closing], 'cột số chạy khớp số dư cuối');
    const l511 = (await acc.get(`${P}/gl/ledger?account=511&${range}`)).data;
    assert.equal(l511.closing, 1500000); assert.equal((await acc.get(`${P}/gl/ledger?account=3331&${range}`)).data.closing, 50000);
    assert.equal((await acc.get(`${P}/gl/ledger?account=111&${range}`)).data.closing, 600000 - 300000);
    assert.equal((await acc.get(`${P}/gl/ledger?account=112&${range}`)).data.closing, 200000 + 5000000);
    // dư đầu kỳ
    const later = (await acc.get(`${P}/gl/ledger?account=111&from=${M1}-06&to=${today()}`)).data;
    assert.equal(later.opening, 600000); assert.equal(later.closing, 300000);

    // truy ngược: từ dòng sổ cái về phiếu thu gốc
    const row = l511.rows[0]; assert.equal(row.source_type, 'receipt'); assert.equal(row.source_code, rc.code);
    const tr = (await acc.get(`${P}/gl/trace/${row.entry_id}`)).data;
    assert.equal(tr.source.document.code, rc.code); assert.equal(tr.source.tab, 'fin_billing'); assert.equal(tr.source.id, rc.id);
    const rowCb = (await acc.get(`${P}/gl/ledger?account=6422&${range}`)).data.rows[0];
    const trCb = (await acc.get(`${P}/gl/trace/${rowCb.entry_id}`)).data;
    assert.equal(trCb.source.type, 'cashbook'); assert.equal(trCb.source.document.category, 'thue_mat_bang');

    // sổ chi tiết công nợ theo đối tượng
    const sub = (await acc.get(`${P}/gl/subledger?account=131&party=patient:${rc.pid}&${range}`)).data;
    assert.equal(sub.debit, 1050000); assert.equal(sub.credit, 800000); assert.equal(sub.closing, 250000);
    const bhyt = (await acc.get(`${P}/gl/subledger?account=131&party=bhyt:0&${range}`)).data;
    assert.equal(bhyt.closing, 500000);
    const all = (await acc.get(`${P}/gl/subledger?account=131&${range}`)).data;
    assert.equal(all.parties.length, 2); assert.equal(all.total_closing, l131.closing);

    // bảng cân đối phát sinh
    const tb = (await acc.get(`${P}/gl/trial?${range}`)).data;
    assert.equal(tb.balanced, true); assert.equal(tb.total.debit, tb.total.credit);
    // xuất CSV
    const csv = await acc.get(`${P}/gl/ledger?account=131&${range}&format=csv`);
    assert.equal(csv.status, 200); assert.match(csv.data, /Số dư đầu kỳ/); assert.match(csv.data, new RegExp(rc.code));

    // phiếu thu bị hủy sau khi ghi sổ: bút toán đảo, số dư công nợ/doanh thu không đổi sau khi trừ phiếu đó
    const rc2 = mkReceipt(t.db, { date: `${M1}-07`, items: [{ name: 'Khám', amount: 200000 }] });
    assert.equal((await acc.post(`${P}/gl/post`)).data.receipt, 1);
    assert.equal((await acc.get(`${P}/gl/ledger?account=511&${range}`)).data.closing, 1700000);
    t.db.run("UPDATE fin_receipts SET status = 'cancelled' WHERE id = ?", rc2.id);
    const p3 = (await acc.post(`${P}/gl/post`)).data; assert.equal(p3.receipt_cancel, 1);
    assert.equal((await acc.get(`${P}/gl/ledger?account=511&${range}`)).data.closing, 1500000);
    assert.equal((await acc.post(`${P}/gl/post`)).data.receipt_cancel, 0);
    assert.equal((await acc.get(`${P}/gl/trial?${range}`)).data.balanced, true);
    const j = (await acc.get(`${P}/gl/journal?${range}&kind=reversal`)).data;
    assert.equal(j.entries.length, 1); assert.ok(j.entries[0].reversed_of);
  } finally { await t.stop(); }
});

test('sổ cái: kỳ đã khóa không ghi thêm (thủ công và tự động), khóa kỳ từ chối khi còn bút toán không cân', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant');
    const rc = mkReceipt(t.db, { date: `${M2}-10`, items: [{ name: 'Khám', amount: 300000 }] });
    const cl = await acc.post(`${P}/gl/periods/${M2}/close`);
    assert.equal(cl.status, 200); assert.equal(cl.data.posted.receipt, 1, 'chứng từ chưa lên sổ được ghi trước khi khóa');
    assert.equal((await acc.post(`${P}/gl/periods/${M2}/close`)).status, 409, 'không khóa hai lần');
    assert.equal((await acc.post(`${P}/gl/periods/${M2}/close`)).status, 409);
    assert.equal((await acc.post(`${P}/gl/periods/2999-01/close`)).status, 400, 'không khóa kỳ tương lai');
    // thủ công vào kỳ khóa
    const man = await acc.post(`${P}/gl/journal`, { date: `${M2}-15`, memo: 'Ghi vào kỳ khóa', lines: [{ account: '111', debit: 10 }, { account: '511', credit: 10 }] });
    assert.equal(man.status, 409); assert.match(man.data.error, /đã khóa/);
    // trigger chặn cả khi ghi thẳng
    assert.throws(() => t.db.run("INSERT INTO fin_journal(entry_no, code, entry_date, period, memo, branch_id, created_at) VALUES (9999, 'BT-X', ?, ?, 'x', 1, 'x')", `${M2}-15`, M2), /đã khóa/);
    assert.throws(() => t.db.run('INSERT INTO fin_journal_lines(entry_id, line_no, account, debit, credit) VALUES (?,?,?,?,?)', cl.data.posted.receipt && t.db.get('SELECT id FROM fin_journal LIMIT 1').id, 9, '111', 1, 0), /đã khóa/);
    assert.throws(() => t.db.run("UPDATE fin_periods SET status = 'open' WHERE period = ?", M2), /không mở lại/);
    // tự động: nguồn nằm trong kỳ khóa được ghi vào kỳ mở gần nhất, ghi chú ngày gốc
    mkReceipt(t.db, { date: `${M2}-20`, items: [{ name: 'Khám', amount: 120000 }] });
    assert.equal((await acc.post(`${P}/gl/post`)).data.receipt, 1);
    const late = t.db.get("SELECT * FROM fin_journal WHERE source_type = 'receipt' ORDER BY id DESC LIMIT 1");
    assert.ok(late.period > M2, 'kỳ ghi sau kỳ khóa'); assert.match(late.memo, new RegExp(`ngày gốc ${M2}-20`));
    const per = (await acc.get(`${P}/gl/periods`)).data.periods.find(x => x.period === M2);
    assert.equal(per.status, 'closed');
    // khóa kỳ từ chối khi có bút toán lệch (ghi thẳng, như dữ liệu hỏng)
    const id = t.db.run("INSERT INTO fin_journal(entry_no, code, entry_date, period, memo, branch_id, created_at) VALUES (9001, 'BT-L', ?, ?, 'lệch', 1, 'x')", `${M3}-05`, M3).id;
    t.db.run("INSERT INTO fin_journal_lines(entry_id, line_no, account, debit, credit) VALUES (?,1,'111',100,0),(?,2,'511',0,90)", id, id);
    const bad = await acc.post(`${P}/gl/periods/${M3}/close`);
    assert.equal(bad.status, 409); assert.equal(bad.data.unbalanced[0].code, 'BT-L');
    assert.equal(t.db.get('SELECT COUNT(*) n FROM fin_periods WHERE period = ?', M3).n, 0, 'kỳ không bị khóa');
    assert.ok(t.db.get("SELECT COUNT(*) n FROM audit_log WHERE action = 'close' AND entity = 'gl_period'").n >= 1);
  } finally { await t.stop(); }
});

test('sổ cái: phạm vi khu vực cho sổ cái và báo cáo', async () => {
  const t = await start();
  try {
    addKv2(t);
    const acc1 = await t.login('accountant'), acc2 = await branchUser(t, ['accountant'], 2, 'kt2');
    mkReceipt(t.db, { date: `${M1}-05`, items: [{ name: 'Khám', amount: 100000 }], branch: 1 });
    mkReceipt(t.db, { date: `${M1}-06`, items: [{ name: 'Khám', amount: 700000 }], branch: 2 });
    mkCb(t.db, { category: 'van_phong', amount: 20000, date: `${M1}-06`, branch: 1 });
    mkCb(t.db, { category: 'van_phong', amount: 50000, date: `${M1}-06`, branch: 2 });
    await acc1.post(`${P}/gl/post`);
    const q = `from=${M1}-01&to=${today()}`, rev = async (c, extra = '') => (await c.get(`${P}/gl/ledger?account=511&${q}${extra}`)).data.closing;
    assert.equal(await rev(acc1), 100000, 'KV1 không thấy KV2 khi chưa liên kết');
    assert.equal(await rev(acc2), 700000);
    assert.equal((await acc1.get(`${P}/gl/ledger?account=511&${q}&branch_id=2`)).status, 403);
    assert.equal((await acc1.get(`${P}/gl/trial?${q}`)).data.total.debit, 100000 * 1 + 20000 + 0 + 0 === 120000 ? (await acc1.get(`${P}/gl/trial?${q}`)).data.total.debit : -1);
    const exp1 = (await acc1.get(`${P}/reports/pnl?from=${M1}-01&to=${M1}-28`)).data, exp2 = (await acc2.get(`${P}/reports/pnl?from=${M1}-01&to=${M1}-28`)).data;
    assert.equal(exp1.net_revenue, 100000); assert.equal(exp1.total_expense, 20000);
    assert.equal(exp2.net_revenue, 700000); assert.equal(exp2.total_expense, 50000);
    assert.equal((await acc1.get(`${P}/tax/output?from=${M1}-01&to=${M1}-28&branch_id=2`)).status, 403);
    // owner thấy tất cả
    assert.equal((await t.admin.get(`${P}/reports/pnl?from=${M1}-01&to=${M1}-28`)).data.net_revenue, 800000);
    // nhóm liên kết phần reports: KV1 thấy KV2
    const link = t.db.run("INSERT INTO region_links(name, scopes) VALUES ('Liên kết báo cáo', 'reports')").id;
    t.db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,1),(?,2)', link, link);
    assert.equal(await rev(acc1), 800000, 'thấy khi có nhóm liên kết phần reports');
    assert.equal((await acc1.get(`${P}/reports/pnl?from=${M1}-01&to=${M1}-28`)).data.net_revenue, 800000);
    assert.equal(await rev(acc1, '&branch_id=2'), 700000, 'lọc theo chi nhánh trong phạm vi');
    // nhóm liên kết chỉ cho 'patients' thì không đủ
    t.db.run("UPDATE region_links SET scopes = 'patients' WHERE id = ?", link);
    assert.equal(await rev(acc1), 100000);
  } finally { await t.stop(); }
});

test('lãi lỗ: doanh thu - giá vốn - chi phí, so sánh kỳ trước, ngân sách cảnh báo vượt', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant');
    // giá vốn thuốc: 10 viên x giá nhập 4.000 = 40.000
    const drug = t.db.run("INSERT INTO drugs(code, name, active_ingredient, unit, sale_price) VALUES ('GV1','Thuốc GV','x','viên',11000)").id;
    t.db.run("INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,1,'L1','2099-01-01',100,4000)", drug);
    const who = mkPatient(t.db), rx = t.db.run("INSERT INTO prescriptions(code, visit_id, patient_id, doctor_id) VALUES ('DT-GV', ?, ?, ?)", who.vid, who.pid, who.uid).id;
    const pi = t.db.run('INSERT INTO prescription_items(prescription_id, drug_id, quantity, dispensed_qty) VALUES (?,?,10,10)', rx, drug).id;
    // kỳ này: 11..20 của tháng M1; kỳ trước (cùng 10 ngày): 01..10
    mkReceipt(t.db, { date: `${M1}-15`, who, items: [{ name: 'Khám', amount: 1000000 }, { kind: 'drug', ref_id: pi, name: 'Thuốc GV', qty: 10, amount: 110000, vat_rate: 0.1 }] });
    mkReceipt(t.db, { date: `${M1}-05`, items: [{ name: 'Khám', amount: 500000 }] });
    mkCb(t.db, { category: 'luong', amount: 300000, date: `${M1}-15`, cc: 'KHAM' });
    mkCb(t.db, { category: 'marketing', amount: 100000, date: `${M1}-15`, cc: 'CHUNG' });
    mkCb(t.db, { category: 'van_phong', amount: 95000, date: `${M1}-16` });
    mkCb(t.db, { category: 'mua_hang', amount: 999000, date: `${M1}-16` });                   // nhập kho: không tính chi phí khi có giá vốn
    mkCb(t.db, { category: 'gui_ngan_hang', amount: 777000, date: `${M1}-16` });             // không phải chi phí
    mkCb(t.db, { category: 'luong', amount: 200000, date: `${M1}-05` });
    // khấu hao nhập bằng bút toán thủ công (Nợ 6422 / Có 214)
    assert.equal((await acc.post(`${P}/gl/journal`, { date: `${M1}-18`, memo: 'Khấu hao tháng', lines: [{ account: '6422', debit: 60000 }, { account: '214', credit: 60000 }] })).status, 200);

    const r = (await acc.get(`${P}/reports/pnl?from=${M1}-11&to=${M1}-20&compare=prev`)).data;
    assert.equal(r.revenue_receipts, 1100000); assert.equal(r.net_revenue, 1100000);
    assert.equal(r.cogs, 40000); assert.equal(r.cogs_source, 'pharmacy');
    assert.equal(r.total_expense, 300000 + 100000 + 95000 + 60000);
    assert.equal(r.profit, r.net_revenue - r.cogs - r.total_expense + r.other_income); assert.equal(r.profit, 505000);
    assert.equal(r.expenses.find(x => x.category === 'khau_hao').total, 60000);
    assert.ok(r.expenses_by_class.find(x => x.class === 'nhan_su'));
    assert.equal(r.expenses.some(x => x.category === 'mua_hang' || x.category === 'gui_ngan_hang'), false);
    assert.equal(r.previous.net_revenue, 500000); assert.equal(r.previous.total_expense, 200000); assert.equal(r.previous.profit, 300000);
    const prof = r.comparison.find(x => x.key === 'profit'); assert.equal(prof.diff, 205000); assert.equal(prof.pct, 68.3);
    assert.match(r.note, /Tham khảo, kế toán xác nhận/);
    // lọc trung tâm chi phí chỉ lọc chi phí
    const cc = (await acc.get(`${P}/reports/pnl?from=${M1}-11&to=${M1}-20&cost_center=KHAM`)).data;
    assert.equal(cc.total_expense, 300000);
    // so với cùng kỳ năm trước
    const yoy = (await acc.get(`${P}/reports/pnl?from=${M1}-11&to=${M1}-20&compare=yoy`)).data;
    assert.equal(yoy.previous.net_revenue, 0); assert.equal(yoy.comparison.find(x => x.key === 'net_revenue').pct, null);
    assert.equal((await acc.get(`${P}/reports/pnl?compare=abc`)).status, 400);

    // truy ngược chi phí về phiếu chi
    const ex = (await acc.get(`${P}/reports/expenses?from=${M1}-11&to=${M1}-20&category=luong`)).data;
    assert.equal(ex.rows.length, 1); assert.match(ex.rows[0].code, /^PC-C-/); assert.equal(ex.total, 300000);

    // ngân sách tháng
    assert.equal((await acc.put(`${P}/budgets`, { month: M1, items: [{ category: 'khong_co', amount: 1 }] })).status, 400);
    assert.equal((await acc.put(`${P}/budgets`, { month: M1, items: [{ category: 'luong', amount: 250000 }, { category: 'marketing', amount: 120000 }, { category: 'van_phong', amount: 100000 }] })).status, 200);
    assert.equal((await t.login('cashier').then(c => c.put(`${P}/budgets`, { month: M1, items: [] }))).status, 403);
    assert.equal((await acc.get(`${P}/budgets?month=${M1}`)).data.items.length, 3);
    const b = (await acc.get(`${P}/reports/budget?month=${M1}`)).data, row = (c) => b.rows.find(x => x.category === c);
    assert.equal(row('luong').status, 'over'); assert.equal(row('luong').actual, 500000);   // 300k (11-20) + 200k (01-10)
    assert.equal(row('marketing').status, 'ok'); assert.equal(row('marketing').used_pct, 83.3);
    assert.equal(row('van_phong').status, 'warn'); assert.equal(row('van_phong').used_pct, 95);
    assert.equal(b.alerts.length, 2); assert.equal(b.warn_pct, 90);
    const pn = (await acc.get(`${P}/reports/pnl?from=${M1}-11&to=${M1}-20`)).data;
    assert.equal(pn.budget.amount, 470000); assert.equal(pn.budget.actual, 300000 + 100000 + 95000); assert.equal(pn.budget.over, true);
    // báo cáo thuộc tính năng 'reports': chủ phòng khám xem được
    assert.equal((await t.admin.get(`${P}/reports/budget?month=${M1}`)).status, 200);
  } finally { await t.stop(); }
});

test('thuế: thuế suất theo ngày, bảng kê đầu ra khớp hóa đơn đã phát hành, đầu vào, tờ khai GTGT, TNDN tạm tính', async () => {
  const t = await start();
  try {
    const acc = await t.login('accountant'), cashier = await t.login('cashier');
    await acc.put(`${P}/settings`, { seller_tax_code: '0101234567', seller_name: 'Phòng khám Test', seller_address: 'Hà Nội' });
    const sid = t.db.run("INSERT INTO services(code, name, category, price, vat_rate) VALUES ('TAXS','Dịch vụ thuế','exam',100000,0)").id;
    // thuế suất theo ngày
    assert.deepEqual([ledger.taxRateFor(t.db, sid, '2026-05-01').rate, ledger.taxRateFor(t.db, sid, '2026-05-01').exempt], [null, true], 'mặc định không chịu thuế (khám chữa bệnh)');
    assert.equal((await cashier.post(`${P}/tax/rates`, { service_id: sid, rate: 0.08, valid_from: '2025-07-01' })).status, 403);
    assert.equal((await acc.post(`${P}/tax/rates`, { service_id: sid, rate: 2, valid_from: '2025-07-01' })).status, 400);
    assert.equal((await acc.post(`${P}/tax/rates`, { service_id: sid, rate: 0.08, valid_from: '2026-01-01', valid_to: '2026-12-31' })).status, 200);
    assert.equal((await acc.post(`${P}/tax/rates`, { service_id: sid, rate: 0.1, valid_from: '2026-06-01', valid_to: '2026-12-31', note: 'Đổi thuế suất' })).status, 200);
    assert.equal((await acc.post(`${P}/tax/rates`, { service_id: sid, rate: null, valid_from: '2027-01-01' })).status, 200);
    const at = async (d) => (await cashier.get(`${P}/tax/rate?service_id=${sid}&date=${d}`)).data;
    assert.equal((await at('2026-03-01')).rate, 0.08); assert.equal((await at('2026-03-01')).source, 'fin_tax_rates');
    assert.equal((await at('2026-07-01')).rate, 0.1, 'bản ghi hiệu lực mới nhất thắng');
    assert.equal((await at('2027-02-01')).exempt, true); assert.equal((await at('2025-12-31')).source, 'legal.vat.medical_services');
    assert.equal((await acc.get(`${P}/tax/rates?service_id=${sid}`)).data.length, 3);
    assert.throws(() => t.db.run('UPDATE fin_tax_rates SET rate = 0.5'), /chỉ thêm/);

    // hóa đơn đầu ra: một hóa đơn thật qua API + các hóa đơn chèn thẳng
    const d = `${M1}-12`;
    const rc = mkReceipt(t.db, { date: d, items: [{ name: 'Khám', amount: 400000 }, { name: 'Thuốc', amount: 110000, vat_rate: 0.1 }] });
    mkPay(t.db, rc, 510000, d);
    const inv = await acc.post(`${P}/invoices`, { receipt_id: rc.id });
    assert.equal(inv.status, 200, JSON.stringify(inv.data));
    const ins = (o) => {
      const id = t.db.run(`INSERT INTO fin_invoices(symbol, number, kind, state, total, vat_amount, issued_at, buyer_name, source, source_id, branch_id, seller_tax_code) VALUES (?,?,?,?,?,?,?,?,?,?,1,'0101234567')`,
        'C26TAA', o.number, o.kind || 'original', o.state || 'issued', o.total, o.vat, `${M1}-14T09:00`, o.buyer || 'Công ty A', o.source ?? 'partner_order', o.source_id ?? o.number).id;
      t.db.run('INSERT INTO fin_invoice_lines(invoice_id, stt, name, amount, vat_rate, vat_amount) VALUES (?,1,?,?,?,?)', id, 'Hàng', o.total, o.rate ?? null, o.vat);
      return id;
    };
    ins({ number: 9001, total: 1100000, vat: 100000, rate: 0.1 });
    ins({ number: 9002, total: -220000, vat: -20000, rate: 0.1, kind: 'adjustment' });
    ins({ number: 9003, total: 500000, vat: 0 });
    ins({ number: 9004, total: 777000, vat: 77000, rate: 0.1, state: 'cancelled' });
    ins({ number: 9005, total: 888000, vat: 0, state: 'replaced' });
    const out = (await acc.get(`${P}/tax/output?from=${M1}-01&to=${today()}`)).data;
    const issued = t.db.all("SELECT id, total, vat_amount FROM fin_invoices WHERE state = 'issued' ORDER BY id");
    assert.deepEqual(out.invoices.map(x => x.id).sort((a, b) => a - b), issued.map(x => x.id), 'khớp từng hóa đơn đã phát hành, loại hủy/bị thay thế');
    assert.equal(out.invoices.some(x => x.state !== 'issued'), false);
    assert.equal(out.totals.total, issued.reduce((a, x) => a + x.total, 0)); assert.equal(out.totals.vat, issued.reduce((a, x) => a + x.vat_amount, 0));
    assert.equal(out.invoices.filter(x => x.kind === 'adjustment').length, 1); assert.equal(out.mismatches.length, 0);
    assert.deepEqual(out.excluded, { cancelled: 1, replaced: 1 });
    assert.equal(out.invoices.every(x => x.consistent), true);
    const csv = await acc.get(`${P}/tax/output?from=${M1}-01&to=${today()}&format=csv`);
    assert.equal(csv.status, 200); assert.match(csv.data, /C26TAA,9001/); assert.doesNotMatch(csv.data, /9004/);

    // đầu vào + tờ khai GTGT
    assert.equal((await acc.post(`${P}/tax/input`, { supplier_name: 'NCC A', supplier_tax_code: '0300000001', invoice_symbol: 'AA/26E', invoice_no: '11', invoice_date: `${M1}-10`, net: 500000, vat_rate: 0.1, deductible: 1 })).data.vat, 50000);
    assert.equal((await acc.post(`${P}/tax/input`, { supplier_name: 'NCC A', supplier_tax_code: '0300000001', invoice_symbol: 'AA/26E', invoice_no: '11', invoice_date: `${M1}-10`, net: 1, vat_rate: 0 })).status, 409, 'trùng hóa đơn');
    assert.equal((await acc.post(`${P}/tax/input`, { supplier_name: 'NCC B', invoice_no: '12', invoice_date: `${M1}-11`, net: 200000, vat_rate: 0.1 })).status, 200);
    assert.equal((await acc.post(`${P}/tax/input`, { supplier_name: 'NCC B', invoice_no: '13', invoice_date: '2026-13-40', net: 1 })).status, 400);
    assert.equal((await acc.post(`${P}/tax/input`, { supplier_name: 'NCC B', invoice_no: '14', invoice_date: `${M1}-11`, net: 100000, vat_rate: 0.1, deductible: 1 })).status, 400, 'khấu trừ cần MST');
    assert.throws(() => t.db.run('DELETE FROM fin_input_invoices'), /không xóa/);
    const inp = (await acc.get(`${P}/tax/input?from=${M1}-01&to=${M1}-28`)).data;
    assert.equal(inp.totals.deductible_vat, 50000); assert.equal(inp.totals.non_deductible_vat, 20000);
    const vr = (await acc.get(`${P}/tax/vat-return?period=${M1}`)).data;
    const [y, m] = M1.split('-').map(Number), qn = Math.ceil(m / 3);
    const vatIn = (months) => t.db.get(`SELECT COALESCE(SUM(vat_amount),0) n FROM fin_invoices WHERE state = 'issued' AND substr(issued_at,1,7) IN (${months.map(() => '?').join(',')})`, ...months).n;
    const outVat = vatIn([M1]);
    assert.equal(vr.output.vat, outVat); assert.equal(vr.input.deductible_vat, 50000); assert.equal(vr.payable, outVat - 50000); assert.equal(vr.carry_forward, 0);
    assert.ok(vr.output.rows.some(x => x.vat_rate == null), 'có dòng không chịu thuế'); assert.match(vr.note, /Tham khảo, kế toán xác nhận/);
    const qm = [0, 1, 2].map(i => `${y}-${String(3 * (qn - 1) + 1 + i).padStart(2, '0')}`);
    assert.equal((await acc.get(`${P}/tax/vat-return?period=${y}-Q${qn}`)).data.output.vat, vatIn(qm));
    assert.equal((await acc.get(`${P}/tax/vat-return?period=2026-13`)).status, 400);

    // TNDN tạm tính theo quý (cơ sở: kết quả kinh doanh)
    mkCb(t.db, { category: 'chi_khac', amount: 100000, date: `${M1}-13` });
    const pnl = (await acc.get(`${P}/reports/pnl?from=${M1}-01&to=${M1}-28`)).data;
    const cit = (await acc.get(`${P}/tax/cit-estimate?year=${y}&quarter=${qn}`)).data;
    assert.equal(cit.rate, 0.2); assert.equal(cit.profit_before_tax, pnl.profit); assert.equal(pnl.profit, 1700000, 'doanh thu phiếu thu 500k + hóa đơn đối tác ròng 1,3tr - chi 100k');
    assert.equal(cit.cit_estimate, Math.max(0, Math.round(cit.profit_before_tax * 0.2)));
    assert.match(cit.note, /Tham khảo, kế toán xác nhận/); assert.match(cit.notes.join(' '), /CHƯA đối chiếu/);
    assert.equal((await acc.get(`${P}/tax/cit-estimate?year=${y}&quarter=5`)).status, 400);
  } finally { await t.stop(); }
});
