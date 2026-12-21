// Module Tài chính: bảng giá, thu ngân, hóa đơn điện tử (mock), sổ quỹ, báo cáo, xuất BHYT mô phỏng.
// Xem docs/modules/finance.md.
const L = require('./finance/lib');
const { nowLocal, today, isMgr, posInt, nextVoucher } = L;

const CASH = ['cashier', 'accountant', 'manager'];
const BOOK = ['accountant', 'manager'];
const REPORT = ['accountant', 'manager', 'owner'];   // báo cáo quản trị: chủ phòng khám xem cả phòng khám (phạm vi theo q.scope 'reports')
const SERVICE_CATS = ['exam', 'lab', 'imaging', 'procedure', 'package'];
const METHODS = ['cash', 'transfer', 'qr', 'card'];
const CATEGORIES = {
  thu: { thu_khac: 'Thu khác', thu_ho_cod: 'Thu hộ (COD) nhận từ người giao', thu_doi_tac: 'Thu tiền đối tác mua thuốc', thu_bao_hiem: 'Thu tiền hãng bảo hiểm', ban_goi: 'Bán gói khám', von_dau_ky: 'Vốn/quỹ đầu kỳ', rut_ngan_hang: 'Rút tiền ngân hàng về quỹ', kiem_ke_thua: 'Kiểm kê thừa quỹ', dieu_chinh_ca: 'Điều chỉnh ca (thu)' },
  chi: { marketing: 'Marketing, quảng cáo', luong: 'Lương, phụ cấp', mua_hang: 'Mua vật tư, thuốc', thue_mat_bang: 'Thuê mặt bằng', dien_nuoc: 'Điện, nước, internet', van_phong: 'Văn phòng phẩm',
    thue_phi: 'Thuế, phí', gui_ngan_hang: 'Nộp tiền vào ngân hàng', chi_khac: 'Chi khác', hoan_goi: 'Hoàn gói khám', phi_pos: 'Phí POS/cổng thanh toán', kiem_ke_thieu: 'Kiểm kê thiếu quỹ', dieu_chinh_ca: 'Điều chỉnh ca (chi)' },
};
const NON_EXPENSE = ['hoan_tien', 'hoan_tam_ung', 'gui_ngan_hang', 'hoan_goi'];

const SAMPLE_SERVICES = [
  ['KB01', 'Khám nội tổng quát', 'exam', 150000, 38700], ['KB02', 'Khám nhi', 'exam', 150000, 38700], ['KB03', 'Khám tai mũi họng', 'exam', 150000, 38700],
  ['KB04', 'Khám răng hàm mặt', 'exam', 150000, 38700], ['KB05', 'Khám da liễu', 'exam', 150000, 38700], ['KB06', 'Khám sản phụ khoa', 'exam', 200000, 38700],
  ['XN01', 'Tổng phân tích tế bào máu ngoại vi', 'lab', 80000, 46200], ['XN02', 'Đường huyết mao mạch', 'lab', 40000, 15000], ['XN03', 'Đo hoạt độ AST (GOT)', 'lab', 40000, 21500],
  ['XN04', 'Đo hoạt độ ALT (GPT)', 'lab', 40000, 21500], ['XN05', 'Định lượng Creatinin', 'lab', 45000, 21500], ['XN06', 'Tổng phân tích nước tiểu', 'lab', 50000, 27400],
  ['XN07', 'Định lượng Cholesterol toàn phần', 'lab', 45000, 21500], ['CD01', 'Siêu âm ổ bụng tổng quát', 'imaging', 200000, 49300], ['CD02', 'Chụp X-quang ngực thẳng', 'imaging', 150000, 65400],
  ['CD03', 'Điện tâm đồ', 'procedure', 100000, 35400], ['TT01', 'Tiêm bắp/tiêm dưới da', 'procedure', 30000, 12000], ['TT02', 'Thay băng, cắt chỉ vết thương', 'procedure', 70000, 31600],
  ['TT03', 'Khí dung', 'procedure', 60000, 21100], ['GK01', 'Gói khám sức khỏe tổng quát', 'package', 1200000, null],
];

const getSetting = (db, k, def = null) => { const x = db.get('SELECT value FROM fin_settings WHERE key = ?', k); if (!x) return def; try { return JSON.parse(x.value); } catch { return x.value; } };
const setSetting = (db, k, v) => db.run('INSERT INTO fin_settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v));

function crc16(s) {
  let crc = 0xFFFF;
  for (const ch of Buffer.from(s, 'utf8')) { crc ^= ch << 8; for (let i = 0; i < 8; i++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF; }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
function vietQr({ bin, account, amount, content }) {   // VietQR (EMVCo) dạng NAPAS 247
  const merchant = tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', account)) + tlv('02', 'QRIBFTTA');
  const body = tlv('00', '01') + tlv('01', '12') + tlv('38', merchant) + tlv('53', '704') + (amount ? tlv('54', String(amount)) : '') + tlv('58', 'VN') + tlv('62', tlv('08', content)) + '6304';
  return body + crc16(body);
}

// Nạp dịch vụ mẫu (giá tham khảo, KẾ TOÁN PHẢI XÁC NHẬN). Chỉ chạy khi bảng trống và chưa từng nạp; ghi nhật ký hệ thống.
function seedServices(db) {
  if (db.get('SELECT COUNT(*) n FROM services').n > 0) return false;
  db.tx(() => { for (const [c, n, cat, p, b] of SAMPLE_SERVICES) db.run('INSERT OR IGNORE INTO services(code,name,category,price,bhyt_price,vat_rate) VALUES (?,?,?,?,?,0)', c, n, cat, p, b); });
  return true;
}
function seedSampleOnce(db) {
  if (getSetting(db, 'sample_services_seeded', false)) return false;
  const seeded = seedServices(db);
  setSetting(db, 'sample_services_seeded', true);
  if (seeded) db.run('INSERT INTO audit_log(action, entity, detail) VALUES (?,?,?)', 'seed', 'service', JSON.stringify({ by: 'migrate', n: SAMPLE_SERVICES.length }));
  return seeded;
}

module.exports = {
  name: 'finance',
  permissions: { 'finance.refund_done': { label: 'Duyệt hoàn tiền dịch vụ đã thực hiện', roles: ['manager'] } },
  // Tính năng gói: hóa đơn điện tử = 'einvoice', báo cáo quản trị = 'reports'. Thu tiền, phiếu thu KHÔNG gắn tính năng nào (khám bệnh không được gián đoạn).
  menu: [
    { key: 'fin_services', label: 'Bảng giá dịch vụ', roles: ['accountant', 'manager', 'cashier'], icon: 'banknote', group: 'finance', order: 10 },
    { key: 'fin_billing', label: 'Thu ngân', roles: CASH, icon: 'receipt', group: 'finance', order: 20 },
    { key: 'fin_cod', label: 'Thu hộ (COD)', roles: CASH, icon: 'truck', group: 'finance', order: 25 },
    { key: 'fin_invoices', label: 'Hóa đơn điện tử', roles: CASH, icon: 'invoice', group: 'finance', order: 30, feature: 'einvoice' },
    { key: 'fin_cashbook', label: 'Sổ quỹ & ca', roles: CASH, icon: 'wallet', group: 'finance', order: 40 },
    { key: 'fin_claims', label: 'BHYT & bảo hiểm', roles: BOOK, icon: 'shield', group: 'finance', order: 50 },
    { key: 'fin_ledger', label: 'Sổ cái & thuế', roles: BOOK, icon: 'database', group: 'finance', order: 60 },
    { key: 'fin_dashboard', label: 'Bảng điều khiển', roles: REPORT, icon: 'dashboard', group: 'finance', order: 70, feature: 'reports' },
    { key: 'fin_reports', label: 'Báo cáo tài chính', roles: REPORT, icon: 'chart', group: 'finance', order: 80, feature: 'reports' },
  ],
  migrate(db) {
    require('./finance/schema')(db);
    require('./finance/extras').migrate(db);
    require('./finance/ledger').migrate(db);
    require('./finance/claims').migrate(db);
    require('./finance/online').migrate?.(db);
    seedSampleOnce(db);   // TH-1: nạp dịch vụ mẫu khi migrate (một lần), không ghi dữ liệu qua GET
  },

  routes(r, ctx) {
    const db = ctx.db;
    const H = { db, L, CASH, BOOK, REPORT, getSetting, setSetting, CATEGORIES, NON_EXPENSE };
    const P = '/api/finance';

    // ================= TC-01/02: bảng giá =================
    const seedIfEmpty = () => seedServices(db);
    r.get(`${P}/services`, r.ANY, (q) => {   // chỉ đọc (TH-1)
      const { q: s, active, category } = q.query;
      const rows = db.all(`SELECT * FROM services WHERE (? IS NULL OR active = ?) AND (? IS NULL OR category = ?)
        AND (? IS NULL OR code LIKE ? OR name LIKE ?) ORDER BY category, code`, active ?? null, active == null ? null : Number(active), category ?? null, category ?? null,
        s ?? null, `%${s}%`, `%${s}%`);
      return { services: rows, seeded: false };
    });
    const svcFields = (b, q, partial) => {
      const o = {};
      if (!partial || b.code !== undefined) { if (!/^[A-Za-z0-9._-]{1,30}$/.test(b.code || '')) q.fail(400, 'Mã dịch vụ 1-30 ký tự chữ/số/._-'); o.code = b.code; }
      if (!partial || b.name !== undefined) { if (!String(b.name || '').trim()) q.fail(400, 'Thiếu tên dịch vụ'); o.name = String(b.name).trim(); }
      if (b.category !== undefined) { if (!SERVICE_CATS.includes(b.category)) q.fail(400, 'Nhóm dịch vụ không hợp lệ'); o.category = b.category; }
      if (!partial || b.price !== undefined) o.price = posInt(q.fail, b.price, 'Giá', { allowZero: true });
      if (b.bhyt_price !== undefined) o.bhyt_price = b.bhyt_price == null ? null : posInt(q.fail, b.bhyt_price, 'Giá BHYT', { allowZero: true });
      if (b.bhyt_code !== undefined) o.bhyt_code = b.bhyt_code || null;
      if (b.vat_rate !== undefined) { if (b.vat_rate != null && !(b.vat_rate >= 0 && b.vat_rate <= 1)) q.fail(400, 'Thuế suất VAT trong khoảng 0..1'); o.vat_rate = b.vat_rate ?? 0; }
      if (b.active !== undefined) o.active = b.active ? 1 : 0;
      return o;
    };
    const insertService = (o, userId) => {
      const id = db.run('INSERT INTO services(code,name,category,price,bhyt_price,bhyt_code,vat_rate,active) VALUES (?,?,?,?,?,?,?,?)',
        o.code, o.name, o.category ?? 'exam', o.price, o.bhyt_price ?? null, o.bhyt_code ?? null, o.vat_rate ?? 0, o.active ?? 1).id;
      db.run('INSERT INTO fin_price_history(service_id,old_price,new_price,old_bhyt_price,new_bhyt_price,changed_by) VALUES (?,?,?,?,?,?)', id, null, o.price, null, o.bhyt_price ?? null, userId);
      return id;
    };
    r.post(`${P}/services`, BOOK, (q) => {
      const o = svcFields(q.body, q, false);
      if (db.get('SELECT 1 FROM services WHERE code = ?', o.code)) q.fail(409, 'Mã dịch vụ đã tồn tại');
      const id = db.tx(() => insertService(o, q.user.id)); q.audit('create', 'service', id, o); return { id };
    });
    r.put(`${P}/services/:id`, BOOK, (q) => {
      const id = Number(q.params.id), old = db.get('SELECT * FROM services WHERE id = ?', id);
      if (!old) q.fail(404, 'Không thấy dịch vụ');
      const o = svcFields(q.body, q, true);
      if (o.code && o.code !== old.code && db.get('SELECT 1 FROM services WHERE code = ? AND id <> ?', o.code, id)) q.fail(409, 'Mã dịch vụ đã tồn tại');
      db.tx(() => {
        for (const [k, v] of Object.entries(o)) db.run(`UPDATE services SET ${k} = ? WHERE id = ?`, v, id);
        if ((o.price !== undefined && o.price !== old.price) || (o.bhyt_price !== undefined && o.bhyt_price !== old.bhyt_price))
          db.run('INSERT INTO fin_price_history(service_id,old_price,new_price,old_bhyt_price,new_bhyt_price,changed_by) VALUES (?,?,?,?,?,?)', id, old.price, o.price ?? old.price, old.bhyt_price, o.bhyt_price !== undefined ? o.bhyt_price : old.bhyt_price, q.user.id);
      });
      q.audit('update', 'service', id, o); return { ok: true };
    });
    r.get(`${P}/services/:id/history`, CASH, (q) => {
      q.audit('view', 'service_price_history', q.params.id);
      return db.all(`SELECT h.*, u.full_name changed_by_name FROM fin_price_history h LEFT JOIN users u ON u.id = h.changed_by WHERE service_id = ? ORDER BY h.id DESC`, Number(q.params.id));
    });
    r.post(`${P}/services/seed-sample`, BOOK, (q) => { const s = seedIfEmpty(); q.audit('seed', 'service', null, { seeded: s }); return { seeded: s }; });
    r.post(`${P}/services/import`, BOOK, (q) => {
      const rows = q.body.rows; if (!Array.isArray(rows) || !rows.length || rows.length > 2000) q.fail(400, 'Cần 1..2000 dòng');
      const errors = []; let created = 0, updated = 0; const seen = new Set();
      db.tx(() => rows.forEach((row, i) => {
        try {
          const code = String(row.code || '');
          if (seen.has(code)) throw new Error('Mã trùng trong tệp');
          seen.add(code);
          const ex = db.get('SELECT * FROM services WHERE code = ?', code);
          const o = svcFields({ ...row, category: row.category || ex?.category || 'exam', price: row.price ?? ex?.price }, q, false);
          if (ex) { for (const [k, v] of Object.entries(o)) db.run(`UPDATE services SET ${k} = ? WHERE id = ?`, v, ex.id); if (o.price !== ex.price) db.run('INSERT INTO fin_price_history(service_id,old_price,new_price,changed_by) VALUES (?,?,?,?)', ex.id, ex.price, o.price, q.user.id); updated++; }
          else { insertService(o, q.user.id); created++; }
        } catch (e) { errors.push({ row: i + 1, code: row?.code ?? null, error: e.message }); }
      }));
      q.audit('import', 'service', null, { created, updated, errors: errors.length }); return { created, updated, errors };
    });
    r.get(`${P}/price-lists`, CASH, () => db.all('SELECT * FROM fin_price_lists ORDER BY id'));
    r.post(`${P}/price-lists`, BOOK, (q) => {
      const b = q.body;
      if (!b.code || !b.name || !['self', 'bhyt', 'private', 'foreign', 'vip'].includes(b.audience)) q.fail(400, 'Cần mã, tên và đối tượng hợp lệ');
      if (b.valid_from && b.valid_to && b.valid_to < b.valid_from) q.fail(400, 'Ngày hết hiệu lực trước ngày bắt đầu');
      const id = db.run('INSERT INTO fin_price_lists(code,name,audience,valid_from,valid_to) VALUES (?,?,?,?,?)', b.code, b.name, b.audience, b.valid_from ?? null, b.valid_to ?? null).id;
      q.audit('create', 'price_list', id); return { id };
    });
    r.put(`${P}/price-lists/:id/items`, BOOK, (q) => {
      const id = Number(q.params.id); if (!db.get('SELECT 1 FROM fin_price_lists WHERE id = ?', id)) q.fail(404, 'Không thấy bảng giá');
      db.tx(() => { for (const it of q.body.items || []) db.run('INSERT INTO fin_price_list_items(list_id,service_id,price) VALUES (?,?,?) ON CONFLICT(list_id,service_id) DO UPDATE SET price = excluded.price', id, Number(it.service_id), posInt(q.fail, it.price, 'Giá', { allowZero: true })); });
      q.audit('update', 'price_list', id, { n: (q.body.items || []).length }); return { ok: true };
    });
    r.get(`${P}/price`, CASH, (q) => {   // giá áp dụng theo đối tượng + ngày
      const sid = Number(q.query.service_id), aud = q.query.audience || 'self', date = q.query.date || today();
      const s = db.get('SELECT * FROM services WHERE id = ?', sid); if (!s) q.fail(404, 'Không thấy dịch vụ');
      const pl = db.get(`SELECT l.code, i.price FROM fin_price_lists l JOIN fin_price_list_items i ON i.list_id = l.id AND i.service_id = ?
        WHERE l.active = 1 AND l.audience = ? AND (l.valid_from IS NULL OR l.valid_from <= ?) AND (l.valid_to IS NULL OR l.valid_to >= ?)
        ORDER BY COALESCE(l.valid_from,'') DESC LIMIT 1`, sid, aud, date, date);
      if (pl) return { price: pl.price, source: pl.code };
      return aud === 'bhyt' && s.bhyt_price != null ? { price: s.bhyt_price, source: 'services.bhyt_price' } : { price: s.price, source: 'services.price' };
    });

    // ================= Ca thu ngân =================
    const curShift = (q) => db.get("SELECT * FROM fin_shifts WHERE cashier_id = ? AND status = 'open'", q.user.id);
    const needShift = (q) => curShift(q) || q.fail(409, 'Chưa mở ca thu ngân: không thể thu/chi tiền mặt');
    H.needShift = needShift;
    r.get(`${P}/shifts/current`, CASH, (q) => {
      const s = curShift(q); return { shift: s || null, cash_balance: s ? L.cashBalance(db, s.counter) : null };
    });
    r.post(`${P}/shifts/open`, CASH, (q) => {
      if (curShift(q)) q.fail(409, 'Bạn đang có ca đang mở');
      const branch = q.user.branch_id || 1;   // ca thu ngân thuộc chi nhánh của người dùng; chi nhánh khác 1 có hậu tố B<id> để quầy không trùng giữa các chi nhánh
      const counter = (String(q.body.counter || 'Q1').slice(0, 6).replace(/[^A-Za-z0-9]/g, '') || 'Q1') + (branch > 1 ? 'B' + branch : '');
      if (db.get("SELECT 1 FROM fin_shifts WHERE counter = ? AND status = 'open'", counter)) q.fail(409, `Quầy ${counter} đang có ca mở của người khác`);
      const opening = L.cashBalance(db, counter);   // tiền đầu ca = số dư sổ quỹ tiền mặt của quầy
      const id = db.run('INSERT INTO fin_shifts(counter, cashier_id, opened_at, opening_cash, branch_id) VALUES (?,?,?,?,?)', counter, q.user.id, nowLocal(), opening, branch).id;
      q.audit('open', 'shift', id, { counter, opening }); return { id, counter, opening_cash: opening };
    });
    const shiftReport = (id) => {
      const s = db.get('SELECT s.*, u.full_name cashier_name FROM fin_shifts s JOIN users u ON u.id = s.cashier_id WHERE s.id = ?', id);
      if (!s) return null;
      const byMethod = db.all(`SELECT kind, method, COALESCE(bank,'') bank, COUNT(*) n, SUM(amount) total FROM fin_payments WHERE shift_id = ? GROUP BY kind, method, bank ORDER BY method`, id);
      const adv = db.all('SELECT method, COUNT(*) n, SUM(amount) total FROM fin_advances WHERE shift_id = ? GROUP BY method', id);
      const cb = db.get(`SELECT COALESCE(SUM(CASE WHEN kind='thu' THEN amount END),0) thu, COALESCE(SUM(CASE WHEN kind='chi' THEN amount END),0) chi FROM fin_cashbook WHERE fund='cash' AND shift_id = ?`, id);
      const cardFees = db.get("SELECT COALESCE(SUM(pos_fee),0) n FROM fin_payments WHERE shift_id = ? AND method = 'card'", id).n;
      const expected = s.opening_cash + cb.thu - cb.chi;
      return { shift: s, by_method: byMethod, advances: adv, cash_in: cb.thu, cash_out: cb.chi, expected_cash: expected, pos_fees: cardFees };
    };
    r.get(`${P}/shifts`, CASH, (q) => { const sc = L.opScope(db, q, 's.branch_id');
      return db.all(`SELECT s.*, u.full_name cashier_name FROM fin_shifts s JOIN users u ON u.id = s.cashier_id
      WHERE ${sc.sql} AND (? OR s.cashier_id = ?) ORDER BY s.id DESC LIMIT 100`, ...sc.params, isMgr(q.user) || q.user.roles.includes('accountant') ? 1 : 0, q.user.id); });
    r.get(`${P}/shifts/:id/report`, CASH, (q) => {
      const rep = shiftReport(Number(q.params.id)); if (!rep) q.fail(404, 'Không thấy ca');
      if (!L.opHas(db, q, rep.shift.branch_id)) q.fail(403, 'Ca thuộc chi nhánh/khu vực khác');
      if (rep.shift.cashier_id !== q.user.id && !(isMgr(q.user) || q.user.roles.includes('accountant'))) q.fail(403, 'Không có quyền xem ca của người khác');
      q.audit('view', 'shift', q.params.id); return rep;
    });
    r.post(`${P}/shifts/close`, CASH, (q) => {
      const s = needShift(q), counted = posInt(q.fail, q.body.counted_cash, 'Tiền kiểm đếm', { allowZero: true });
      return db.tx(() => {
        const rep = shiftReport(s.id), diff = counted - rep.expected_cash;
        const why = String(q.body.explanation || '').trim();
        if (diff !== 0 && why.length < 5) q.fail(400, `Chênh lệch ${diff} ₫ so với sổ quỹ: bắt buộc giải trình`);
        if (diff !== 0) L.cbEntry(db, q.fail, { kind: diff > 0 ? 'thu' : 'chi', fund: 'cash', counter: s.counter, category: diff > 0 ? 'kiem_ke_thua' : 'kiem_ke_thieu',
          amount: Math.abs(diff), ref_type: 'shift', ref_id: s.id, shift_id: s.id, memo: `Chốt ca #${s.id}: ${why}`, user_id: q.user.id, force: true });
        db.run("UPDATE fin_shifts SET status='closed', closed_at=?, expected_cash=?, counted_cash=?, diff=?, explanation=? WHERE id=?", nowLocal(), rep.expected_cash, counted, diff, why || null, s.id);
        q.audit('close', 'shift', s.id, { expected: rep.expected_cash, counted, diff });
        return { id: s.id, expected_cash: rep.expected_cash, counted_cash: counted, diff, report: shiftReport(s.id) };
      });
    });
    r.post(`${P}/shifts/:id/adjust`, CASH, (q) => {   // điều chỉnh ca đã chốt bằng bút toán có duyệt
      const s = db.get('SELECT * FROM fin_shifts WHERE id = ?', Number(q.params.id));
      if (!s) q.fail(404, 'Không thấy ca'); if (s.status !== 'closed') q.fail(409, 'Chỉ điều chỉnh ca đã chốt');
      if (!L.opHas(db, q, s.branch_id)) q.fail(403, 'Ca thuộc chi nhánh/khu vực khác');
      const amount = posInt(q.fail, q.body.amount, 'Số tiền'), kind = q.body.kind === 'chi' ? 'chi' : 'thu', why = String(q.body.reason || '').trim();
      if (why.length < 5) q.fail(400, 'Cần lý do điều chỉnh');
      return db.tx(() => {
        const ap = L.useApproval(db, q.fail, q.user, q.body.approval_id, 'adjust', amount);
        const e = L.cbEntry(db, q.fail, { kind, fund: 'cash', counter: s.counter, category: 'dieu_chinh_ca', amount, ref_type: 'shift', ref_id: s.id, shift_id: s.id, memo: why, approval_id: ap.id, user_id: q.user.id });
        q.audit('adjust', 'shift', s.id, { kind, amount, approval: ap.id }); return e;
      });
    });

    // ================= Phê duyệt =================
    r.post(`${P}/approvals`, CASH, (q) => {
      const b = q.body; if (!['discount', 'expense', 'waive', 'refund_advance', 'adjust'].includes(b.type)) q.fail(400, 'Loại phê duyệt không hợp lệ');
      if (String(b.reason || '').trim().length < 5) q.fail(400, 'Cần nêu lý do');
      const id = db.run('INSERT INTO fin_approvals(type,amount,reason,ref_type,ref_id,requested_by) VALUES (?,?,?,?,?,?)', b.type, posInt(q.fail, b.amount, 'Số tiền'), b.reason, b.ref_type ?? null, b.ref_id ?? null, q.user.id).id;
      q.audit('request', 'approval', id, b); return { id };
    });
    r.get(`${P}/approvals`, CASH, (q) => {
      const mine = !isMgr(q.user);
      return db.all(`SELECT a.*, u.full_name requester FROM fin_approvals a JOIN users u ON u.id = a.requested_by WHERE (? IS NULL OR a.status = ?) AND (? = 0 OR a.requested_by = ?) ORDER BY a.id DESC LIMIT 200`,
        q.query.status ?? null, q.query.status ?? null, mine ? 1 : 0, q.user.id);
    });
    const decide = (status) => (q) => {
      const a = db.get('SELECT * FROM fin_approvals WHERE id = ?', Number(q.params.id)); if (!a) q.fail(404, 'Không thấy yêu cầu');
      if (a.status !== 'pending') q.fail(409, 'Yêu cầu đã được xử lý');
      if (a.requested_by === q.user.id) q.fail(403, 'Không tự duyệt yêu cầu của mình');
      db.run('UPDATE fin_approvals SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?', status, q.user.id, nowLocal(), q.body.note ?? null, a.id);
      q.audit(status === 'approved' ? 'approve' : 'reject', 'approval', a.id, { type: a.type, amount: a.amount }); return { ok: true };
    };
    r.post(`${P}/approvals/:id/approve`, ['manager'], decide('approved'));
    r.post(`${P}/approvals/:id/reject`, ['manager'], decide('rejected'));

    require('./finance/billing')(r, ctx, H, { crc16, vietQr, shiftReport });
    require('./finance/books')(r, ctx, H, { shiftReport });
    require('./finance/invoices')(r, ctx, H);
    require('./finance/reports')(r, ctx, H);
    require('./finance/extras').routes(r, ctx, H);
    require('./finance/cod')(r, ctx, H);
    require('./finance/online')(r, ctx, H);
    require('./finance/ledger').routes(r, ctx, H);
    require('./finance/claims').routes(r, ctx, H);
  },
};
