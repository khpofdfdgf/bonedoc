// Báo cáo doanh thu, công nợ, lãi lỗ đơn giản, cảnh báo bất thường và xuất BHYT mô phỏng.
module.exports = function (r0, ctx, H) {
  const { db, L, BOOK, NON_EXPENSE } = H;
  const REPORT = H.REPORT, RF = { feature: 'reports' };   // báo cáo quản trị thuộc tính năng gói "reports"; chủ phòng khám cũng xem được
  const r = { get: (p, roles, fn, o) => r0.get(p, roles, fn, { ...(o || {}), ...(o?.feature === null ? {} : RF) }), post: r0.post, put: r0.put, del: r0.del, ANY: r0.ANY, PUBLIC: r0.PUBLIC };
  const X = require('./xml');
  const P = '/api/finance';
  const period = (q) => {   // TH-3: from/to phải là ngày hợp lệ trước khi dùng (cả cho tên tệp tải về)
    const from = q.query.from || L.today().slice(0, 8) + '01', to = q.query.to || L.today();
    if (!L.isDate(from) || !L.isDate(to)) q.fail(400, 'from/to phải là ngày dạng YYYY-MM-DD');
    return { from, to };
  };
  const sendCsv = (q, rows, cols, name) => q.file(L.toCsv(rows, cols), 'text/csv; charset=utf-8', name);

  // Bộ lọc khu vực/chi nhánh cho giao diện báo cáo (chỉ những gì nằm trong phạm vi 'reports' của người dùng).
  r.get(`${P}/reports/scope`, REPORT, (q) => ({ ...L.reportChoices(db, q), owner: !!q.user.isOwner }));

  r.get(`${P}/reports/revenue`, REPORT, (q) => {
    const { from, to } = period(q), group = q.query.group || 'day';
    q.audit('report', 'revenue', null, { from, to, group, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
    const rs = L.reportScope(db, q, 'r.branch_id'), ps = L.reportScope(db, q, 'branch_id');
    const refunds = db.all(`SELECT substr(created_at,1,10) d, -SUM(amount) n FROM fin_payments WHERE kind = 'refund' AND substr(created_at,1,10) BETWEEN ? AND ? AND ${ps.sql} GROUP BY d`, from, to, ...ps.params);
    let rows, cols;
    if (group === 'day') {
      rows = db.all(`SELECT substr(r.created_at,1,10) day, COUNT(*) receipts, SUM(r.subtotal) gross, SUM(r.bhyt_pay) bhyt, SUM(r.third_pay) third, SUM(r.discount) discount, SUM(r.patient_due) patient
        FROM fin_receipts r WHERE r.status = 'active' AND substr(r.created_at,1,10) BETWEEN ? AND ? AND ${rs.sql} GROUP BY day ORDER BY day`, from, to, ...rs.params);
      const rf = Object.fromEntries(refunds.map(x => [x.d, x.n]));
      for (const x of rows) { x.refunded = rf[x.day] || 0; x.net = x.patient + x.bhyt + x.third - x.refunded; }
      cols = [['day', 'Ngày'], ['receipts', 'Số phiếu'], ['gross', 'Tổng tiền dịch vụ/thuốc'], ['bhyt', 'BHYT chi trả'], ['third', 'Công ty/BH tư nhân trả'], ['discount', 'Giảm giá'], ['patient', 'Người bệnh phải trả'], ['refunded', 'Đã hoàn'], ['net', 'Doanh thu thuần']];
    } else if (group === 'service') {
      rows = db.all(`SELECT i.kind, COALESCE(i.code,'') code, i.name, SUM(i.qty) qty, SUM(i.amount) amount, SUM(i.bhyt_pay) bhyt, SUM(i.patient_amount) patient
        FROM fin_receipt_items i JOIN fin_receipts r ON r.id = i.receipt_id WHERE r.status = 'active' AND i.active = 1 AND substr(r.created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}
        GROUP BY i.kind, i.code, i.name ORDER BY amount DESC`, from, to, ...rs.params);
      cols = [['kind', 'Loại'], ['code', 'Mã'], ['name', 'Tên'], ['qty', 'Số lượng'], ['amount', 'Thành tiền'], ['bhyt', 'BHYT chi trả'], ['patient', 'Người bệnh']];
    } else if (group === 'doctor') {
      rows = db.all(`SELECT COALESCE(u.full_name, '(chưa gán bác sĩ)') doctor, COUNT(DISTINCT r.visit_id) visits, SUM(i.amount) amount, SUM(i.bhyt_pay) bhyt, SUM(i.patient_amount) patient
        FROM fin_receipt_items i JOIN fin_receipts r ON r.id = i.receipt_id JOIN visits v ON v.id = r.visit_id LEFT JOIN users u ON u.id = v.doctor_id
        WHERE r.status = 'active' AND i.active = 1 AND substr(r.created_at,1,10) BETWEEN ? AND ? AND ${rs.sql} GROUP BY doctor ORDER BY amount DESC`, from, to, ...rs.params);
      cols = [['doctor', 'Bác sĩ'], ['visits', 'Số lượt'], ['amount', 'Doanh thu'], ['bhyt', 'BHYT chi trả'], ['patient', 'Người bệnh']];
    } else if (group === 'method') {
      rows = db.all(`SELECT method, kind, COUNT(*) n, SUM(amount) total FROM fin_payments WHERE substr(created_at,1,10) BETWEEN ? AND ? AND ${L.PAY_OK} AND ${ps.sql} GROUP BY method, kind ORDER BY method`, from, to, ...ps.params);
      cols = [['method', 'Phương thức'], ['kind', 'Loại'], ['n', 'Số giao dịch'], ['total', 'Tổng']];
    } else q.fail(400, 'group: day | service | doctor | method');
    if (q.query.format === 'csv') return sendCsv(q, rows, cols.map(([key, label]) => ({ key, label })), `doanh-thu-${L.safeName(group)}-${L.safeName(from)}-${L.safeName(to)}.csv`);
    return { from, to, group, columns: cols.map(([key, label]) => ({ key, label })), rows,
      note: 'Doanh thu ghi nhận theo phiếu thu (không tính phiếu đã hủy). Giảm giá chỉ phân bổ ở nhóm theo ngày.' };
  });

  r.get(`${P}/reports/profit`, REPORT, (q) => {
    const { from, to } = period(q); q.audit('report', 'profit', null, { from, to, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
    const rs = L.reportScope(db, q, 'branch_id');
    const rev = db.get(`SELECT COALESCE(SUM(patient_due + bhyt_pay + third_pay),0) n FROM fin_receipts WHERE status = 'active' AND substr(created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params).n;
    const refunds = -db.get(`SELECT COALESCE(SUM(amount),0) n FROM fin_payments WHERE kind = 'refund' AND substr(created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params).n;
    const exp = db.all(`SELECT category, SUM(amount) total FROM fin_cashbook WHERE kind = 'chi' AND substr(occurred_at,1,10) BETWEEN ? AND ? AND ${rs.sql} AND category NOT IN (${NON_EXPENSE.map(() => '?').join(',')}) GROUP BY category ORDER BY total DESC`, from, to, ...rs.params, ...NON_EXPENSE);
    const other = db.get(`SELECT COALESCE(SUM(amount),0) n FROM fin_cashbook WHERE kind = 'thu' AND category IN ('thu_khac','kiem_ke_thua','ban_goi') AND substr(occurred_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params).n
      - db.get(`SELECT COALESCE(SUM(amount),0) n FROM fin_cashbook WHERE kind = 'chi' AND category = 'hoan_goi' AND substr(occurred_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params).n;
    const expense = exp.reduce((a, x) => a + x.total, 0), net = rev - refunds;
    const out = { from, to, revenue: rev, refunds, net_revenue: net, other_income: other, expenses: exp, total_expense: expense, profit: net + other - expense,
      note: 'Lãi/lỗ đơn giản theo dòng tiền chi và doanh thu phiếu thu; chưa có giá vốn thuốc/vật tư, khấu hao, thuế. Chỉ để tham khảo, kế toán cần xác nhận.' };
    if (q.query.format === 'csv') return sendCsv(q, [{ k: 'Doanh thu thuần', v: net }, { k: 'Thu khác', v: other }, ...exp.map(e => ({ k: 'Chi: ' + e.category, v: -e.total })), { k: 'Lãi/lỗ', v: out.profit }], [{ key: 'k', label: 'Khoản mục' }, { key: 'v', label: 'Số tiền' }], `lai-lo-${L.safeName(from)}-${L.safeName(to)}.csv`);
    return out;
  });

  r.get(`${P}/reports/alerts`, REPORT, (q) => {   // TC-27: cảnh báo bất thường theo ngưỡng
    const { from, to } = period(q), lim = L.limits(q.legal); q.audit('report', 'finance_alerts', null, { from, to, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });
    const alerts = [], rs = L.reportScope(db, q, 'branch_id'), rsr = L.reportScope(db, q, 'r.branch_id');
    for (const x of db.all(`SELECT code, discount, patient_gross, cashier_id FROM fin_receipts WHERE status = 'active' AND discount > 0 AND substr(created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params))
      if (x.discount * 100 / x.patient_gross > lim.discountAlertPct) alerts.push({ type: 'discount', ref: x.code, message: `Giảm giá ${Math.round(x.discount * 100 / x.patient_gross)}% vượt ngưỡng ${lim.discountAlertPct}%` });
    for (const x of db.all(`SELECT id, counter, diff FROM fin_shifts WHERE status = 'closed' AND substr(closed_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params))
      if (Math.abs(x.diff) > lim.shiftDiffAlert) alerts.push({ type: 'shift_diff', ref: `ca #${x.id}`, message: `Chênh lệch ca ${x.diff} ₫ vượt ngưỡng ${lim.shiftDiffAlert}` });
    for (const x of db.all(`SELECT f.requested_by, COUNT(*) n FROM fin_refunds f JOIN fin_receipts r ON r.id = f.receipt_id WHERE substr(f.created_at,1,10) BETWEEN ? AND ? AND ${rsr.sql} GROUP BY f.requested_by`, from, to, ...rsr.params))
      if (x.n > lim.refundAlertCount) alerts.push({ type: 'refund_count', ref: `user#${x.requested_by}`, message: `${x.n} yêu cầu hoàn tiền trong kỳ (ngưỡng ${lim.refundAlertCount})` });
    for (const x of db.all(`SELECT id, counter FROM fin_shifts WHERE status = 'open' AND substr(opened_at,1,10) < ? AND ${rs.sql}`, L.today(), ...rs.params)) alerts.push({ type: 'shift_open', ref: `ca #${x.id}`, message: 'Ca mở quá ngày chưa chốt' });
    const sp = L.reportScope(db, q, 'z.branch_id');
    const pr = db.get(`SELECT COUNT(*) n FROM (SELECT COALESCE(p.branch_id, a.branch_id, 1) branch_id FROM fin_recon x LEFT JOIN fin_payments p ON x.kind = 'payment' AND p.id = x.ref_id
      LEFT JOIN fin_advances a ON x.kind = 'advance' AND a.id = x.ref_id WHERE x.status = 'pending') z WHERE ${sp.sql}`, ...sp.params).n;
    if (pr) alerts.push({ type: 'recon_pending', ref: `${pr} khoản`, message: 'Có khoản CK/QR nhập tay chờ đối soát' });
    // Giao dịch ngân hàng chưa khớp phiếu chưa có chi nhánh: chỉ báo cho người có phạm vi toàn phòng khám (chủ), tránh lộ sang khu vực khác.
    const unm = q.user.isOwner ? db.get("SELECT COUNT(*) n FROM fin_bank_tx WHERE status = 'unmatched'").n : 0;
    if (unm) alerts.push({ type: 'bank_unmatched', ref: null, message: `${unm} giao dịch ngân hàng chưa khớp phiếu` });
    const pending = db.get(`SELECT COUNT(*) n FROM fin_invoices WHERE provider_status = 'pending_retry' AND ${rs.sql}`, ...rs.params).n;
    if (pending) alerts.push({ type: 'invoice_queue', ref: null, message: `${pending} hóa đơn đang chờ gửi lại nhà cung cấp` });
    return { from, to, thresholds: lim, alerts };
  });

  // ---------- Báo cáo thống kê y tế (Quyết định 23/2026/QĐ-BYT)
  r.get(`${P}/reports/medical-statistics`, REPORT, (q) => {
    const { from, to } = period(q);
    q.audit('report', 'medical_statistics', null, { from, to, region_id: q.query.region_id ?? null, branch_id: q.query.branch_id ?? null });

    const rs = L.reportScope(db, q, 'v.branch_id');
    const params = [...rs.params, from, to];

    // Thống kê lượt khám theo chuyên khoa
    const bySpecialty = db.all(`
      SELECT e.specialty, COUNT(*) as count
      FROM clinical_encounters e
      JOIN visits v ON v.id = e.visit_id
      WHERE ${rs.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
      GROUP BY e.specialty
      ORDER BY count DESC
    `, ...params);

    // Thống kê bệnh phổ biến (ICD-10)
    const commonDiseases = db.all(`
      SELECT e.dx_primary_icd, COUNT(*) as count
      FROM clinical_encounters e
      JOIN visits v ON v.id = e.visit_id
      WHERE ${rs.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
        AND e.dx_primary_icd IS NOT NULL
      GROUP BY e.dx_primary_icd
      ORDER BY count DESC
      LIMIT 20
    `, ...params);

    // Thống kê thuốc kê đơn
    const topDrugs = db.all(`
      SELECT d.name, SUM(pr.quantity) as total_qty, COUNT(DISTINCT pr.prescription_id) as rx_count
      FROM prescription_items pr
      JOIN drugs d ON d.id = pr.drug_id
      JOIN prescriptions p ON p.id = pr.prescription_id
      JOIN clinical_encounters e ON e.id = p.encounter_id
      JOIN visits v ON v.id = e.visit_id
      WHERE ${rs.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
      GROUP BY d.id
      ORDER BY total_qty DESC
      LIMIT 15
    `, ...params);

    // Thống kê xét nghiệm, chẩn đoán hình ảnh
    const diagnostics = db.all(`
      SELECT s.category, COUNT(*) as count, SUM(s.price * vs.quantity) as revenue
      FROM visit_services vs
      JOIN services s ON s.id = vs.service_id
      JOIN visits v ON v.id = vs.visit_id
      WHERE ${rs.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
        AND s.category IN ('lab', 'imaging')
      GROUP BY s.category
    `, ...params);

    // Thống kê dược theo nhóm thuốc
    const drugCategories = db.all(`
      SELECT d.category, COUNT(DISTINCT pr.prescription_id) as rx_count, SUM(pr.quantity) as total_qty
      FROM prescription_items pr
      JOIN drugs d ON d.id = pr.drug_id
      JOIN prescriptions p ON p.id = pr.prescription_id
      JOIN clinical_encounters e ON e.id = p.encounter_id
      JOIN visits v ON v.id = e.visit_id
      WHERE ${rs.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
      GROUP BY d.category
      ORDER BY rx_count DESC
    `, ...params);

    // Thống kê tuổi bệnh nhân
    const ageGroups = db.all(`
      SELECT
        CASE
          WHEN (strftime('%Y', 'now') - strftime('%Y', p.dob)) < 18 THEN 'Dưới 18'
          WHEN (strftime('%Y', 'now') - strftime('%Y', p.dob)) BETWEEN 18 AND 60 THEN '18-60'
          ELSE 'Trên 60'
        END as age_group,
        COUNT(DISTINCT v.id) as visits
      FROM visits v
      JOIN patients p ON p.id = v.patient_id
      WHERE ${rs.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
        AND p.dob IS NOT NULL
      GROUP BY age_group
    `, ...params);

    const summary = {
      total_encounters: bySpecialty.reduce((sum, s) => sum + s.count, 0),
      specialties: bySpecialty,
      common_diseases: commonDiseases,
      top_drugs: topDrugs,
      diagnostics: diagnostics,
      drug_categories: drugCategories,
      age_groups: ageGroups
    };

    if (q.query.format === 'csv') {
      const rows = [
        ...bySpecialty.map(s => ({ type: 'Chuyên khoa', name: s.specialty || 'Không xác định', value: s.count })),
        ...commonDiseases.map(d => ({ type: 'Bệnh thường gặp', name: d.dx_primary_icd, value: d.count })),
        ...topDrugs.map(d => ({ type: 'Thuốc kê đơn', name: d.name, value: d.total_qty, rx_count: d.rx_count }))
      ];
      const cols = [
        { key: 'type', label: 'Loại thống kê' },
        { key: 'name', label: 'Tên' },
        { key: 'value', label: 'Số lượng' },
        { key: 'rx_count', label: 'Số đơn' }
      ];
      return sendCsv(q, rows, cols, `thong-ke-y-te-${L.safeName(from)}-${L.safeName(to)}.csv`);
    }

    return {
      period: { from, to },
      summary,
      note: 'Báo cáo thống kê y tế theo Quyết định 23/2026/QĐ-BYT và Thông tư 38/2024/TT-BYT'
    };
  });

  // ---------- Xuất báo cáo y tế quốc gia (XML format theo mẫu Bộ Y tế)
  r.get(`${P}/reports/national-medical-export`, [...BOOK, 'owner'], (q) => {
    const { from, to } = period(q);
    const rs = L.reportScope(db, q, 'v.branch_id');
    const params = [...rs.params, from, to];

    // Lấy dữ liệu lượt khám
    const encounters = db.all(`
      SELECT
        v.id as visit_id,
        v.code as visit_code,
        p.code as patient_code,
        p.full_name as patient_name,
        p.dob,
        p.gender,
        p.insurance_no,
        e.specialty,
        e.dx_primary_icd,
        v.registered_at,
        v.finished_at
      FROM visits v
      JOIN patients p ON p.id = v.patient_id
      LEFT JOIN clinical_encounters e ON e.visit_id = v.id
      WHERE ${rs.sql} AND DATE(v.registered_at) BETWEEN ? AND ?
      ORDER BY v.registered_at
    `, ...params);

    // Lấy danh sách dịch vụ
    const servicesByVisit = {};
    for (const enc of encounters) {
      const services = db.all(`
        SELECT s.name, s.category, vs.quantity, s.price
        FROM visit_services vs
        JOIN services s ON s.id = vs.service_id
        WHERE vs.visit_id = ? AND vs.voided = 0
      `, enc.visit_id);
      servicesByVisit[enc.visit_id] = services;
    }

    // Tạo XML theo mẫu Bộ Y tế
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<MedicalStatisticsReport xmlns="http://moh.gov.vn/medical-stats">
  <Header>
    <FacilityCode>${H.getSetting(db, 'facility_code', '00000')}</FacilityCode>
    <ReportPeriod>
      <FromDate>${from}</FromDate>
      <ToDate>${to}</ToDate>
    </ReportPeriod>
    <GeneratedAt>${new Date().toISOString()}</GeneratedAt>
  </Header>
  <Summary>
    <TotalVisits>${encounters.length}</TotalVisits>
    <TotalPatients>${new Set(encounters.map(e => e.patient_code)).size}</TotalPatients>
  </Summary>
  <Visits>
    ${encounters.map(enc => {
      const services = servicesByVisit[enc.visit_id] || [];
      return `
    <Visit>
      <VisitCode>${enc.visit_code}</VisitCode>
      <PatientCode>${enc.patient_code}</PatientCode>
      <PatientName>${enc.patient_name || ''}</PatientName>
      <DateOfBirth>${enc.dob || ''}</DateOfBirth>
      <Gender>${enc.gender || ''}</Gender>
      <InsuranceNumber>${enc.insurance_no || ''}</InsuranceNumber>
      <Specialty>${enc.specialty || ''}</Specialty>
      <ICD10>${enc.dx_primary_icd || ''}</ICD10>
      <VisitDate>${enc.registered_at || ''}</VisitDate>
      <Services>
        ${services.map(svc => `
        <Service>
          <Name>${svc.name}</Name>
          <Category>${svc.category}</Category>
          <Quantity>${svc.quantity || 1}</Quantity>
          <Price>${svc.price || 0}</Price>
        </Service>`).join('')}
      </Services>
    </Visit>`;
    }).join('')}
  </Visits>
</MedicalStatisticsReport>`;

    q.audit('export', 'national_medical_report', null, { from, to, visits: encounters.length });

    if (q.query.format === 'xml') {
      return q.file(xml, 'application/xml; charset=utf-8', `bao-cao-y-te-${L.safeName(from)}-${L.safeName(to)}.xml`);
    }

    return {
      simulation: true,
      note: 'Xuất báo cáo thống kê y tế quốc gia theo mẫu XML của Bộ Y tế',
      period: { from, to },
      visits_count: encounters.length,
      xml_preview: xml.substring(0, 500) + '...'
    };
  }, { feature: null });
  // ---------- Xuất đề nghị thanh toán BHYT (MÔ PHỎNG)
  function bhytRecords(q, from, to) {
    const rs = L.reportScope(db, q, 'r.branch_id');
    const rows = db.all(`SELECT DISTINCT r.visit_id FROM fin_receipts r WHERE r.status = 'active' AND r.bhyt_pay > 0 AND substr(r.created_at,1,10) BETWEEN ? AND ? AND ${rs.sql}`, from, to, ...rs.params);
    const valid = [], errors = [];
    for (const { visit_id } of rows) {
      const v = db.get('SELECT * FROM visits WHERE id = ?', visit_id), p = db.get('SELECT * FROM patients WHERE id = ?', v.patient_id);
      const items = db.all(`SELECT i.* FROM fin_receipt_items i JOIN fin_receipts r ON r.id = i.receipt_id WHERE r.visit_id = ? AND r.status = 'active' AND i.active = 1 AND i.bhyt_base > 0`, visit_id);
      const rx = db.get("SELECT diagnosis_icd FROM prescriptions WHERE visit_id = ? AND diagnosis_icd IS NOT NULL AND status <> 'cancelled' ORDER BY id LIMIT 1", visit_id);
      const total = items.reduce((a, x) => a + x.amount, 0), bhyt = items.reduce((a, x) => a + x.bhyt_pay, 0), copay = items.reduce((a, x) => a + x.bhyt_base - x.bhyt_pay, 0);
      const rec = { ma_lk: v.code || `LK${v.id}`, visit_id, patient_code: p.code, patient_name: p.full_name, dob: p.dob, gender: p.gender, card: p.insurance_no, card_from: p.insurance_from, card_to: p.insurance_to,
        icd: rx?.diagnosis_icd, in: v.registered_at, out: v.finished_at || v.registered_at, total, bhyt, copay, items };
      const why = [...L.cardStatus(p, (v.registered_at || '').slice(0, 10), L.cfg(q.legal, 'bhyt.card_no_pattern', L.DEFAULT_CARD_PATTERN)).warnings];
      if (!rx?.diagnosis_icd) why.push('Thiếu mã bệnh ICD-10');
      if (items.some(x => !x.bhyt_code)) why.push('Có dịch vụ/thuốc thiếu mã BHYT: ' + items.filter(x => !x.bhyt_code).map(x => x.name).join(', '));
      if (!p.full_name || !p.dob) why.push('Thiếu họ tên/ngày sinh');
      (why.length ? errors.push({ visit_id, ma_lk: rec.ma_lk, patient: p.full_name, reasons: why }) : valid.push(rec));
    }
    return { valid, errors };
  }
  H.bhytRecords = bhytRecords;   // claims.js (TC-14) dùng lại để lập lô hồ sơ
  r.get(`${P}/bhyt/export`, [...BOOK, 'owner'], (q) => {
    const { from, to } = period(q);
    const { valid, errors } = bhytRecords(q, from, to);
    const facility = { code: H.getSetting(db, 'facility_code', null) || '00000' };
    const files = X.bhytXml({ facility, records: valid });
    q.audit('export', 'bhyt_claim', null, { from, to, records: valid.length, errors: errors.length });   // dữ liệu bệnh nhân: ghi nhật ký
    const f = q.query.file;
    if (['xml1', 'xml2', 'xml3'].includes(f)) return q.file(files[f], 'application/xml; charset=utf-8', `${f.toUpperCase()}-${L.safeName(from)}-${L.safeName(to)}.xml`);
    return { simulation: true, note: X.BHYT_NOTE, from, to, records: valid.length, total_bhyt: valid.reduce((a, x) => a + x.bhyt, 0), errors, ...files };
  }, { feature: null });
};
