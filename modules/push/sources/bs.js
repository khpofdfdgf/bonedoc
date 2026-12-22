// Nguồn tin đẩy của app Bác sĩ (hợp đồng docs/WAVE4_BRIEF.md mục 6.1). CommonJS, KHÔNG giữ trạng thái; db = ctx.db của từng phòng khám.
// Tin trung tính: không tên/mã bệnh nhân, không tên xét nghiệm, không giá trị. Chỉ SELECT id và mã người nhận (không cột mã hóa).
// Dùng chung bởi mọi phòng khám trong một tiến trình, nên mọi hàm chỉ phụ thuộc tham số db/mark.

module.exports = [
  {
    // Cảnh báo kết quả NGUY KỊCH mới -> đúng bác sĩ đã chỉ định (clinical_alerts.doctor_id), khẩn.
    // clinical_alerts còn có tin 'imaging_ext' (đối tác CĐHA nộp kết quả) và 'imaging_critical' (CĐHA nội bộ nguy kịch): chỉ tin có tiền tố '[NGUY KỊCH]' là nguy kịch;
    // tin thường đi nguồn bs_imaging ("Có kết quả mới"). Chỉ so tiền tố trong SQL, không đọc nội dung tin.
    key: 'bs_critical',
    tables: ['clinical_alerts'],
    every: 30,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_alerts').m,
    scan: (db, mark) => db.all(`SELECT id, doctor_id, (kind = 'lab_critical' OR message LIKE '[NGUY KỊCH]%') AS crit
        FROM clinical_alerts WHERE id > ? ORDER BY id LIMIT 200`, mark)
      .map((r) => ({ id: r.id, users: r.crit ? [r.doctor_id] : [] })),
    kind: 'critical',
    quiet: 60,
    urgent: true,
    title: 'Kết quả nguy kịch',
    body: (n) => (n > 1 ? `Có ${n} kết quả cần xem ngay` : 'Có kết quả cần xem ngay'),
    ref: '#bs_results',
  },
  {
    // Kết quả đã trả/duyệt của chỉ định do bác sĩ ghi (clinical_order_results có 1 dòng mỗi lần trả kết quả).
    // Ca nguy kịch đã có tin bs_critical: trả về với users rỗng để mốc vẫn tiến lên mà không báo hai lần.
    // Người nhập kết quả chính là bác sĩ chỉ định (ghi kết quả trực tiếp) thì không tự báo cho mình.
    key: 'bs_results',
    tables: ['clinical_order_results', 'visit_services', 'clinical_lab_orders'],
    every: 60,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_order_results').m,
    scan: (db, mark) => db.all(`SELECT r.id, vs.ordered_by AS doctor_id, r.result_by, COALESCE(l.critical, 0) AS critical
        FROM clinical_order_results r JOIN visit_services vs ON vs.id = r.visit_service_id
        LEFT JOIN clinical_lab_orders l ON l.visit_service_id = vs.id
        WHERE r.id > ? ORDER BY r.id LIMIT 200`, mark)
      .map((r) => ({ id: r.id, users: r.critical || !r.doctor_id || r.doctor_id === r.result_by ? [] : [r.doctor_id] })),
    kind: 'results',
    quiet: 900,
    urgent: false,
    title: 'Có kết quả mới',
    body: (n) => (n > 1 ? `Có ${n} kết quả mới cần xem` : 'Có kết quả mới cần xem'),
    ref: '#bs_results',
  },
  {
    // Đối tác CĐHA nộp kết quả (clinical_alerts kind 'imaging_ext' không có tiền tố '[NGUY KỊCH]') -> bác sĩ chỉ định / bác sĩ lượt khám.
    // Cùng kind 'results' với bs_results nên bộ quét gộp chung một tin "Có kết quả mới".
    key: 'bs_imaging',
    tables: ['clinical_alerts'],
    every: 60,
    start: (db) => db.get('SELECT COALESCE(MAX(id), 0) AS m FROM clinical_alerts').m,
    scan: (db, mark) => db.all(`SELECT id, doctor_id, (kind = 'imaging_ext' AND message NOT LIKE '[NGUY KỊCH]%') AS normal
        FROM clinical_alerts WHERE id > ? ORDER BY id LIMIT 200`, mark)
      .map((r) => ({ id: r.id, users: r.normal ? [r.doctor_id] : [] })),
    kind: 'results',
    quiet: 900,
    urgent: false,
    title: 'Có kết quả mới',
    body: (n) => (n > 1 ? `Có ${n} kết quả mới cần xem` : 'Có kết quả mới cần xem'),
    ref: '#bs_results',
  },
];
