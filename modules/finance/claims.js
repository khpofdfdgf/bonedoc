// TC-14 (lô hồ sơ BHYT: lập, kiểm cấu trúc, gửi mock, kết quả giám định, xuất toán) và TC-16 (công nợ bảo hiểm tư nhân).
// Dùng chung bảng khoản phải thu `fin_receivables`. Xem docs/modules/finance-claims.md.
const crypto = require('node:crypto');
const X = require('./xml');

const GATEWAY_NOTE = 'CHẾ ĐỘ MÔ PHỎNG: chưa gửi lên Cổng giám định BHYT thật. Cần đăng ký với cơ quan BHXH (tài khoản cổng giám định, chứng thư số) rồi thay adapter bhytGateway.';
// Adapter gửi hồ sơ (module cấp hằng số, không giữ dữ liệu). Chỉ có chế độ mock, KHÔNG gọi mạng.
const bhytGateway = {
  mode: 'mock',
  submit(batch) {
    return { ok: true, mock: true, ref: 'MOCK-GD-' + crypto.createHash('sha1').update(`${batch.code}|${batch.total_claimed}`).digest('hex').slice(0, 10).toUpperCase(), note: GATEWAY_NOTE };
  },
};
const ICD_RE = /^[A-Z]\d{2}(\.[0-9A-Z]{1,4})?$/i;
const BUCKETS = [['d0_30', '0-30 ngày'], ['d31_60', '31-60 ngày'], ['d61_90', '61-90 ngày'], ['d90p', 'Trên 90 ngày']];
const INS_OPEN = ['pending', 'submitted', 'approved'];

const dayNum = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
const addDays = (s, n) => new Date((dayNum(s) + n) * 86400000).toISOString().slice(0, 10);
const bucketOf = (age) => age <= 30 ? 'd0_30' : age <= 60 ? 'd31_60' : age <= 90 ? 'd61_90' : 'd90p';
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// Tách các dòng <ROW>...</ROW> của chuỗi XML do xml.js sinh thành { THẺ: giá trị }.
function xmlRows(xml, row) {
  const out = [];
  for (const m of xml.matchAll(new RegExp(`<${row}>(.*?)</${row}>`, 'gs'))) {
    const o = {}; for (const t of m[1].matchAll(/<([A-Z0-9_]+)>(.*?)<\/\1>/gs)) o[t[1]] = unesc(t[2]);
    out.push(o);
  }
  return out;
}
const num = (v) => Number(v);

module.exports = {
  migrate(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS fin_claim_batches(
        id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, period_from TEXT NOT NULL, period_to TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','validated','submitted','reviewed','closed','cancelled')),
        facility_code TEXT NOT NULL, branch_id INTEGER NOT NULL DEFAULT 1, record_count INTEGER NOT NULL DEFAULT 0,
        total_claimed INTEGER NOT NULL DEFAULT 0, total_approved INTEGER NOT NULL DEFAULT 0, total_rejected INTEGER NOT NULL DEFAULT 0,
        errors_json TEXT, validation_json TEXT, note TEXT, submit_ref TEXT, submit_mode TEXT, cancel_reason TEXT,
        validated_at TEXT, submitted_at TEXT, reviewed_at TEXT, closed_at TEXT, created_by INTEGER, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS fin_claim_items(
        id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES fin_claim_batches(id), visit_id INTEGER NOT NULL, ma_lk TEXT NOT NULL, patient_id INTEGER,
        claimed INTEGER NOT NULL, approved INTEGER, rejected INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','partial','rejected')), reject_reason TEXT,
        resolution TEXT NOT NULL DEFAULT 'none' CHECK(resolution IN ('none','adjust','receivable','patient')), resolution_note TEXT, receivable_id INTEGER,
        resolved_by INTEGER, resolved_at TEXT, active INTEGER NOT NULL DEFAULT 1, snapshot TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS ux_fin_claim_items_visit ON fin_claim_items(visit_id) WHERE active = 1;
      CREATE INDEX IF NOT EXISTS ix_fin_claim_items_batch ON fin_claim_items(batch_id);
      CREATE TABLE IF NOT EXISTS fin_claim_adjustments(
        id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, item_id INTEGER NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL, approval_id INTEGER, created_by INTEGER, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS fin_receivables(
        id INTEGER PRIMARY KEY, payer_type TEXT NOT NULL CHECK(payer_type IN ('bhyt','insurer','patient')), payer_ref TEXT, ref_type TEXT NOT NULL, ref_id INTEGER NOT NULL,
        patient_id INTEGER, amount INTEGER NOT NULL CHECK(amount > 0), paid INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','settled','written_off')),
        note TEXT, branch_id INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS ix_fin_recv_payer ON fin_receivables(payer_type, status);
      CREATE TABLE IF NOT EXISTS fin_ins_claims(
        id INTEGER PRIMARY KEY, third_id INTEGER UNIQUE NOT NULL REFERENCES fin_third_party(id), receipt_id INTEGER NOT NULL REFERENCES fin_receipts(id), policy_id INTEGER,
        insurer TEXT NOT NULL, patient_id INTEGER, amount INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','submitted','approved','rejected','paid','to_patient')),
        submitted_at TEXT, approved_amount INTEGER, paid_amount INTEGER NOT NULL DEFAULT 0, reject_reason TEXT, due_date TEXT, branch_id INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS ix_fin_ins_claims_insurer ON fin_ins_claims(insurer, status);
      CREATE TABLE IF NOT EXISTS fin_ins_payments(
        id INTEGER PRIMARY KEY, insurer TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), received_at TEXT NOT NULL, method TEXT NOT NULL DEFAULT 'transfer', ref TEXT,
        cashbook_id INTEGER, branch_id INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS fin_ins_alloc(
        id INTEGER PRIMARY KEY, payment_id INTEGER NOT NULL REFERENCES fin_ins_payments(id), claim_id INTEGER NOT NULL REFERENCES fin_ins_claims(id), amount INTEGER NOT NULL CHECK(amount > 0));

      CREATE TRIGGER IF NOT EXISTS fin_cb_lock BEFORE UPDATE ON fin_claim_batches BEGIN
        SELECT RAISE(ABORT, 'fin_claim_batches: lô đã đóng, không sửa') WHERE OLD.status IN ('closed','cancelled');
        SELECT RAISE(ABORT, 'fin_claim_batches: số liệu lô bất biến') WHERE NEW.code <> OLD.code OR NEW.period_from <> OLD.period_from OR NEW.period_to <> OLD.period_to
          OR NEW.branch_id <> OLD.branch_id OR NEW.total_claimed <> OLD.total_claimed OR NEW.record_count <> OLD.record_count OR NEW.created_at <> OLD.created_at;
        SELECT RAISE(ABORT, 'fin_claim_batches: mã cơ sở chỉ đổi khi lô còn nháp') WHERE OLD.status <> 'draft' AND NEW.facility_code <> OLD.facility_code;
        SELECT RAISE(ABORT, 'fin_claim_batches: kết quả giám định chỉ ghi một lần') WHERE (NEW.total_approved <> OLD.total_approved OR NEW.total_rejected <> OLD.total_rejected) AND OLD.status <> 'submitted';
      END;
      CREATE TRIGGER IF NOT EXISTS fin_cb_no_del BEFORE DELETE ON fin_claim_batches BEGIN SELECT RAISE(ABORT, 'fin_claim_batches: không xóa'); END;
      CREATE TRIGGER IF NOT EXISTS fin_ci_lock BEFORE UPDATE ON fin_claim_items BEGIN
        SELECT RAISE(ABORT, 'fin_claim_items: số liệu hồ sơ bất biến') WHERE NEW.claimed <> OLD.claimed OR NEW.batch_id <> OLD.batch_id OR NEW.visit_id <> OLD.visit_id OR NEW.ma_lk <> OLD.ma_lk OR NEW.snapshot <> OLD.snapshot;
        SELECT RAISE(ABORT, 'fin_claim_items: kết quả giám định chỉ ghi một lần') WHERE OLD.status <> 'pending' AND (NEW.status <> OLD.status OR NEW.approved IS NOT OLD.approved OR NEW.rejected <> OLD.rejected);
        SELECT RAISE(ABORT, 'fin_claim_items: xuất toán đã xử lý, không đổi') WHERE OLD.resolution <> 'none' AND NEW.resolution <> OLD.resolution;
      END;
      CREATE TRIGGER IF NOT EXISTS fin_ci_no_del BEFORE DELETE ON fin_claim_items BEGIN SELECT RAISE(ABORT, 'fin_claim_items: không xóa'); END;
      CREATE TRIGGER IF NOT EXISTS fin_cadj_no_upd BEFORE UPDATE ON fin_claim_adjustments BEGIN SELECT RAISE(ABORT, 'fin_claim_adjustments: chỉ thêm'); END;
      CREATE TRIGGER IF NOT EXISTS fin_cadj_no_del BEFORE DELETE ON fin_claim_adjustments BEGIN SELECT RAISE(ABORT, 'fin_claim_adjustments: chỉ thêm'); END;
      CREATE TRIGGER IF NOT EXISTS fin_recv_lock BEFORE UPDATE ON fin_receivables BEGIN
        SELECT RAISE(ABORT, 'fin_receivables: số tiền/đối tượng khoản phải thu bất biến') WHERE NEW.amount <> OLD.amount OR NEW.payer_type <> OLD.payer_type OR NEW.ref_id <> OLD.ref_id OR NEW.ref_type <> OLD.ref_type;
      END;
      CREATE TRIGGER IF NOT EXISTS fin_recv_no_del BEFORE DELETE ON fin_receivables BEGIN SELECT RAISE(ABORT, 'fin_receivables: không xóa'); END;
      CREATE TRIGGER IF NOT EXISTS fin_ic_lock BEFORE UPDATE ON fin_ins_claims BEGIN
        SELECT RAISE(ABORT, 'fin_ins_claims: số tiền/chứng từ bất biến') WHERE NEW.amount <> OLD.amount OR NEW.third_id <> OLD.third_id OR NEW.receipt_id <> OLD.receipt_id OR NEW.insurer <> OLD.insurer;
      END;
      CREATE TRIGGER IF NOT EXISTS fin_ic_no_del BEFORE DELETE ON fin_ins_claims BEGIN SELECT RAISE(ABORT, 'fin_ins_claims: không xóa'); END;
      CREATE TRIGGER IF NOT EXISTS fin_ip_no_upd BEFORE UPDATE ON fin_ins_payments BEGIN SELECT RAISE(ABORT, 'fin_ins_payments: lô thanh toán chỉ thêm'); END;
      CREATE TRIGGER IF NOT EXISTS fin_ip_no_del BEFORE DELETE ON fin_ins_payments BEGIN SELECT RAISE(ABORT, 'fin_ins_payments: lô thanh toán chỉ thêm'); END;
      CREATE TRIGGER IF NOT EXISTS fin_ia_no_upd BEFORE UPDATE ON fin_ins_alloc BEGIN SELECT RAISE(ABORT, 'fin_ins_alloc: phân bổ chỉ thêm'); END;
      CREATE TRIGGER IF NOT EXISTS fin_ia_no_del BEFORE DELETE ON fin_ins_alloc BEGIN SELECT RAISE(ABORT, 'fin_ins_alloc: phân bổ chỉ thêm'); END;
    `);
    syncIns(db, require('./lib').nowLocal());   // nạp lại dữ liệu cũ: mỗi dòng bên thứ ba là bảo hiểm tư nhân đều có hồ sơ công nợ
  },

  routes(r, ctx, H) {
    const { db, L, BOOK, REPORT } = H;
    const { posInt, nowLocal, today } = L;
    const P = '/api/finance', RF = { feature: 'reports' };
    H.bhytGateway = bhytGateway;
    const liveBhyt = () => { try { return ctx.liveIntegrations?.get(db, 'bhyt')?.enabled ? ctx.liveIntegrations : null; } catch { return null; } };
    // Dòng bên thứ ba mới (phiếu thu có bảo hiểm tư nhân) tự sinh hồ sơ công nợ ngay trong giao dịch lập phiếu; GET không ghi dữ liệu.
    const baseSave = H.saveThird;
    if (baseSave) H.saveThird = (receiptId, info) => { baseSave(receiptId, info); if (info?.type === 'private') syncIns(db, nowLocal()); };
    const sendCsv = (q, rows, cols, name) => q.file(L.toCsv(rows, cols.map(([key, label]) => ({ key, label }))), 'text/csv; charset=utf-8', name);
    const isDate = (q, v, label) => { if (!L.isDate(v)) q.fail(400, `${label} phải là ngày dạng YYYY-MM-DD`); return v; };
    const why = (q, v, min = 5) => { const s = String(v || '').trim(); if (s.length < min) q.fail(400, `Cần nêu lý do (≥ ${min} ký tự)`); return s.slice(0, 500); };

    // ================= TC-14: lô hồ sơ BHYT =================
    const batchOf = (q, id) => {
      const b = db.get('SELECT * FROM fin_claim_batches WHERE id = ?', Number(id));
      if (!b) q.fail(404, 'Không thấy lô hồ sơ BHYT');
      if (!L.opHas(db, q, b.branch_id)) q.fail(403, 'Lô hồ sơ thuộc chi nhánh/khu vực khác');
      return b;
    };
    const itemsOf = (batchId) => db.all('SELECT * FROM fin_claim_items WHERE batch_id = ? ORDER BY id', batchId);
    const records = (items) => items.map(i => JSON.parse(i.snapshot));
    const batchView = (b) => ({ ...b, errors: b.errors_json ? JSON.parse(b.errors_json) : [], validation: b.validation_json ? JSON.parse(b.validation_json) : null, errors_json: undefined, validation_json: undefined });
    const itemView = (i) => { const s = JSON.parse(i.snapshot); return { ...i, snapshot: undefined, patient_name: s.patient_name, card: s.card, total: s.total, bhyt: s.bhyt }; };
    // Kiểm tra cấu trúc: thẻ bắt buộc XML1/2/3 do xml.js sinh + đối chiếu tổng. Trả { errors:[{ma_lk,code,message,blocking}] }.
    function validateBatch(q, b, items) {
      const errors = [], add = (ma_lk, code, message, blocking = true) => errors.push({ ma_lk, code, message, blocking });
      if (!/^\d{5}$/.test(b.facility_code) || b.facility_code === '00000') add(null, 'facility', 'Chưa có mã cơ sở KCB hợp lệ (5 chữ số). Nhập mã cơ sở KCB cho lô hoặc trong cấu hình tài chính');
      if (!items.length) add(null, 'empty', 'Lô không có hồ sơ');
      const recs = records(items), pattern = L.cfg(q.legal, 'bhyt.card_no_pattern', L.DEFAULT_CARD_PATTERN);
      for (const x of recs) {
        const miss = (v, code, msg, blocking = true) => { if (v == null || String(v).trim() === '') add(x.ma_lk, code, msg, blocking); };
        miss(x.patient_name, 'ho_ten', 'Thiếu họ tên'); miss(x.dob, 'ngay_sinh', 'Thiếu ngày sinh');
        miss(x.card, 'the', 'Thiếu số thẻ BHYT');
        if (x.card && !new RegExp(pattern, 'i').test(String(x.card).replace(/[\s-]/g, ''))) add(x.ma_lk, 'the_dinh_dang', `Mã thẻ BHYT sai định dạng: ${x.card}`);
        miss(x.card_from, 'the_tu', 'Thiếu ngày hiệu lực thẻ (từ)', false); miss(x.card_to, 'the_den', 'Thiếu ngày hết hạn thẻ (đến)', false);
        if (!x.icd || !ICD_RE.test(String(x.icd))) add(x.ma_lk, 'icd', `Mã bệnh ICD-10 thiếu hoặc sai định dạng: ${x.icd ?? '(trống)'}`);
        if (!x.in) add(x.ma_lk, 'ngay_vao', 'Thiếu ngày vào'); else if (x.out && x.out < x.in) add(x.ma_lk, 'ngay_ra', 'Ngày ra trước ngày vào');
        if (!x.items?.length) add(x.ma_lk, 'chi_tiet', 'Hồ sơ không có dịch vụ/thuốc');
        for (const it of x.items || []) if (!it.bhyt_code) add(x.ma_lk, 'ma_bhyt', `Thiếu mã BHYT của "${it.name}"`);
        const sum = (k) => (x.items || []).reduce((a, i) => a + i[k], 0);
        if (sum('amount') !== x.total) add(x.ma_lk, 'tong_chi_tiet', `Tổng chi tiết ${sum('amount')} khác tổng hồ sơ ${x.total}`);
        if (sum('bhyt_pay') !== x.bhyt) add(x.ma_lk, 'tong_bhyt', `Tổng BHYT chi tiết ${sum('bhyt_pay')} khác BHYT hồ sơ ${x.bhyt}`);
      }
      // kiểm trên chính chuỗi XML sẽ tải về
      const f = X.bhytXml({ facility: { code: b.facility_code }, records: recs });
      const r1 = xmlRows(f.xml1, 'TONG_HOP'), r2 = xmlRows(f.xml2, 'CHI_TIET_THUOC'), r3 = xmlRows(f.xml3, 'CHI_TIET_DVKT');
      if (r1.length !== recs.length) add(null, 'xml1_so_ho_so', `XML1 có ${r1.length} hồ sơ, lô có ${recs.length}`);
      const REQ1 = ['MA_LK', 'MA_BN', 'HO_TEN', 'NGAY_SINH', 'MA_THE_BHYT', 'MA_BENH', 'NGAY_VAO', 'NGAY_RA', 'T_TONGCHI', 'T_BHTT', 'MA_CSKCB'];
      const known = new Set(r1.map(x => x.MA_LK)), detail = new Map();
      for (const row of r1) for (const t of REQ1) if (!String(row[t] ?? '').trim()) add(row.MA_LK, 'xml1_' + t.toLowerCase(), `XML1: thiếu thẻ ${t}`);
      const chk = (rows, name, codeTag) => { for (const row of rows) {
        for (const t of ['MA_LK', codeTag, 'SO_LUONG', 'DON_GIA', 'THANH_TIEN']) if (!String(row[t] ?? '').trim()) add(row.MA_LK, `${name}_${t.toLowerCase()}`, `${name}: thiếu thẻ ${t}`);
        if (!known.has(row.MA_LK)) add(row.MA_LK, `${name}_mo_coi`, `${name}: MA_LK không có trong XML1`);
        const d = detail.get(row.MA_LK) || { amount: 0, bhyt: 0 }; d.amount += num(row.THANH_TIEN) || 0; d.bhyt += num(row.T_BHTT) || 0; detail.set(row.MA_LK, d);
      } };
      chk(r2, 'XML2', 'MA_THUOC'); chk(r3, 'XML3', 'MA_DICH_VU');
      for (const row of r1) { const d = detail.get(row.MA_LK) || { amount: 0, bhyt: 0 };
        if (d.amount !== num(row.T_TONGCHI)) add(row.MA_LK, 'xml_tong', `Tổng XML2+XML3 (${d.amount}) khác T_TONGCHI của XML1 (${row.T_TONGCHI})`);
        if (d.bhyt !== num(row.T_BHTT)) add(row.MA_LK, 'xml_tong_bhyt', `Tổng T_BHTT chi tiết (${d.bhyt}) khác XML1 (${row.T_BHTT})`); }
      const seen = new Set(); return errors.filter(e => { const k = `${e.ma_lk}|${e.code}|${e.message}`; return seen.has(k) ? false : (seen.add(k), true); });
    }

    r.get(`${P}/claims/batches`, BOOK, (q) => {
      const sc = L.opScope(db, q, 'b.branch_id');
      return db.all(`SELECT b.id, b.code, b.period_from, b.period_to, b.status, b.facility_code, b.branch_id, b.record_count, b.total_claimed, b.total_approved, b.total_rejected, b.submitted_at, b.created_at
        FROM fin_claim_batches b WHERE ${sc.sql} AND (? IS NULL OR b.status = ?) ORDER BY b.id DESC LIMIT 200`, ...sc.params, q.query.status ?? null, q.query.status ?? null);
    });
    r.post(`${P}/claims/batches`, BOOK, (q) => {
      const b = q.body, from = isDate(q, b.from, 'Từ ngày'), to = isDate(q, b.to, 'Đến ngày');
      if (to < from) q.fail(400, 'Ngày kết thúc kỳ trước ngày bắt đầu');
      const branch = b.branch_id == null || b.branch_id === '' ? (q.user.branch_id || 1) : Number(b.branch_id);
      if (!Number.isInteger(branch) || branch < 1) q.fail(400, 'Chi nhánh không hợp lệ');
      if (!L.opHas(db, q, branch)) q.fail(403, 'Chi nhánh nằm ngoài phạm vi của bạn');
      const qq = Object.create(q); Object.defineProperty(qq, 'query', { value: { branch_id: String(branch) } });
      const { valid, errors } = H.bhytRecords(qq, from, to);
      const taken = new Map(db.all(`SELECT i.visit_id, b.code FROM fin_claim_items i JOIN fin_claim_batches b ON b.id = i.batch_id WHERE i.active = 1`).map(x => [x.visit_id, x.code]));
      const use = [], skipped = [], errs = [...errors];
      for (const rec of valid) {
        if (taken.has(rec.visit_id)) { skipped.push({ ma_lk: rec.ma_lk, visit_id: rec.visit_id, reason: 'Đã nằm trong lô ' + taken.get(rec.visit_id) }); continue; }
        const bad = [];
        if (!rec.icd || !ICD_RE.test(String(rec.icd))) bad.push(`Mã bệnh ICD-10 sai định dạng: ${rec.icd ?? '(trống)'}`);
        if (!rec.items.length) bad.push('Không có dịch vụ/thuốc được BHYT chi trả');
        if (bad.length) errs.push({ visit_id: rec.visit_id, ma_lk: rec.ma_lk, patient: rec.patient_name, reasons: bad }); else use.push(rec);
      }
      if (!use.length) q.fail(409, 'Không có hồ sơ hợp lệ mới để lập lô trong kỳ này', { errors: errs, skipped });
      const facility = String(b.facility_code || H.getSetting(db, 'facility_code', null) || '00000').trim();
      return db.tx(() => {
        const code = L.nextVoucher(db, 'LH', 'BHYT'), now = nowLocal();
        const total = use.reduce((a, x) => a + x.bhyt, 0);
        const id = db.run(`INSERT INTO fin_claim_batches(code, period_from, period_to, facility_code, branch_id, record_count, total_claimed, errors_json, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          code, from, to, facility, branch, use.length, total, JSON.stringify(errs), b.note ? String(b.note).slice(0, 300) : null, q.user.id, now).id;
        for (const rec of use) db.run('INSERT INTO fin_claim_items(batch_id, visit_id, ma_lk, patient_id, claimed, snapshot, created_at) VALUES (?,?,?,?,?,?,?)',
          id, rec.visit_id, rec.ma_lk, db.get('SELECT patient_id FROM visits WHERE id = ?', rec.visit_id)?.patient_id ?? null, rec.bhyt, JSON.stringify(rec), now);
        q.audit('create', 'claim_batch', id, { code, from, to, records: use.length, total_claimed: total, errors: errs.length, skipped: skipped.length });
        return { id, code, records: use.length, total_claimed: total, errors: errs, skipped, facility_code: facility };
      });
    });
    r.get(`${P}/claims/batches/:id`, BOOK, (q) => {
      const b = batchOf(q, q.params.id); q.audit('view', 'claim_batch', b.id);
      return { batch: batchView(b), items: itemsOf(b.id).map(itemView), adjustments: db.all('SELECT * FROM fin_claim_adjustments WHERE batch_id = ? ORDER BY id', b.id), gateway: { mode: liveBhyt() ? 'live' : H.bhytGateway.mode, note: GATEWAY_NOTE } };
    });
    r.put(`${P}/claims/batches/:id`, BOOK, (q) => {   // chỉ mã cơ sở KCB / ghi chú và chỉ khi lô còn nháp
      const b = batchOf(q, q.params.id); if (b.status !== 'draft') q.fail(409, 'Chỉ sửa được lô còn nháp');
      const fac = q.body.facility_code === undefined ? b.facility_code : String(q.body.facility_code).trim();
      if (!/^\d{5}$/.test(fac)) q.fail(400, 'Mã cơ sở KCB gồm 5 chữ số');
      db.run('UPDATE fin_claim_batches SET facility_code = ?, note = ? WHERE id = ?', fac, q.body.note === undefined ? b.note : String(q.body.note || '').slice(0, 300), b.id);
      q.audit('update', 'claim_batch', b.id, { facility_code: fac }); return { ok: true };
    });
    r.post(`${P}/claims/batches/:id/validate`, BOOK, (q) => {
      const b = batchOf(q, q.params.id); if (!['draft', 'validated'].includes(b.status)) q.fail(409, 'Lô đã gửi hoặc đã đóng');
      const errors = validateBatch(q, b, itemsOf(b.id)), blocking = errors.filter(e => e.blocking).length, ok = blocking === 0;
      db.run('UPDATE fin_claim_batches SET status = ?, validated_at = ?, validation_json = ? WHERE id = ?', ok ? 'validated' : 'draft', nowLocal(), JSON.stringify({ ok, errors, at: nowLocal() }), b.id);
      q.audit('validate', 'claim_batch', b.id, { ok, errors: errors.length }); return { ok, blocking, errors };
    });
    r.get(`${P}/claims/batches/:id/xml`, BOOK, (q) => {
      const b = batchOf(q, q.params.id), f = String(q.query.file || '').toLowerCase();
      if (!['xml1', 'xml2', 'xml3'].includes(f)) q.fail(400, 'file: xml1 | xml2 | xml3');
      const x = X.bhytXml({ facility: { code: b.facility_code }, records: records(itemsOf(b.id)) });
      q.audit('export', 'claim_batch_xml', b.id, { file: f, code: b.code });
      return q.file(x[f], 'application/xml; charset=utf-8', `${f.toUpperCase()}-${L.safeName(b.code)}.xml`);
    });
    r.post(`${P}/claims/batches/:id/submit`, BOOK, async (q) => {
      const b = batchOf(q, q.params.id);
      if (b.status !== 'validated') q.fail(409, 'Phải kiểm tra cấu trúc đạt (validate) trước khi gửi');
      const errors = validateBatch(q, b, itemsOf(b.id)).filter(e => e.blocking);
      if (errors.length) q.fail(409, 'Còn lỗi cấu trúc chặn gửi', { errors });
      let res;
      const live = liveBhyt();
      if (live) {
        const x = X.bhytXml({ facility: { code: b.facility_code }, records: records(itemsOf(b.id)) });
        const out = await live.execute(db, 'bhyt', 'submit', {
          batch: { code: b.code, period_from: b.period_from, period_to: b.period_to, facility_code: b.facility_code, record_count: b.record_count, total_claimed: b.total_claimed },
          xml1: x.xml1, xml2: x.xml2, xml3: x.xml3,
        }, { headers: { 'Idempotency-Key': `bhyt-batch-${b.id}-${b.code}` } });
        const d = out.data || {}, m = out.mapped || {};
        res = { ok: true, ref: m.ref ?? d.ref ?? d.receipt_id ?? `LIVE-${b.id}-${Date.now()}`, mode: 'live', mock: false, note: 'Đã gửi tới cổng BHYT đã cấu hình' };
      } else res = H.bhytGateway.submit(b);
      if (!res.ok) q.fail(502, 'Cổng giám định từ chối: ' + (res.error || 'không rõ'));
      db.run("UPDATE fin_claim_batches SET status = 'submitted', submitted_at = ?, submit_ref = ?, submit_mode = ? WHERE id = ?", nowLocal(), res.ref, res.mode || H.bhytGateway.mode, b.id);
      q.audit('submit', 'claim_batch', b.id, { code: b.code, ref: res.ref, mode: res.mode || H.bhytGateway.mode, total: b.total_claimed });
      return { ok: true, ref: res.ref, mock: !!res.mock, note: res.note };
    });
    r.post(`${P}/claims/batches/:id/cancel`, BOOK, (q) => {   // hủy lô chưa gửi để lập lại sau khi sửa dữ liệu
      const b = batchOf(q, q.params.id); if (!['draft', 'validated'].includes(b.status)) q.fail(409, 'Chỉ hủy được lô chưa gửi');
      const reason = why(q, q.body.reason);
      db.tx(() => { db.run('UPDATE fin_claim_items SET active = 0 WHERE batch_id = ?', b.id); db.run("UPDATE fin_claim_batches SET status = 'cancelled', cancel_reason = ? WHERE id = ?", reason, b.id); });
      q.audit('cancel', 'claim_batch', b.id, { reason }); return { ok: true };
    });
    // Kết quả giám định: từng hồ sơ { item_id | ma_lk, approved, reject_reason }.
    r.post(`${P}/claims/batches/:id/result`, BOOK, (q) => {
      const b = batchOf(q, q.params.id); if (b.status !== 'submitted') q.fail(409, 'Chỉ ghi kết quả cho lô đã gửi, và chỉ một lần');
      const items = itemsOf(b.id), list = Array.isArray(q.body.items) ? q.body.items : [], given = new Map();
      for (const x of list) {
        const it = items.find(i => (x.item_id != null && i.id === Number(x.item_id)) || (x.ma_lk != null && i.ma_lk === String(x.ma_lk)));
        if (!it) q.fail(400, `Hồ sơ ${x.ma_lk ?? x.item_id} không thuộc lô`);
        if (given.has(it.id)) q.fail(400, `Hồ sơ ${it.ma_lk} khai báo hai lần`);
        given.set(it.id, x);
      }
      if (!q.body.approve_rest && given.size !== items.length) q.fail(400, `Thiếu kết quả của ${items.length - given.size} hồ sơ (hoặc gửi approve_rest: true để duyệt toàn bộ phần còn lại)`);
      return db.tx(() => {
        let ap = 0, rj = 0, now = nowLocal();
        for (const it of items) {
          const x = given.get(it.id) || {}, approved = x.approved == null ? it.claimed : posInt(q.fail, x.approved, `Số tiền duyệt hồ sơ ${it.ma_lk}`, { allowZero: true });
          if (approved > it.claimed) q.fail(400, `Hồ sơ ${it.ma_lk}: số tiền duyệt (${approved}) vượt số đề nghị (${it.claimed})`);
          const rejected = it.claimed - approved, reason = rejected ? why(q, x.reject_reason, 3) : null;
          db.run('UPDATE fin_claim_items SET approved = ?, rejected = ?, status = ?, reject_reason = ? WHERE id = ?', approved, rejected, rejected === 0 ? 'approved' : approved === 0 ? 'rejected' : 'partial', reason, it.id);
          ap += approved; rj += rejected;
        }
        db.run("UPDATE fin_claim_batches SET status = ?, total_approved = ?, total_rejected = ?, reviewed_at = ?, closed_at = ? WHERE id = ?", rj === 0 ? 'closed' : 'reviewed', ap, rj, now, rj === 0 ? now : null, b.id);
        q.audit('result', 'claim_batch', b.id, { approved: ap, rejected: rj });
        return { total_claimed: b.total_claimed, total_approved: ap, total_rejected: rj, status: rj === 0 ? 'closed' : 'reviewed' };
      });
    });
    // Xử lý khoản xuất toán: adjust (điều chỉnh giảm thu, cần phê duyệt của người khác), patient (chuyển người bệnh), receivable (giữ phải thu BHXH để khiếu nại).
    r.post(`${P}/claims/items/:id/resolve`, BOOK, (q) => {
      const it = db.get('SELECT * FROM fin_claim_items WHERE id = ?', Number(q.params.id)); if (!it) q.fail(404, 'Không thấy hồ sơ trong lô');
      const b = batchOf(q, it.batch_id), res = q.body.resolution;
      if (!['adjust', 'patient', 'receivable'].includes(res)) q.fail(400, 'resolution: adjust | patient | receivable');
      if (b.status !== 'reviewed' || !(it.rejected > 0)) q.fail(409, 'Hồ sơ không có khoản xuất toán cần xử lý');
      if (it.resolution !== 'none') q.fail(409, 'Khoản xuất toán đã được xử lý');
      const reason = why(q, q.body.reason);
      return db.tx(() => {
        const now = nowLocal(); let recvId = null, apId = null;
        if (res === 'adjust') {
          apId = L.useApproval(db, q.fail, q.user, q.body.approval_id, 'adjust', it.rejected).id;   // người duyệt (quản lý) khác người nhập; dùng một lần
          db.run('INSERT INTO fin_claim_adjustments(batch_id, item_id, amount, reason, approval_id, created_by, created_at) VALUES (?,?,?,?,?,?,?)', b.id, it.id, it.rejected, reason, apId, q.user.id, now);
        } else {
          recvId = db.run('INSERT INTO fin_receivables(payer_type, payer_ref, ref_type, ref_id, patient_id, amount, note, branch_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
            res === 'patient' ? 'patient' : 'bhyt', res === 'patient' ? null : 'BHXH', 'claim_item', it.id, it.patient_id, it.rejected, `${b.code}/${it.ma_lk}: ${reason}`, b.branch_id, q.user.id, now).id;
        }
        db.run('UPDATE fin_claim_items SET resolution = ?, resolution_note = ?, receivable_id = ?, resolved_by = ?, resolved_at = ? WHERE id = ?', res, reason, recvId, q.user.id, now, it.id);
        if (!db.get("SELECT 1 FROM fin_claim_items WHERE batch_id = ? AND rejected > 0 AND resolution = 'none'", b.id))
          db.run("UPDATE fin_claim_batches SET status = 'closed', closed_at = ? WHERE id = ?", now, b.id);
        q.audit('resolve', 'claim_item', it.id, { batch: b.code, ma_lk: it.ma_lk, resolution: res, amount: it.rejected, approval: apId, receivable: recvId });
        return { ok: true, resolution: res, amount: it.rejected, receivable_id: recvId, adjustment_approval_id: apId };
      });
    });
    // Đối chiếu lô: đề nghị − duyệt − xuất toán, và cách xử lý xuất toán.
    const batchReport = (b) => {
      const items = itemsOf(b.id), by = { adjust: 0, patient: 0, receivable: 0, none: 0 };
      for (const i of items) by[i.resolution] += i.rejected;
      return { batch: batchView(b), claimed: b.total_claimed, approved: b.total_approved, rejected: b.total_rejected, difference: b.status === 'submitted' || b.status === 'validated' || b.status === 'draft' ? null : b.total_claimed - b.total_approved - b.total_rejected,
        resolved: by, unresolved: by.none, items: items.map(itemView) };
    };
    r.get(`${P}/claims/batches/:id/report`, BOOK, (q) => {
      const b = batchOf(q, q.params.id), rep = batchReport(b); q.audit('report', 'claim_batch', b.id);
      if (q.query.format === 'csv') return sendCsv(q, rep.items, [['ma_lk', 'Mã liên kết'], ['patient_name', 'Người bệnh'], ['claimed', 'Đề nghị'], ['approved', 'Được duyệt'], ['rejected', 'Xuất toán'], ['status', 'Trạng thái'], ['reject_reason', 'Lý do xuất toán'], ['resolution', 'Xử lý']], `doi-chieu-${L.safeName(b.code)}.csv`);
      return rep;
    });
    // Tổng hợp theo kỳ (báo cáo quản trị: phạm vi báo cáo, gồm khu vực liên kết phần reports).
    r.get(`${P}/claims/summary`, REPORT, (q) => {
      const from = q.query.from || today().slice(0, 8) + '01', to = q.query.to || today();
      isDate(q, from, 'from'); isDate(q, to, 'to');
      const sc = L.reportScope(db, q, 'b.branch_id'); q.audit('report', 'claim_summary', null, { from, to });
      const rows = db.all(`SELECT b.id, b.code, b.period_from, b.period_to, b.status, b.branch_id, b.record_count, b.total_claimed, b.total_approved, b.total_rejected,
        COALESCE((SELECT SUM(i.rejected) FROM fin_claim_items i WHERE i.batch_id = b.id AND i.resolution = 'none' AND i.rejected > 0),0) unresolved
        FROM fin_claim_batches b WHERE b.status <> 'cancelled' AND b.period_from <= ? AND b.period_to >= ? AND ${sc.sql} ORDER BY b.id`, to, from, ...sc.params);
      if (q.query.format === 'csv') return sendCsv(q, rows, [['code', 'Mã lô'], ['period_from', 'Từ ngày'], ['period_to', 'Đến ngày'], ['status', 'Trạng thái'], ['record_count', 'Số hồ sơ'], ['total_claimed', 'Đề nghị'], ['total_approved', 'Được duyệt'], ['total_rejected', 'Xuất toán'], ['unresolved', 'Chưa xử lý']], 'tong-hop-ho-so-bhyt.csv');
      const s = (k) => rows.reduce((a, x) => a + x[k], 0);
      return { from, to, rows, totals: { claimed: s('total_claimed'), approved: s('total_approved'), rejected: s('total_rejected'), unresolved: s('unresolved') } };
    }, RF);

    // ================= khoản phải thu dùng chung (TC-14 + TC-16) =================
    const recvOf = (q, id) => { const v = db.get('SELECT * FROM fin_receivables WHERE id = ?', Number(id)); if (!v) q.fail(404, 'Không thấy khoản phải thu'); if (!L.opHas(db, q, v.branch_id)) q.fail(403, 'Khoản phải thu thuộc chi nhánh/khu vực khác'); return v; };
    r.get(`${P}/receivables`, BOOK, (q) => {
      const sc = L.opScope(db, q, 'v.branch_id'); q.audit('view', 'receivables', null, q.query);
      return db.all(`SELECT v.*, v.amount - v.paid outstanding, p.full_name patient_name FROM fin_receivables v LEFT JOIN patients p ON p.id = v.patient_id
        WHERE ${sc.sql} AND (? IS NULL OR v.payer_type = ?) AND (? IS NULL OR v.status = ?) ORDER BY v.id DESC LIMIT 500`, ...sc.params, q.query.payer_type ?? null, q.query.payer_type ?? null, q.query.status ?? null, q.query.status ?? null);
    });
    r.post(`${P}/receivables/:id/settle`, BOOK, (q) => {   // thu một phần/toàn bộ khoản phải thu qua tiền gửi (hoặc tiền mặt với người bệnh)
      const v = recvOf(q, q.params.id); if (v.status !== 'open') q.fail(409, 'Khoản phải thu đã tất toán hoặc xóa nợ');
      const amount = posInt(q.fail, q.body.amount, 'Số tiền'), fund = q.body.fund === 'cash' ? 'cash' : 'bank';
      if (fund === 'cash' && v.payer_type !== 'patient') q.fail(400, 'Khoản phải thu từ BHXH/hãng bảo hiểm chỉ thu qua tiền gửi');
      if (amount > v.amount - v.paid) q.fail(409, `Số tiền vượt số còn phải thu (${v.amount - v.paid})`);
      const shift = fund === 'cash' ? H.needShift(q) : null;
      return db.tx(() => {
        const e = L.cbEntry(db, q.fail, { kind: 'thu', fund, counter: shift?.counter || 'Q1', category: v.payer_type === 'patient' ? 'thu_khac' : 'thu_bao_hiem', amount, ref_type: 'receivable', ref_id: v.id, shift_id: shift?.id ?? null,
          memo: String(q.body.memo || `Thu khoản phải thu #${v.id}`).slice(0, 200), user_id: q.user.id, branch_id: v.branch_id });
        const paid = v.paid + amount;
        db.run('UPDATE fin_receivables SET paid = ?, status = ? WHERE id = ?', paid, paid >= v.amount ? 'settled' : 'open', v.id);
        q.audit('settle', 'receivable', v.id, { amount, fund, cashbook: e.code }); return { ok: true, paid, outstanding: v.amount - paid, voucher: e.code };
      });
    });
    r.post(`${P}/receivables/:id/write-off`, BOOK, (q) => {
      const v = recvOf(q, q.params.id); if (v.status !== 'open') q.fail(409, 'Khoản phải thu đã tất toán hoặc xóa nợ');
      const reason = why(q, q.body.reason);
      return db.tx(() => {
        const ap = L.useApproval(db, q.fail, q.user, q.body.approval_id, 'waive', v.amount - v.paid);
        db.run("UPDATE fin_receivables SET status = 'written_off', note = COALESCE(note,'') || ? WHERE id = ?", ` | Xóa nợ: ${reason}`, v.id);
        q.audit('write_off', 'receivable', v.id, { amount: v.amount - v.paid, reason, approval: ap.id }); return { ok: true };
      });
    });

    // ================= TC-16: công nợ bảo hiểm tư nhân =================
    const sync = () => syncIns(db, nowLocal());
    const insOf = (q, id) => { const c = db.get('SELECT * FROM fin_ins_claims WHERE id = ?', Number(id)); if (!c) q.fail(404, 'Không thấy hồ sơ bảo hiểm'); if (!L.opHas(db, q, c.branch_id)) q.fail(403, 'Hồ sơ thuộc chi nhánh/khu vực khác'); return c; };
    const owed = (c) => c.status === 'approved' ? (c.approved_amount ?? c.amount) - c.paid_amount : c.status === 'pending' || c.status === 'submitted' ? c.amount - c.paid_amount : 0;
    r.post(`${P}/ins/claims/sync`, BOOK, (q) => { const n = sync(); q.audit('sync', 'ins_claim', null, { created: n }); return { created: n }; });
    r.get(`${P}/ins/claims`, BOOK, (q) => {
      const sc = L.opScope(db, q, 'c.branch_id'), today_ = today(); q.audit('view', 'ins_claims', null, q.query);
      return db.all(`SELECT c.*, r.code receipt_code, p.full_name patient_name FROM fin_ins_claims c JOIN fin_receipts r ON r.id = c.receipt_id AND r.status = 'active' LEFT JOIN patients p ON p.id = c.patient_id
        WHERE ${sc.sql} AND (? IS NULL OR c.insurer = ?) AND (? IS NULL OR c.status = ?) ORDER BY c.id DESC LIMIT 500`, ...sc.params, q.query.insurer ?? null, q.query.insurer ?? null, q.query.status ?? null, q.query.status ?? null)
        .map(c => ({ ...c, outstanding: owed(c), overdue: INS_OPEN.includes(c.status) && !!c.due_date && c.due_date < today_ && owed(c) > 0 }));
    });
    r.post(`${P}/ins/claims/:id/submit`, BOOK, (q) => {
      sync(); const c = insOf(q, q.params.id); if (c.status !== 'pending') q.fail(409, 'Chỉ gửi được hồ sơ đang chờ gửi');
      const at = q.body.submitted_at == null ? today() : isDate(q, q.body.submitted_at, 'Ngày gửi');
      if (at > today()) q.fail(400, 'Ngày gửi không được ở tương lai');
      const due = addDays(at, L.cfg(q.legal, 'finance.insurer_payment_days', 30));
      db.run("UPDATE fin_ins_claims SET status = 'submitted', submitted_at = ?, due_date = ? WHERE id = ?", at, due, c.id);
      q.audit('submit', 'ins_claim', c.id, { insurer: c.insurer, amount: c.amount, due_date: due }); return { ok: true, due_date: due };
    });
    r.post(`${P}/ins/claims/:id/approve`, BOOK, (q) => {
      const c = insOf(q, q.params.id); if (c.status !== 'submitted') q.fail(409, 'Chỉ duyệt hồ sơ đã gửi');
      const amt = q.body.approved_amount == null ? c.amount : posInt(q.fail, q.body.approved_amount, 'Số tiền duyệt');
      if (amt > c.amount) q.fail(400, `Số tiền duyệt vượt số đề nghị (${c.amount})`);
      const reason = amt < c.amount ? why(q, q.body.reason, 3) : null;
      db.run("UPDATE fin_ins_claims SET status = 'approved', approved_amount = ?, reject_reason = ? WHERE id = ?", amt, reason, c.id);
      q.audit('approve', 'ins_claim', c.id, { insurer: c.insurer, amount: c.amount, approved: amt }); return { ok: true, approved_amount: amt };
    });
    r.post(`${P}/ins/claims/:id/reject`, BOOK, (q) => {
      const c = insOf(q, q.params.id); if (c.status !== 'submitted') q.fail(409, 'Chỉ từ chối hồ sơ đã gửi');
      const reason = why(q, q.body.reason, 3);
      db.run("UPDATE fin_ins_claims SET status = 'rejected', reject_reason = ? WHERE id = ?", reason, c.id);
      q.audit('reject', 'ins_claim', c.id, { insurer: c.insurer, amount: c.amount, reason }); return { ok: true };
    });
    r.post(`${P}/ins/claims/:id/to-patient`, BOOK, (q) => {   // hồ sơ bị từ chối chuyển về người bệnh: tạo khoản phải thu của người bệnh
      const c = insOf(q, q.params.id); if (c.status !== 'rejected') q.fail(409, 'Chỉ chuyển về người bệnh hồ sơ đã bị từ chối');
      const reason = why(q, q.body.reason);
      return db.tx(() => {
        const rid = db.run('INSERT INTO fin_receivables(payer_type, payer_ref, ref_type, ref_id, patient_id, amount, note, branch_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
          'patient', c.insurer, 'ins_claim', c.id, c.patient_id, c.amount, `Hãng ${c.insurer} từ chối (${c.reject_reason}): ${reason}`, c.branch_id, q.user.id, nowLocal()).id;
        db.run("UPDATE fin_ins_claims SET status = 'to_patient' WHERE id = ?", c.id);
        q.audit('to_patient', 'ins_claim', c.id, { insurer: c.insurer, amount: c.amount, reason, receivable: rid }); return { ok: true, receivable_id: rid, amount: c.amount };
      });
    });
    // Thanh toán theo lô: tổng phân bổ PHẢI bằng tổng lô; mỗi hồ sơ không nhận quá số đã duyệt còn lại.
    r.post(`${P}/ins/payments`, BOOK, (q) => {
      const b = q.body, insurer = String(b.insurer || '').trim(); if (!insurer) q.fail(400, 'Cần tên hãng bảo hiểm');
      const total = posInt(q.fail, b.amount, 'Tổng lô thanh toán'), allocs = Array.isArray(b.allocations) ? b.allocations : [];
      if (!allocs.length || allocs.length > 500) q.fail(400, 'Cần 1..500 dòng phân bổ');
      const at = b.received_at == null ? today() : isDate(q, b.received_at, 'Ngày nhận'), ref = b.ref == null || b.ref === '' ? null : String(b.ref).trim().slice(0, 60);
      const rows = allocs.map(a => ({ claim_id: Number(a.claim_id), amount: posInt(q.fail, a.amount, 'Số tiền phân bổ') }));
      if (new Set(rows.map(x => x.claim_id)).size !== rows.length) q.fail(400, 'Một hồ sơ chỉ xuất hiện một lần trong lô');
      const sum = rows.reduce((a, x) => a + x.amount, 0);
      if (sum !== total) q.fail(400, `Tổng phân bổ (${sum}) phải bằng tổng lô thanh toán (${total})`);
      if (ref && db.get('SELECT 1 FROM fin_ins_payments WHERE insurer = ? AND ref = ?', insurer, ref)) q.fail(409, 'Mã tham chiếu thanh toán của hãng này đã ghi nhận');
      return db.tx(() => {
        const cl = rows.map(x => {
          const c = insOf(q, x.claim_id);
          if (c.insurer !== insurer) q.fail(400, `Hồ sơ #${c.id} thuộc hãng "${c.insurer}", không phải "${insurer}"`);
          if (c.status !== 'approved') q.fail(409, `Hồ sơ #${c.id} chưa được duyệt hoặc đã thanh toán đủ`);
          const left = (c.approved_amount ?? c.amount) - c.paid_amount;
          if (x.amount > left) q.fail(409, `Hồ sơ #${c.id}: phân bổ ${x.amount} vượt số đã duyệt còn lại (${left})`);
          return { c, x, left };
        });
        const e = L.cbEntry(db, q.fail, { kind: 'thu', fund: 'bank', counter: 'Q1', category: 'thu_bao_hiem', amount: total, ref_type: 'ins_payment', memo: `Hãng ${insurer} thanh toán lô${ref ? ' ' + ref : ''}`, user_id: q.user.id });
        const pid = db.run('INSERT INTO fin_ins_payments(insurer, amount, received_at, method, ref, cashbook_id, branch_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          insurer, total, at, ['transfer', 'cash'].includes(b.method) ? b.method : 'transfer', ref, e.id, e.branch_id, q.user.id, nowLocal()).id;
        for (const { c, x, left } of cl) {
          db.run('INSERT INTO fin_ins_alloc(payment_id, claim_id, amount) VALUES (?,?,?)', pid, c.id, x.amount);
          db.run('UPDATE fin_ins_claims SET paid_amount = paid_amount + ?, status = ? WHERE id = ?', x.amount, x.amount === left ? 'paid' : 'approved', c.id);
        }
        q.audit('payment', 'ins_payment', pid, { insurer, amount: total, claims: rows.length, ref, cashbook: e.code }); return { id: pid, voucher: e.code, amount: total, claims: rows.length };
      });
    });
    r.get(`${P}/ins/payments`, BOOK, (q) => {
      const sc = L.opScope(db, q, 'p.branch_id');
      const pays = db.all(`SELECT p.* FROM fin_ins_payments p WHERE ${sc.sql} AND (? IS NULL OR p.insurer = ?) ORDER BY p.id DESC LIMIT 200`, ...sc.params, q.query.insurer ?? null, q.query.insurer ?? null);
      return pays.map(p => ({ ...p, allocations: db.all('SELECT claim_id, amount FROM fin_ins_alloc WHERE payment_id = ? ORDER BY id', p.id) }));
    });
    // Tuổi nợ theo hãng: tính từ ngày gửi hồ sơ (chưa gửi thì từ ngày tạo); số nợ = số còn phải thu hiện tại.
    r.get(`${P}/ins/aging`, REPORT, (q) => {
      const asOf = q.query.as_of ? isDate(q, q.query.as_of, 'as_of') : today(), rs = L.reportScope(db, q, 'c.branch_id'), vs = L.reportScope(db, q, 'v.branch_id');
      q.audit('report', 'ins_aging', null, { as_of: asOf, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
      const claims = db.all(`SELECT c.* FROM fin_ins_claims c JOIN fin_receipts r ON r.id = c.receipt_id AND r.status = 'active' WHERE c.status IN ('pending','submitted','approved') AND ${rs.sql}`, ...rs.params);
      const by = new Map(), empty = () => ({ d0_30: 0, d31_60: 0, d61_90: 0, d90p: 0, total: 0, claims: 0 });
      for (const c of claims) {
        const basis = (c.submitted_at || c.created_at).slice(0, 10), out = owed(c); if (basis > asOf || out <= 0) continue;
        const row = by.get(c.insurer) || { insurer: c.insurer, ...empty() }; row[bucketOf(dayNum(asOf) - dayNum(basis))] += out; row.total += out; row.claims++; by.set(c.insurer, row);
      }
      const rows = [...by.values()].sort((a, b) => b.total - a.total), tot = { insurer: 'Tổng cộng', ...empty() };
      for (const x of rows) for (const k of ['d0_30', 'd31_60', 'd61_90', 'd90p', 'total', 'claims']) tot[k] += x[k];
      const bhxh = { insurer: 'BHXH (xuất toán BHYT)', ...empty() };
      for (const v of db.all(`SELECT v.* FROM fin_receivables v WHERE v.payer_type = 'bhyt' AND v.status = 'open' AND ${vs.sql}`, ...vs.params)) {
        const basis = v.created_at.slice(0, 10), out = v.amount - v.paid; if (basis > asOf || out <= 0) continue;
        bhxh[bucketOf(dayNum(asOf) - dayNum(basis))] += out; bhxh.total += out; bhxh.claims++;
      }
      const cols = [['insurer', 'Hãng bảo hiểm'], ...BUCKETS, ['total', 'Tổng nợ'], ['claims', 'Số hồ sơ']];
      if (q.query.format === 'csv') return sendCsv(q, [...rows, tot, ...(bhxh.claims ? [bhxh] : [])], cols, `tuoi-no-bao-hiem-${L.safeName(asOf)}.csv`);
      return { as_of: asOf, columns: cols.map(([key, label]) => ({ key, label })), rows, total: tot, bhxh,
        note: 'Tuổi nợ tính từ ngày gửi hồ sơ (chưa gửi thì từ ngày tạo hồ sơ) đến ngày as_of. Số nợ là số còn phải thu hiện tại: chưa duyệt = số đề nghị, đã duyệt = số duyệt − đã thanh toán; hồ sơ bị từ chối/đã chuyển người bệnh không tính.' };
    }, RF);
    // Trạng thái theo hãng: số hồ sơ và số tiền theo từng trạng thái.
    r.get(`${P}/ins/summary`, REPORT, (q) => {
      const rs = L.reportScope(db, q, 'c.branch_id'); q.audit('report', 'ins_summary', null, {});
      const st = ['pending', 'submitted', 'approved', 'rejected', 'paid', 'to_patient'], by = new Map();
      for (const c of db.all(`SELECT c.insurer, c.status, c.amount, c.approved_amount, c.paid_amount FROM fin_ins_claims c JOIN fin_receipts r ON r.id = c.receipt_id AND r.status = 'active' WHERE ${rs.sql}`, ...rs.params)) {
        const row = by.get(c.insurer) || { insurer: c.insurer, outstanding: 0, ...Object.fromEntries(st.flatMap(s => [[`n_${s}`, 0], [`amt_${s}`, 0]])) };
        row[`n_${c.status}`]++; row[`amt_${c.status}`] += c.amount; row.outstanding += owed(c); by.set(c.insurer, row);
      }
      return { statuses: st, rows: [...by.values()].sort((a, b) => b.outstanding - a.outstanding) };
    }, RF);
    // Nhắc hạn: hồ sơ đã gửi/đã duyệt quá hạn thanh toán (due_date), hoặc sắp đến hạn trong ?days= ngày.
    r.get(`${P}/ins/reminders`, BOOK, (q) => {
      const sc = L.opScope(db, q, 'c.branch_id'), ahead = Math.min(Math.max(Number(q.query.days) || 0, 0), 90), limit = addDays(today(), ahead);
      return db.all(`SELECT c.*, r.code receipt_code, p.full_name patient_name FROM fin_ins_claims c JOIN fin_receipts r ON r.id = c.receipt_id AND r.status = 'active' LEFT JOIN patients p ON p.id = c.patient_id
        WHERE ${sc.sql} AND c.status IN ('submitted','approved') AND c.due_date IS NOT NULL AND c.due_date <= ? ORDER BY c.due_date, c.id LIMIT 500`, ...sc.params, limit)
        .map(c => ({ ...c, outstanding: owed(c), overdue: c.due_date < today(), days_overdue: Math.max(0, dayNum(today()) - dayNum(c.due_date)) })).filter(c => c.outstanding > 0);
    });
  },
};

// Tạo hồ sơ công nợ cho mọi dòng bảo hiểm tư nhân chưa có (idempotent). Trả số hồ sơ mới.
function syncIns(db, now) {
  const before = db.get('SELECT COUNT(*) n FROM fin_ins_claims').n;
  db.run(`INSERT OR IGNORE INTO fin_ins_claims(third_id, receipt_id, policy_id, insurer, patient_id, amount, status, branch_id, created_at)
    SELECT t.id, t.receipt_id, t.ref_id, COALESCE(pol.insurer_name, '(không rõ hãng)'), r.patient_id, t.amount, 'pending', COALESCE(r.branch_id, 1), COALESCE(t.created_at, r.created_at, ?)
    FROM fin_third_party t JOIN fin_receipts r ON r.id = t.receipt_id LEFT JOIN fin_policies pol ON pol.id = t.ref_id
    WHERE t.payer_type = 'private' AND r.status = 'active' AND t.amount > 0`, now);
  return db.get('SELECT COUNT(*) n FROM fin_ins_claims').n - before;
}
module.exports.bhytGateway = bhytGateway;
