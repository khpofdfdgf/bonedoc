// Mã vạch hộp thuốc: tra mã, gán mã cho thuốc, xóa mã; chi tiết một thuốc (tồn theo lô + mã đã gán).
const U = require('../pharmacy/util');
const { today, r3, branchOf } = U;

const RD = ['pharmacist', 'manager'];
const CODE_RE = /^[A-Za-z0-9._:+=-]{3,64}$/;   // chữ, số và . _ : + = - (an toàn trong đường dẫn); máy khách đã đổi mã GS1 về GTIN-14

// GTIN-8/12/13/14 hợp lệ (chữ số kiểm tra mod 10) -> GTIN-14; ngược lại null.
function gtin14(code) {
  const s = String(code || '');
  if (!/^\d{8}$|^\d{12,14}$/.test(s)) return null;
  let sum = 0;
  for (let i = s.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(s[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(s[s.length - 1]) ? s.padStart(14, '0') : null;
}
// Mọi cách viết của cùng một GTIN (EAN-8, UPC-A 12, EAN-13, GTIN-14) để tra bảng cũ ph_drug_ext/ph_drug_units.
const variants = (code) => {
  const g = gtin14(code), set = new Set([String(code)]);
  if (g) for (const n of [8, 12, 13, 14]) if (g.slice(0, 14 - n).replace(/0/g, '') === '') set.add(g.slice(14 - n));
  return [...set];
};

function routes(r, ctx) {
  const { db } = ctx;
  const stateOf = (b, t) => (b.status === 'locked' ? 'locked' : b.expiry_date < t ? 'expired' : 'ok');
  const drugRow = (id) => db.get('SELECT id, code, name, active_ingredient, strength, dosage_form, unit, control_class, active FROM drugs WHERE id = ?', id);
  const batchesOf = (drugId, branch) => {
    const t = today();
    const list = db.all(`SELECT id, batch_no, expiry_date, qty_on_hand, status FROM ph_batches WHERE drug_id = ? AND branch_id = ? AND (qty_on_hand > 0 OR status = 'locked')
      ORDER BY expiry_date, id LIMIT 30`, drugId, branch).map(b => ({ ...b, qty_on_hand: r3(b.qty_on_hand), state: stateOf(b, t) }));
    return { batches: list, in_stock: r3(list.filter(b => b.state === 'ok').reduce((s, b) => s + b.qty_on_hand, 0)) };
  };

  // Tra mã: bảng ph_drug_barcodes (mã hoặc cùng GTIN), rồi mã vạch cũ của danh mục (ph_drug_ext.barcode, ph_drug_units.barcode).
  const find = (code) => {
    const g = gtin14(code), vs = variants(code), ph = vs.map(() => '?').join(',');
    let row = db.get(`SELECT id, drug_id FROM ph_drug_barcodes WHERE code = ? OR (? IS NOT NULL AND gtin = ?)`, code, g, g);
    if (row) return { drug_id: row.drug_id, barcode_id: row.id, source: 'assigned' };
    row = db.get(`SELECT drug_id FROM ph_drug_ext WHERE barcode IN (${ph}) LIMIT 1`, ...vs);
    if (row) return { drug_id: row.drug_id, barcode_id: null, source: 'catalog' };
    row = db.get(`SELECT drug_id FROM ph_drug_units WHERE barcode IN (${ph}) LIMIT 1`, ...vs);
    if (row) return { drug_id: row.drug_id, barcode_id: null, source: 'catalog' };
    return null;
  };
  const codeParam = (q) => {
    const code = String(q.params.code ?? '').trim();
    if (!CODE_RE.test(code)) q.fail(400, 'Mã vạch không hợp lệ (3-64 ký tự: chữ, số, . _ : + = -)', { field: 'code' });
    return code;
  };

  // Tra mã -> thuốc + lô tồn ở chi nhánh (ngay cả khi mã chưa gán: 404 để màn hình đề nghị gán).
  r.get('/api/m/ds/barcodes/:code', RD, (q) => {
    const code = codeParam(q), branch = branchOf(q);
    const f = find(code);
    q.audit('read', 'ph_drug_barcode', null);
    if (!f) q.fail(404, 'Mã này chưa gán cho thuốc nào', { field: 'code' });
    return { code, gtin: gtin14(code), source: f.source, barcode_id: f.barcode_id, drug: drugRow(f.drug_id), branch_id: branch, ...batchesOf(f.drug_id, branch) };
  });

  // Chi tiết một thuốc: tồn theo lô ở chi nhánh + các mã đã gán.
  r.get('/api/m/ds/drugs/:id', RD, (q) => {
    const id = Number(q.params.id), branch = branchOf(q), d = drugRow(id);
    if (!d) q.fail(404, 'Không thấy thuốc');
    const codes = db.all(`SELECT b.id, b.code, b.created_at, u.full_name AS by_name FROM ph_drug_barcodes b LEFT JOIN users u ON u.id = b.created_by WHERE b.drug_id = ? ORDER BY b.id`, id);
    const legacy = db.all('SELECT barcode AS code FROM ph_drug_ext WHERE drug_id = ? AND barcode IS NOT NULL AND barcode <> ?', id, '')
      .concat(db.all('SELECT barcode AS code FROM ph_drug_units WHERE drug_id = ? AND barcode IS NOT NULL AND barcode <> ?', id, ''));
    return { drug: d, branch_id: branch, ...batchesOf(id, branch), barcodes: codes, catalog_barcodes: legacy.map(x => x.code) };
  });

  // Gán mã cho thuốc. Mã (hoặc cùng GTIN) đã gán -> 409.
  r.post('/api/m/ds/barcodes', RD, (q) => {
    const code = String(q.body.code ?? '').trim(), drugId = Number(q.body.drug_id);
    if (!CODE_RE.test(code)) q.fail(400, 'Mã vạch không hợp lệ (3-64 ký tự: chữ, số, . _ : + = -)', { field: 'code' });
    if (!Number.isInteger(drugId) || drugId <= 0) q.fail(400, 'Chọn thuốc cần gán mã', { field: 'drug_id' });
    const d = drugRow(drugId);
    if (!d) q.fail(404, 'Không thấy thuốc', { field: 'drug_id' });
    if (!d.active) q.fail(409, 'Thuốc đã ngừng dùng, không gán mã mới', { field: 'drug_id' });
    const ex = find(code);
    if (ex) {
      const other = drugRow(ex.drug_id);
      q.fail(409, ex.drug_id === drugId ? 'Mã này đã gán cho thuốc này rồi' : `Mã này đã gán cho thuốc khác: ${other?.name ?? ''}`, { field: 'code' });
    }
    const id = db.run('INSERT INTO ph_drug_barcodes(code, gtin, drug_id, created_by) VALUES (?,?,?,?)', code, gtin14(code), drugId, q.user.id).id;
    q.audit('create', 'ph_drug_barcode', id, { drug_id: drugId, gtin: gtin14(code) });
    return { id, code, drug_id: drugId };
  });

  r.post('/api/m/ds/barcodes/:id/delete', ['manager'], (q) => {
    const id = Number(q.params.id), b = db.get('SELECT * FROM ph_drug_barcodes WHERE id = ?', id);
    if (!b) q.fail(404, 'Không thấy mã vạch');
    db.run('DELETE FROM ph_drug_barcodes WHERE id = ?', id);
    q.audit('delete', 'ph_drug_barcode', id, { drug_id: b.drug_id });
    return { ok: true };
  });
}

module.exports = { routes, gtin14 };
