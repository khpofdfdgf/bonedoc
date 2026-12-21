// KT-25: xét nghiệm gửi phòng xét nghiệm đối tác. KT-26: chuyển tuyến bệnh viện.
// Dữ liệu bệnh nhân gửi cho đối tác chỉ khi có ghi nhận đồng ý của bệnh nhân (consent), lọc theo phạm vi khu vực 'patients'.
// Chưa liên thông kết quả điện tử với phòng xét nghiệm/bệnh viện (cần đăng ký): kết quả nhập tay hoặc đính kèm PDF.
const U = require('./util');
const { nowIso, isDate, nextCode, inScope } = U;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const addHours = (iso, h) => new Date(new Date(iso).getTime() + h * 36e5).toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');
const isStamp = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && !isNaN(Date.parse(s));

function routes(r, ctx) {
  const { db } = ctx;
  const LAB = ['technician', 'doctor', 'nurse', 'manager'], FIN = ['accountant', 'manager'], LABR = LAB.concat('accountant');
  const patientOf = (q, id) => {
    const pt = db.get('SELECT id, code, full_name, branch_id FROM patients WHERE id = ? AND deleted_at IS NULL', Number(id));
    if (!pt) q.fail(404, 'Không thấy bệnh nhân');
    inScope(q, pt.branch_id, 'patients');
    return pt;
  };
  const partnerOf = (q, id, type) => {
    const p = db.get('SELECT * FROM ph_partners WHERE id = ?', Number(id));
    if (!p || !p.types.split(',').includes(type)) q.fail(400, type === 'lab' ? 'Đối tác phải là phòng xét nghiệm' : 'Đối tác phải là bệnh viện/cơ sở nhận chuyển tuyến');
    if (!p.active) q.fail(409, 'Đối tác đã ngừng hợp tác');
    return p;
  };

  // ================= KT-25 =================
  r.get('/api/ph/lab/tests', LABR, (q) => db.all('SELECT t.*, p.name AS partner_name FROM ph_lab_tests t JOIN ph_partners p ON p.id = t.partner_id WHERE (? IS NULL OR t.partner_id = ?) ORDER BY p.name, t.name', q.query.partner_id ?? null, q.query.partner_id ?? null));
  const testCheck = (q, o) => {
    partnerOf(q, o.partner_id, 'lab');
    if (!String(o.code || '').trim() || !String(o.name || '').trim()) q.fail(400, 'Thiếu mã hoặc tên xét nghiệm');
    if (!(Number.isInteger(o.cost_price) && o.cost_price >= 0) || !(Number.isInteger(o.sale_price) && o.sale_price >= 0)) q.fail(400, 'Giá gốc và giá bán phải là số nguyên >= 0');
    if (!(Number.isInteger(o.turnaround_hours) && o.turnaround_hours > 0)) q.fail(400, 'Thời gian trả kết quả cam kết (giờ) phải là số nguyên dương');
  };
  r.post('/api/ph/lab/tests', FIN, (q) => {
    const o = { cost_price: 0, sale_price: 0, turnaround_hours: 48, ...q.body }; testCheck(q, o);
    const { id } = db.run('INSERT INTO ph_lab_tests(partner_id, code, name, cost_price, sale_price, turnaround_hours) VALUES (?,?,?,?,?,?)', o.partner_id, String(o.code).trim(), String(o.name).trim(), o.cost_price, o.sale_price, o.turnaround_hours);
    q.audit('create', 'ph_lab_test', id, { code: o.code, cost: o.cost_price, price: o.sale_price }); return { id };
  });
  r.put('/api/ph/lab/tests/:id', FIN, (q) => {
    const id = Number(q.params.id), cur = db.get('SELECT * FROM ph_lab_tests WHERE id = ?', id);
    if (!cur) q.fail(404, 'Không thấy xét nghiệm');
    const o = { ...cur, ...q.body, partner_id: cur.partner_id }; testCheck(q, o);
    db.run('UPDATE ph_lab_tests SET name = ?, cost_price = ?, sale_price = ?, turnaround_hours = ?, active = ? WHERE id = ?', o.name, o.cost_price, o.sale_price, o.turnaround_hours, q.body.active === undefined ? cur.active : +!!q.body.active, id);
    q.audit('update', 'ph_lab_test', id, { old: { cost: cur.cost_price, price: cur.sale_price }, new: { cost: o.cost_price, price: o.sale_price } }); return { ok: true };
  });

  r.post('/api/ph/lab/orders', LAB, (q) => {
    const b = q.body, pt = patientOf(q, b.patient_id), partner = partnerOf(q, b.partner_id, 'lab');
    if (b.consent !== true) q.fail(400, 'Cần ghi nhận bệnh nhân đồng ý gửi mẫu và dữ liệu cho phòng xét nghiệm (consent: true)');
    if (!Array.isArray(b.test_ids) || !b.test_ids.length) q.fail(400, 'Chưa chọn xét nghiệm');
    if (!String(b.sample_condition || '').trim()) q.fail(400, 'Phải ghi tình trạng mẫu');
    const tests = [...new Set(b.test_ids.map(Number))].map(id => {
      const t = db.get('SELECT * FROM ph_lab_tests WHERE id = ? AND partner_id = ? AND active = 1', id, partner.id);
      if (!t) q.fail(404, `Xét nghiệm ${id} không thuộc phòng xét nghiệm này hoặc đã ngừng`);
      return t;
    });
    if (b.visit_id != null && !db.get('SELECT 1 AS x FROM visits WHERE id = ? AND patient_id = ?', b.visit_id, pt.id)) q.fail(400, 'Lượt khám không thuộc bệnh nhân');
    const at = b.collected_at ?? nowIso();
    if (!isStamp(at)) q.fail(400, 'Thời điểm lấy mẫu không hợp lệ (YYYY-MM-DDTHH:mm)');
    const doctor = b.doctor_id ?? (q.user.roles.includes('doctor') ? q.user.id : null);
    return db.tx(() => {
      const code = nextCode(db, 'MX', 'ph_lab_orders'), cost = tests.reduce((s, t) => s + t.cost_price, 0), price = tests.reduce((s, t) => s + t.sale_price, 0);
      const id = db.run(`INSERT INTO ph_lab_orders(sample_code, patient_id, visit_id, partner_id, branch_id, doctor_id, collected_by, collected_at, sample_condition, due_at, cost_total, price_total, consent_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        code, pt.id, b.visit_id ?? null, partner.id, pt.branch_id, doctor, q.user.id, at, String(b.sample_condition).trim(), addHours(at, Math.max(...tests.map(t => t.turnaround_hours))), cost, price, nowIso()).id;
      for (const t of tests) db.run('INSERT INTO ph_lab_order_items(order_id, test_id, name, cost_price, sale_price) VALUES (?,?,?,?,?)', id, t.id, t.name, t.cost_price, t.sale_price);
      q.audit('create', 'ph_lab_order', id, { sample_code: code, patient_id: pt.id, partner_id: partner.id });
      return { id, sample_code: code, due_at: db.get('SELECT due_at FROM ph_lab_orders WHERE id = ?', id).due_at, cost_total: cost, price_total: price };
    });
  });
  const labOut = (o) => ({ ...o, result_file: undefined, has_file: !!o.result_file, items: db.all('SELECT test_id, name, cost_price, sale_price FROM ph_lab_order_items WHERE order_id = ?', o.id), overdue: ['collected', 'sent'].includes(o.status) && o.due_at < nowIso() });
  r.get('/api/ph/lab/orders', LAB, (q) => {
    const sc = q.scope.sql('o.branch_id', 'patients'), { status, patient_id, partner_id } = q.query;
    q.audit('read', 'ph_lab_orders', patient_id ?? 'list');
    return db.all(`SELECT o.*, pt.full_name AS patient_name, pt.code AS patient_code, p.name AS partner_name FROM ph_lab_orders o JOIN patients pt ON pt.id = o.patient_id JOIN ph_partners p ON p.id = o.partner_id
      WHERE ${sc.sql} AND (? IS NULL OR o.status = ?) AND (? IS NULL OR o.patient_id = ?) AND (? IS NULL OR o.partner_id = ?) ORDER BY o.id DESC LIMIT 300`, ...sc.params,
    status ?? null, status ?? null, patient_id ?? null, patient_id ?? null, partner_id ?? null, partner_id ?? null).map(labOut);
  });
  const loadLab = (q) => { const o = db.get('SELECT * FROM ph_lab_orders WHERE id = ?', Number(q.params.id)); if (!o) q.fail(404, 'Không thấy phiếu gửi mẫu'); inScope(q, o.branch_id, 'patients'); return o; };
  r.get('/api/ph/lab/orders/:id', LAB, (q) => { const o = loadLab(q); q.audit('read', 'ph_lab_order', o.id); return labOut(o); });
  r.post('/api/ph/lab/orders/:id/send', LAB, (q) => {
    const o = loadLab(q);
    if (o.status !== 'collected') q.fail(409, 'Chỉ gửi mẫu đã lấy');
    db.run("UPDATE ph_lab_orders SET status = 'sent', sent_at = ? WHERE id = ?", nowIso(), o.id);
    q.audit('send', 'ph_lab_order', o.id, { sample_code: o.sample_code }); return { status: 'sent' };
  });
  r.post('/api/ph/lab/orders/:id/cancel', LAB, (q) => {
    const o = loadLab(q);
    if (!['collected', 'sent'].includes(o.status)) q.fail(409, 'Phiếu đã có kết quả hoặc đã hủy');
    if (!String(q.body.reason || '').trim()) q.fail(400, 'Phải có lý do hủy');
    db.run("UPDATE ph_lab_orders SET status = 'cancelled', cancel_reason = ? WHERE id = ?", q.body.reason, o.id);
    q.audit('cancel', 'ph_lab_order', o.id, { reason: q.body.reason }); return { status: 'cancelled' };
  });
  // Nhận kết quả: gắn vào đúng bệnh nhân của phiếu (không nhận mã bệnh nhân từ người gọi), thông báo bác sĩ chỉ định.
  r.post('/api/ph/lab/orders/:id/result', ['technician', 'doctor', 'manager'], (q) => {
    const o = loadLab(q), b = q.body;
    if (o.status !== 'sent') q.fail(409, 'Chỉ nhận kết quả cho mẫu đã gửi');
    const text = String(b.result_text || '').trim();
    if (b.file_data !== undefined && !/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(String(b.file_data))) q.fail(400, 'Tệp kết quả phải là PDF (data URL base64)');
    if (b.file_data && b.file_data.length > 7e6) q.fail(413, 'Tệp kết quả quá lớn (tối đa ~5 MB)');
    if (!text && !b.file_data) q.fail(400, 'Cần nhập kết quả hoặc đính kèm PDF');
    return db.tx(() => {
      db.run("UPDATE ph_lab_orders SET status = 'resulted', result_text = ?, result_file = ?, result_file_name = ?, result_at = ?, resulted_by = ? WHERE id = ?", text || null, b.file_data ?? null, b.file_name ?? null, nowIso(), q.user.id, o.id);
      if (o.doctor_id) db.run('INSERT OR IGNORE INTO ph_notifications(at, branch_id, user_id, kind, message, ref) VALUES (?,?,?,?,?,?)', nowIso(), o.branch_id, o.doctor_id, 'lab_result', `Đã có kết quả xét nghiệm mẫu ${o.sample_code}`, o.sample_code);
      q.audit('result', 'ph_lab_order', o.id, { sample_code: o.sample_code, patient_id: o.patient_id, file: !!b.file_data }); return { status: 'resulted', patient_id: o.patient_id, notified: !!o.doctor_id };
    });
  }, { maxBody: 8e6 });
  r.get('/api/ph/lab/orders/:id/file', LAB, (q) => {
    const o = loadLab(q);
    if (!o.result_file) q.fail(404, 'Phiếu không có tệp kết quả');
    q.audit('read', 'ph_lab_result_file', o.id);
    return q.file(Buffer.from(o.result_file.split(',')[1], 'base64'), 'application/pdf', o.result_file_name || `ket-qua-${o.sample_code}.pdf`);
  });
  r.get('/api/ph/lab/overdue', LAB, (q) => {
    const sc = q.scope.sql('o.branch_id', 'patients');
    return db.all(`SELECT o.id, o.sample_code, o.status, o.due_at, o.sent_at, o.patient_id, p.name AS partner_name FROM ph_lab_orders o JOIN ph_partners p ON p.id = o.partner_id
      WHERE o.status IN ('collected','sent') AND o.due_at < ? AND ${sc.sql} ORDER BY o.due_at`, nowIso(), ...sc.params);
  });
  r.get('/api/ph/lab/reconcile', FIN, (q) => {
    const { partner_id, from, to } = q.query;
    if (!partner_id || !isDate(from) || !isDate(to)) q.fail(400, 'Cần partner_id, from, to (YYYY-MM-DD)');
    const sc = q.scope.sql('branch_id', 'reports');
    const rows = db.all(`SELECT id, sample_code, collected_at, sent_at, status, cost_total, price_total FROM ph_lab_orders WHERE partner_id = ? AND status IN ('sent','resulted') AND substr(sent_at,1,10) >= ? AND substr(sent_at,1,10) <= ? AND ${sc.sql} ORDER BY sent_at, id`,
      partner_id, from, to, ...sc.params);
    const items = rows.length ? db.get(`SELECT COALESCE(SUM(cost_price),0) AS s FROM ph_lab_order_items WHERE order_id IN (${rows.map(() => '?').join(',')})`, ...rows.map(x => x.id)).s : 0;
    const total = rows.reduce((s, x) => s + x.cost_total, 0);
    return { rows, samples: rows.length, total_cost: total, total_price: rows.reduce((s, x) => s + x.price_total, 0), items_cost: items, matches: items === total };
  });
  ctx.services.labResults = { forPatient: (q, patientId) => { patientOf(q, patientId); return db.all("SELECT id, sample_code, visit_id, result_text, result_at, status FROM ph_lab_orders WHERE patient_id = ? AND status = 'resulted' ORDER BY id DESC", Number(patientId)); } };

  // ================= KT-26 =================
  const REF_RD = ['doctor', 'receptionist', 'manager'];
  r.post('/api/ph/referrals', REF_RD, (q) => {
    const b = q.body, pt = patientOf(q, b.patient_id), partner = partnerOf(q, b.partner_id, 'hospital');
    if (String(b.diagnosis || '').trim().length < 3 || String(b.reason || '').trim().length < 3) q.fail(400, 'Phiếu chuyển tuyến cần có chẩn đoán và lý do chuyển');
    if (b.consent !== true) q.fail(400, 'Cần ghi nhận bệnh nhân đồng ý chia sẻ hồ sơ cho cơ sở nhận (consent: true)');
    let meds = [], tests = [];
    if (b.visit_id != null) {
      if (!db.get('SELECT 1 AS x FROM visits WHERE id = ? AND patient_id = ?', b.visit_id, pt.id)) q.fail(400, 'Lượt khám không thuộc bệnh nhân');
      meds = db.all(`SELECT d.name, pi.quantity, pi.unit FROM prescription_items pi JOIN prescriptions p ON p.id = pi.prescription_id JOIN drugs d ON d.id = pi.drug_id WHERE p.visit_id = ? AND p.status <> 'cancelled'`, b.visit_id).map(x => `${x.name} ${x.quantity} ${x.unit ?? ''}`.trim());
      tests = db.all(`SELECT s.name FROM visit_services vs JOIN services s ON s.id = vs.service_id WHERE vs.visit_id = ? AND vs.status <> 'cancelled' AND s.category IN ('lab','imaging')`, b.visit_id).map(x => x.name)
        .concat(db.all("SELECT sample_code FROM ph_lab_orders WHERE visit_id = ? AND status = 'resulted'", b.visit_id).map(x => 'XN gửi ngoài ' + x.sample_code));
    }
    const at = b.referred_at ?? nowIso();
    if (!isStamp(at)) q.fail(400, 'Ngày chuyển không hợp lệ (YYYY-MM-DDTHH:mm)');
    const doctor = b.doctor_id ?? (q.user.roles.includes('doctor') ? q.user.id : null);
    const code = nextCode(db, 'CT', 'ph_referrals');
    const { id } = db.run(`INSERT INTO ph_referrals(code, patient_id, visit_id, partner_id, branch_id, diagnosis, reason, summary, medications, tests, referred_at, doctor_id, consent_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      code, pt.id, b.visit_id ?? null, partner.id, pt.branch_id, String(b.diagnosis).trim(), String(b.reason).trim(), b.summary ?? null, JSON.stringify(meds), JSON.stringify(tests), at, doctor, nowIso(), q.user.id);
    q.audit('create', 'ph_referral', id, { code, patient_id: pt.id, partner_id: partner.id }); return { id, code };
  });
  const refOut = (x) => ({ ...x, medications: JSON.parse(x.medications || '[]'), tests: JSON.parse(x.tests || '[]') });
  r.get('/api/ph/referrals', REF_RD.concat('accountant'), (q) => {
    const sc = q.scope.sql('x.branch_id', 'patients'), { patient_id, partner_id, from, to, status } = q.query;
    q.audit('read', 'ph_referrals', patient_id ?? 'list');
    return db.all(`SELECT x.*, pt.full_name AS patient_name, pt.code AS patient_code, p.name AS partner_name FROM ph_referrals x JOIN patients pt ON pt.id = x.patient_id JOIN ph_partners p ON p.id = x.partner_id
      WHERE ${sc.sql} AND (? IS NULL OR x.patient_id = ?) AND (? IS NULL OR x.partner_id = ?) AND (? IS NULL OR x.status = ?) AND substr(x.referred_at,1,10) >= COALESCE(?, '0000') AND substr(x.referred_at,1,10) <= COALESCE(?, '9999') ORDER BY x.id DESC LIMIT 300`,
    ...sc.params, patient_id ?? null, patient_id ?? null, partner_id ?? null, partner_id ?? null, status ?? null, status ?? null, from ?? null, to ?? null).map(refOut);
  });
  r.get('/api/ph/referrals/stats', ['manager', 'accountant', 'doctor'], (q) => {
    const sc = q.scope.sql('x.branch_id', 'reports'), { from, to } = q.query;
    const args = [...sc.params, from ?? null, to ?? null];
    const w = `WHERE x.status = 'active' AND ${sc.sql} AND substr(x.referred_at,1,10) >= COALESCE(?, '0000') AND substr(x.referred_at,1,10) <= COALESCE(?, '9999')`;
    return { by_partner: db.all(`SELECT x.partner_id, p.name AS partner_name, COUNT(*) AS cases FROM ph_referrals x JOIN ph_partners p ON p.id = x.partner_id ${w} GROUP BY x.partner_id ORDER BY cases DESC`, ...args),
      by_month: db.all(`SELECT substr(x.referred_at,1,7) AS month, COUNT(*) AS cases FROM ph_referrals x ${w} GROUP BY month ORDER BY month`, ...args),
      total: db.get(`SELECT COUNT(*) AS n FROM ph_referrals x ${w}`, ...args).n };
  });
  const loadRef = (q) => { const x = db.get('SELECT x.*, pt.full_name AS patient_name, pt.dob AS patient_dob, pt.code AS patient_code, p.name AS partner_name, u.full_name AS doctor_name FROM ph_referrals x JOIN patients pt ON pt.id = x.patient_id JOIN ph_partners p ON p.id = x.partner_id LEFT JOIN users u ON u.id = x.doctor_id WHERE x.id = ?', Number(q.params.id)); if (!x) q.fail(404, 'Không thấy phiếu chuyển tuyến'); inScope(q, x.branch_id, 'patients'); return x; };
  r.get('/api/ph/referrals/:id', REF_RD, (q) => { const x = loadRef(q); q.audit('read', 'ph_referral', x.id); return refOut(x); });
  r.get('/api/ph/referrals/:id/print', REF_RD, (q) => {
    const x = refOut(loadRef(q)), branch = db.get('SELECT name, address, phone FROM branches WHERE id = ?', x.branch_id) || {};
    q.audit('print', 'ph_referral', x.id);
    const li = (a) => a.length ? `<ul>${a.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : '<p>Không có</p>';
    const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Giấy chuyển tuyến ${esc(x.code)}</title><style>body{font:14px/1.5 sans-serif;max-width:720px;margin:24px auto;padding:0 16px}h1{text-align:center;font-size:20px}td{padding:4px 8px;vertical-align:top}.sig{display:flex;justify-content:space-between;margin-top:48px}</style>
<h3>${esc(branch.name)}</h3><p>${esc(branch.address)} ${esc(branch.phone)}</p><h1>GIẤY CHUYỂN TUYẾN</h1><p>Số: ${esc(x.code)} · Ngày ${esc(String(x.referred_at).replace('T', ' '))}</p>
<table><tr><td>Họ tên người bệnh</td><td><b>${esc(x.patient_name)}</b> (${esc(x.patient_code)})</td></tr><tr><td>Ngày sinh</td><td>${esc(x.patient_dob)}</td></tr><tr><td>Chuyển đến</td><td>${esc(x.partner_name)}</td></tr>
<tr><td>Chẩn đoán</td><td>${esc(x.diagnosis)}</td></tr><tr><td>Lý do chuyển</td><td>${esc(x.reason)}</td></tr><tr><td>Tóm tắt bệnh án</td><td>${esc(x.summary)}</td></tr></table>
<p><b>Thuốc đã dùng/kê</b></p>${li(x.medications)}<p><b>Xét nghiệm/cận lâm sàng đã thực hiện</b></p>${li(x.tests)}
<div class="sig"><div>Người bệnh/đại diện<br><br><br></div><div>Bác sĩ chỉ định<br><br><br>${esc(x.doctor_name)}</div></div></html>`;
    return q.file(html, 'text/html; charset=utf-8', `giay-chuyen-tuyen-${x.code}.html`);
  });
  r.post('/api/ph/referrals/:id/feedback', REF_RD, (q) => {
    const x = loadRef(q);
    if (x.status !== 'active') q.fail(409, 'Phiếu đã hủy');
    if (!String(q.body.feedback || '').trim()) q.fail(400, 'Thiếu nội dung phản hồi (kết quả điều trị, giấy ra viện)');
    db.run('UPDATE ph_referrals SET feedback = ?, feedback_at = ?, feedback_by = ? WHERE id = ?', String(q.body.feedback).trim(), nowIso(), q.user.id, x.id);
    q.audit('feedback', 'ph_referral', x.id, {}); return { ok: true };
  });
  r.post('/api/ph/referrals/:id/cancel', ['doctor', 'manager'], (q) => {
    const x = loadRef(q);
    if (x.status !== 'active') q.fail(409, 'Phiếu đã hủy');
    if (!String(q.body.reason || '').trim()) q.fail(400, 'Phải có lý do hủy');
    db.run("UPDATE ph_referrals SET status = 'cancelled', cancel_reason = ? WHERE id = ?", q.body.reason, x.id);
    q.audit('cancel', 'ph_referral', x.id, { reason: q.body.reason }); return { ok: true };
  });
}

module.exports = { routes };
