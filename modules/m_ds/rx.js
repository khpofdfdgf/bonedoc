// Đơn chờ phát kèm nhận diện 2 yếu tố (họ tên + năm sinh + mã bệnh nhân), nhật ký quét kiểm khi phát, nhận diện bệnh nhân cho đơn giao.
// Phát thuốc thật (FEFO, thuốc kiểm soát, người thứ hai) vẫn do POST /api/ph/dispense của module pharmacy làm: ở đây chỉ đọc.
const U = require('../pharmacy/util');
const { today, r3, branchOf, legalKey, daysBetween } = U;

const RD = ['pharmacist', 'manager'];
const PH = ['pharmacist'];

function routes(r, ctx) {
  const { db } = ctx;

  const sellable = (drugId, branch) => db.all(`SELECT id, batch_no, expiry_date, qty_on_hand FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND status = 'ok' AND expiry_date >= ? AND qty_on_hand > 0
    ORDER BY expiry_date, id`, drugId, branch, today());

  function view(q, p, branch) {
    const validDays = Number(legalKey(q.legal, 'prescription.valid_days'));
    const age = daysBetween(String(p.issued_at).slice(0, 10), today());
    const items = db.all(`SELECT pi.id, pi.drug_id, pi.quantity, pi.dispensed_qty, pi.quantity - pi.dispensed_qty AS remaining, pi.dose, pi.frequency, pi.route, pi.days, pi.instructions,
      d.name AS drug_name, d.strength, d.dosage_form, d.control_class, d.unit AS drug_unit FROM prescription_items pi JOIN drugs d ON d.id = pi.drug_id
      WHERE pi.prescription_id = ? ORDER BY pi.id`, p.id).map(i => {
      const bs = sellable(i.drug_id, branch);
      return { ...i, remaining: r3(i.remaining), in_stock: r3(bs.reduce((s, b) => s + b.qty_on_hand, 0)),
        batches: bs.slice(0, 5).map(b => ({ ...b, qty_on_hand: r3(b.qty_on_hand) })) };   // FEFO: lô đầu tiên là lô sẽ xuất
    });
    return { id: p.id, code: p.code, status: p.status, issued_at: p.issued_at, rx_type: p.rx_type, doctor_name: p.doctor_name, branch_id: branch,
      patient: { id: p.patient_id, code: p.patient_code, name: p.patient_name, dob: p.dob, gender: p.gender },
      age_days: age, valid_days: validDays, expired: age > validDays, items };
  }
  const SELECT = `SELECT p.*, pt.full_name AS patient_name, pt.code AS patient_code, pt.dob, pt.gender, u.full_name AS doctor_name, v.branch_id AS rx_branch
    FROM prescriptions p JOIN visits v ON v.id = p.visit_id JOIN patients pt ON pt.id = p.patient_id JOIN users u ON u.id = p.doctor_id`;

  r.get('/api/m/ds/queue', RD, (q) => {
    const branch = branchOf(q);
    q.audit('read', 'ph_dispense_queue', branch);
    return db.all(`${SELECT} WHERE p.status IN ('issued','partially_dispensed') AND v.branch_id = ?
      AND EXISTS (SELECT 1 FROM prescription_items x WHERE x.prescription_id = p.id AND x.quantity > x.dispensed_qty) ORDER BY p.issued_at, p.id LIMIT 200`, branch)
      .map(p => view(q, p, branch));
  });

  // Một đơn (mọi trạng thái): dược sĩ chỉ chi nhánh của mình; quản lý/kế toán thêm chi nhánh trong phạm vi kho thuốc (branchOf như phát thuốc).
  r.get('/api/m/ds/rx/:id', RD, (q) => {
    const p = db.get(`${SELECT} WHERE p.id = ?`, Number(q.params.id));
    if (!p) q.fail(404, 'Không thấy đơn thuốc');
    branchOf(q, Number(p.rx_branch || 1));
    q.audit('read', 'prescription', p.id);
    return view(q, p, Number(p.rx_branch || 1));
  });

  // Nhận diện người bệnh cho đơn giao (route /api/ph/rx-delivery/pending chỉ trả họ tên): chỉ bệnh nhân có đơn thuốc trong phạm vi kho thuốc của người gọi.
  r.get('/api/m/ds/ident', RD, (q) => {
    const ids = String(q.query.ids ?? '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 100);
    if (!ids.length) return {};
    // dược sĩ: chỉ bệnh nhân có đơn ở CHI NHÁNH của mình; quản lý/kế toán: theo phạm vi kho thuốc
    const wide = ['manager', 'accountant'].some((x) => q.user.roles.includes(x));
    const sc = wide ? q.scope.sql('v.branch_id', 'pharmacy') : { sql: 'v.branch_id = ?', params: [Number(q.user.branch_id || 1)] };
    const out = {};
    for (const id of ids) {
      const p = db.get(`SELECT pt.id, pt.code, pt.full_name AS name, pt.dob, pt.gender FROM patients pt WHERE pt.id = ?
        AND EXISTS (SELECT 1 FROM prescriptions p JOIN visits v ON v.id = p.visit_id WHERE p.patient_id = pt.id AND ${sc.sql})`, id, ...sc.params);
      if (p) out[id] = p;
    }
    return out;
  });

  // Nhật ký quét kiểm: máy khách gửi sau khi phát (hoặc khi đóng gói). Bằng chứng bổ sung, KHÔNG thay kiểm tra của máy chủ và không chặn phát thuốc.
  r.post('/api/m/ds/scan-checks', PH, (q) => {
    const b = q.body, id = Number(b.prescription_id);
    const p = Number.isInteger(id) ? db.get('SELECT p.id, p.visit_id, v.branch_id FROM prescriptions p JOIN visits v ON v.id = p.visit_id WHERE p.id = ?', id) : null;
    if (!p) q.fail(404, 'Không thấy đơn thuốc', { field: 'prescription_id' });
    branchOf(q, Number(p.branch_id || 1));
    const lines = db.get('SELECT COUNT(*) AS n FROM prescription_items WHERE prescription_id = ?', id).n;
    const total = Number(b.lines_total), ok = Number(b.lines_ok), mis = Number(b.mismatches ?? 0);
    if (!Number.isInteger(total) || total < 0 || total > lines) q.fail(400, 'Số dòng kiểm không hợp lệ', { field: 'lines_total' });
    if (!Number.isInteger(ok) || ok < 0 || ok > total) q.fail(400, 'Số dòng quét đúng không hợp lệ', { field: 'lines_ok' });
    if (!Number.isInteger(mis) || mis < 0 || mis > 1000) q.fail(400, 'Số lần quét sai không hợp lệ', { field: 'mismatches' });
    // Chỉ ghi cho đơn ĐÃ phát; số dòng và lô đối chiếu với ph_dispense_items của máy chủ (không tin con số máy khách khai).
    const disp = db.all('SELECT di.rx_item_id, di.batch_no FROM ph_dispense_items di JOIN ph_dispenses d ON d.id = di.dispense_id WHERE d.prescription_id = ?', id);
    if (!disp.length) q.fail(409, 'Đơn chưa phát thuốc: nhật ký quét kiểm chỉ ghi sau khi phát');
    if (db.get('SELECT COUNT(*) AS n FROM ph_scan_checks WHERE prescription_id = ?', id).n >= 20) q.fail(429, 'Đơn này đã có quá nhiều nhật ký quét kiểm');
    const batchesOf = new Map();
    for (const x of disp) { if (!batchesOf.has(x.rx_item_id)) batchesOf.set(x.rx_item_id, new Set()); batchesOf.get(x.rx_item_id).add(x.batch_no); }
    // detail: chỉ dòng ĐÃ PHÁT + kết quả + số lô (không tên người bệnh, không tên thuốc); 'đúng' chỉ khi lô quét khớp lô đã xuất (nếu có số lô)
    const detail = (Array.isArray(b.detail) ? b.detail : []).slice(0, 50).filter(d => batchesOf.has(Number(d?.item_id))).map(d => {
      const bn = d.batch_no ? String(d.batch_no).slice(0, 40) : null;
      return { item_id: Number(d.item_id), ok: !!d.ok && (bn == null || batchesOf.get(Number(d.item_id)).has(bn)), batch_no: bn };
    });
    const linesTotal = batchesOf.size, linesOk = new Set(detail.filter(d => d.ok).map(d => d.item_id)).size;
    const cid = db.run('INSERT INTO ph_scan_checks(prescription_id, branch_id, lines_total, lines_ok, mismatches, detail, user_id, at) VALUES (?,?,?,?,?,?,?,?)',
      id, Number(p.branch_id || 1), linesTotal, linesOk, mis, JSON.stringify(detail), q.user.id, U.nowIso()).id;
    q.audit('scan_check', 'prescription', id, { lines_total: linesTotal, lines_ok: linesOk, mismatches: mis, client_total: total, client_ok: ok });
    return { id: cid };
  });

  r.get('/api/m/ds/scan-checks', RD, (q) => {
    const id = Number(q.query.prescription_id);
    if (!Number.isInteger(id)) q.fail(400, 'Thiếu mã đơn thuốc', { field: 'prescription_id' });
    const p = db.get('SELECT v.branch_id FROM prescriptions p JOIN visits v ON v.id = p.visit_id WHERE p.id = ?', id);
    if (!p) q.fail(404, 'Không thấy đơn thuốc');
    branchOf(q, Number(p.branch_id || 1));
    return db.all(`SELECT c.id, c.lines_total, c.lines_ok, c.mismatches, c.at, u.full_name AS by_name FROM ph_scan_checks c LEFT JOIN users u ON u.id = c.user_id
      WHERE c.prescription_id = ? ORDER BY c.id DESC LIMIT 20`, id);
  });
}

module.exports = { routes };
