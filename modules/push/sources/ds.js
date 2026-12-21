// Nguồn tin đẩy của app Dược sĩ (hợp đồng: docs/WAVE4_BRIEF.md mục 6.1). Không giữ trạng thái; chỉ SELECT id/chi nhánh (không tên, không cột mã hóa).
// Tin TRUNG TÍNH: không có tên bệnh nhân, thuốc, mã đơn.

const PHARMACISTS = ['pharmacist'];

module.exports = [
  {
    // Đơn thuốc mới (có dòng thuốc) vào hàng chờ phát.
    key: 'ds_new_rx',
    tables: ['prescriptions', 'prescription_items', 'visits'],
    every: 20,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM prescriptions').m,
    scan: (db, mark) => db.all(`SELECT p.id, COALESCE(v.branch_id, 1) AS branch_id FROM prescriptions p JOIN visits v ON v.id = p.visit_id
      WHERE p.id > ? AND p.status IN ('issued','partially_dispensed') AND EXISTS (SELECT 1 FROM prescription_items x WHERE x.prescription_id = p.id)
      ORDER BY p.id LIMIT 200`, mark)
      .map((r) => ({ id: r.id, roles: PHARMACISTS, branch_id: r.branch_id })),
    kind: 'ds_new_rx', quiet: 300, urgent: false,
    title: 'Có đơn chờ phát thuốc',
    body: (n) => (n > 1 ? `Có ${n} đơn chờ phát` : 'Có đơn chờ phát'),
    ref: '#ds_queue',
  },
  {
    // Yêu cầu giao thuốc tận nơi mới, chưa đóng gói. clinical_rx_delivery khóa theo mã đơn (có thể thêm sau khi kê đơn), nên mốc là thời điểm
    // yêu cầu: id = giây * 1000 + (mã đơn mod 1000), tăng theo thời gian.
    // shortcut: hai yêu cầu cùng giây có thể có id không theo thứ tự quét (hiếm; quên một tin gộp 300 giây), nâng cấp khi bảng có id tự tăng.
    key: 'ds_ship',
    tables: ['clinical_rx_delivery', 'prescriptions', 'visits', 'ph_rx_packs'],
    every: 30,
    start: (db) => db.get("SELECT COALESCE(MAX(CAST(strftime('%s', at) AS INTEGER) * 1000 + (prescription_id % 1000)), 0) AS m FROM clinical_rx_delivery").m,
    scan: (db, mark) => db.all(`SELECT CAST(strftime('%s', d.at) AS INTEGER) * 1000 + (d.prescription_id % 1000) AS id, COALESCE(v.branch_id, 1) AS branch_id
      FROM clinical_rx_delivery d JOIN prescriptions p ON p.id = d.prescription_id JOIN visits v ON v.id = p.visit_id
      WHERE CAST(strftime('%s', d.at) AS INTEGER) * 1000 + (d.prescription_id % 1000) > ? AND p.status IN ('issued','partially_dispensed')
        AND NOT EXISTS (SELECT 1 FROM ph_rx_packs k WHERE k.prescription_id = p.id AND k.status = 'packed')
      ORDER BY id LIMIT 200`, mark)
      .map((r) => ({ id: r.id, roles: PHARMACISTS, branch_id: r.branch_id })),
    kind: 'ds_ship', quiet: 300, urgent: false,
    title: 'Có đơn giao chờ đóng gói',
    body: (n) => (n > 1 ? `Có ${n} đơn giao chờ đóng gói` : 'Có đơn giao chờ đóng gói'),
    ref: '#ds_ship',
  },
];
