// Module CĐHA đối tác (Đợt 3, nhóm HA): phòng khám gửi ca chụp CT/MRI... cho trung tâm CĐHA đối tác, đối tác tải ảnh DICOM + báo cáo qua cổng,
// phòng khám nhận kết quả. Xem docs/modules/imaging.md. Bảng tiền tố img_ext_. Không giữ biến cấp module gắn với db.
const crypto = require('node:crypto');
const dicom = require('./imaging/dicom');
const QR = require('../core/qr');
const C = require('../core/crypto');
const { IMAGING_TEMPLATES } = require('./clinical/wave2_data');
const SIG = require('./imaging/sig');

const MODALITIES = { CT: 'CT (cắt lớp vi tính)', MR: 'MRI (cộng hưởng từ)', XR: 'X-quang', US: 'Siêu âm', MG: 'Nhũ ảnh', OT: 'Khác' };
const PRIORITIES = { routine: 'Thường', urgent: 'Ưu tiên', stat: 'Khẩn' };
const STATUS_VI = { sent: 'Đã gửi', scheduled: 'Đã hẹn', in_progress: 'Đang chụp', submitted: 'Đã nộp kết quả', completed: 'Đã nhận kết quả', cancelled: 'Đã hủy' };
const OPEN = ['sent', 'scheduled', 'in_progress'];          // đối tác còn được tải ảnh/sửa báo cáo
const PART_MAX = 1024 * 1024;                               // phần tải lên tối đa 1 MB thô
const CONSENT_VERSION = 'cdha-1';
const CONSENT_TEXT = 'Người bệnh đồng ý để phòng khám gửi họ tên, ngày sinh, giới tính, chỉ định chụp và thông tin lâm sàng ngắn cho đơn vị chẩn đoán hình ảnh đối tác nhằm thực hiện và đọc kết quả chụp; đơn vị đối tác chỉ được dùng cho mục đích này.';
const PDF_UNVERIFIED_MSG = 'PDF do đối tác tải lên, chữ ký chưa được xác thực trong phần mềm.';
const LEGAL_DEFAULTS = { max_file_mb: 100, max_order_mb: 2048, retention_years: 10 };
const STAFF = ['doctor', 'technician', 'receptionist', 'nurse', 'manager'];
const FIN = ['accountant', 'manager'];
const HEIC_MSG = 'Ảnh HEIC chưa nhận. Trên iPhone: Cài đặt > Camera > Định dạng > Tương thích nhất, hoặc chọn ảnh JPEG';
const isHeicHead = (b) => b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(b.toString('latin1', 8, 12));
const DONE_DAYS = 30;   // ca đã hoàn tất hoặc đã hủy chỉ hiện trên cổng đối tác trong số ngày này

const nowIso = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');
const isStamp = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) && !isNaN(Date.parse(s));
const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('vi-VN') + ' đ';
const B32 = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randCode = () => 'CD-' + Array.from(crypto.randomBytes(8), b => B32[b % B32.length]).join('');
const guessModality = (name) => {
  const s = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /\bmri\b|cong huong|\bmr\b/.test(s) ? 'MR' : /\bct\b|cat lop|\bscan/.test(s) ? 'CT' : /nhu anh|mammo/.test(s) ? 'MG' : /sieu am/.test(s) ? 'US' : /x-?quang|xquang|\bxq\b|chup phim/.test(s) ? 'XR' : 'OT';
};

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS img_ext_orders(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, visit_service_id INTEGER NOT NULL REFERENCES visit_services(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id), visit_id INTEGER NOT NULL, branch_id INTEGER NOT NULL DEFAULT 1,
      partner_id INTEGER NOT NULL REFERENCES ph_partners(id),
      modality TEXT NOT NULL DEFAULT 'OT', body_part TEXT, contrast INTEGER NOT NULL DEFAULT 0, priority TEXT NOT NULL DEFAULT 'routine',
      note TEXT, clinical_info TEXT, safety_note TEXT,                       -- ghi chú kỹ thuật, thông tin lâm sàng ngắn, cảnh báo an toàn (dị ứng cản quang, thai kỳ)
      status TEXT NOT NULL DEFAULT 'sent',                                   -- sent | scheduled | in_progress | submitted | completed | cancelled
      consent_at TEXT NOT NULL, consent_by INTEGER, consent_version TEXT, consent_note TEXT,
      partner_cost INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL DEFAULT 0,
      scheduled_at TEXT, performed_at TEXT, description TEXT, conclusion TEXT, radiologist_name TEXT, radiologist_license TEXT, critical INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT, accepted_at TEXT, accepted_by INTEGER, cancel_reason TEXT, cancelled_at TEXT,
      mismatch INTEGER NOT NULL DEFAULT 0, mismatch_ack_by INTEGER, mismatch_ack_at TEXT,
      ordering_doctor_id INTEGER, visit_doctor_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS ix_img_ext_o_partner ON img_ext_orders(partner_id, status);
    CREATE INDEX IF NOT EXISTS ix_img_ext_o_vs ON img_ext_orders(visit_service_id);
    CREATE INDEX IF NOT EXISTS ix_img_ext_o_pt ON img_ext_orders(patient_id);
    CREATE TABLE IF NOT EXISTS img_ext_files(
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES img_ext_orders(id), kind TEXT NOT NULL,   -- dicom | image | report_pdf
      name TEXT NOT NULL, mime TEXT, size INTEGER NOT NULL, parts INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'uploading',   -- uploading | ready | rejected
      sha256 TEXT, study_uid TEXT, series_uid TEXT, sop_uid TEXT, instance_no INTEGER, series_desc TEXT, modality TEXT,
      num_images INTEGER NOT NULL DEFAULT 0, num_series INTEGER NOT NULL DEFAULT 0,
      patient_match TEXT NOT NULL DEFAULT 'unknown',                          -- ok | mismatch | unknown
      uploaded_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT, delete_reason TEXT, reject_reason TEXT);
    CREATE INDEX IF NOT EXISTS ix_img_ext_f_order ON img_ext_files(order_id);
    CREATE TABLE IF NOT EXISTS img_ext_file_parts(
      file_id INTEGER NOT NULL REFERENCES img_ext_files(id), n INTEGER NOT NULL, data BLOB NOT NULL,       -- data = encryptBuffer(phần)
      PRIMARY KEY(file_id, n));
    -- Nhật ký trả ca về đối tác (Đợt 5): chỉ thêm, id tăng; nguồn tin đẩy dp_returned lấy mốc từ đây
    CREATE TABLE IF NOT EXISTS img_ext_returns(
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES img_ext_orders(id), reason TEXT NOT NULL, returned_by INTEGER, prev_hash TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  // Cột đợt 5 (bác sĩ đọc phim ký báo cáo, nháp, trả ca)
  for (const [col, ddl] of [['critical_note', 'TEXT'], ['read_by', 'INTEGER'], ['read_at', 'TEXT'], ['sign_hash', 'TEXT'], ['signature', 'TEXT'], ['report_source', 'TEXT'],
    ['report_template', 'TEXT'], ['draft_by', 'INTEGER'], ['draft_at', 'TEXT'], ['returned_at', 'TEXT'], ['return_reason', 'TEXT'], ['returned_by', 'INTEGER'], ['hash_ver', 'INTEGER']])
    if (!db.hasColumn('img_ext_orders', col)) db.exec(`ALTER TABLE img_ext_orders ADD COLUMN ${col} ${ddl}`);
  // Ảnh chụp báo cáo đã ký lúc trả ca: không mất nội dung đã ký, và biết cờ nguy kịch trước đó
  for (const [col, ddl] of [['description', 'TEXT'], ['conclusion', 'TEXT'], ['critical', 'INTEGER'], ['critical_note', 'TEXT'], ['radiologist_name', 'TEXT'], ['radiologist_license', 'TEXT'],
    ['signature', 'TEXT'], ['sign_hash', 'TEXT'], ['read_by', 'INTEGER'], ['read_at', 'TEXT'], ['report_source', 'TEXT'], ['hash_ver', 'INTEGER']])
    if (!db.hasColumn('img_ext_returns', col)) db.exec(`ALTER TABLE img_ext_returns ADD COLUMN ${col} ${ddl}`);
  // Đợt 9: khóa chống trùng khi app tải lại sau mất mạng (cùng ca + cùng client_key = cùng một tệp)
  if (!db.hasColumn('img_ext_files', 'client_key')) db.exec('ALTER TABLE img_ext_files ADD COLUMN client_key TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_img_ext_f_ckey ON img_ext_files(order_id, client_key) WHERE client_key IS NOT NULL');
  // Đợt 9: phạm vi hành nghề (loại ca được đọc/ký) của bác sĩ đọc phim đối tác, do quản trị nhập
  db.exec(`CREATE TABLE IF NOT EXISTS img_reader_scopes(
    user_id INTEGER PRIMARY KEY REFERENCES users(id), modalities TEXT NOT NULL, note TEXT, updated_by INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
}

function routes(r, ctx) {
  const { db } = ctx;
  const legalOf = (q) => ({ ...LEGAL_DEFAULTS, ...(q?.legal?.imaging_partner || {}) });

  // ---------- nền chung ----------
  const ORDER_SQL = `SELECT o.*, p.full_name AS patient_name, p.code AS patient_code, p.dob AS patient_dob, p.gender AS patient_gender, p.allergy AS patient_allergy,
      pa.name AS partner_name, pa.address AS partner_address, pa.phone AS partner_phone, s.name AS service_name, v.code AS visit_code, u.full_name AS ordering_doctor_name
    FROM img_ext_orders o JOIN patients p ON p.id = o.patient_id JOIN ph_partners pa ON pa.id = o.partner_id JOIN visit_services vs ON vs.id = o.visit_service_id
    JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = o.visit_id LEFT JOIN users u ON u.id = o.ordering_doctor_id`;
  const orderRow = (id) => db.get(ORDER_SQL + ' WHERE o.id = ?', Number(id));
  const filesOf = (orderId, all = false) => db.all(`SELECT id, order_id, kind, name, mime, size, parts, status, sha256, study_uid, series_uid, sop_uid, instance_no, series_desc, modality, num_images, num_series, patient_match, reject_reason, created_at
    FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL ${all ? '' : "AND status = 'ready'"} ORDER BY id`, orderId);
  const recomputeMismatch = (orderId) => db.run(`UPDATE img_ext_orders SET mismatch = (SELECT COUNT(*) > 0 FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status = 'ready' AND patient_match = 'mismatch') WHERE id = ?`, orderId, orderId);
  const fileMeta = (f) => ({ id: f.id, kind: f.kind, name: f.name, size: f.size, parts: f.parts, status: f.status, instance_no: f.instance_no, series_desc: f.series_desc, modality: f.modality,
    num_images: f.num_images, patient_match: f.patient_match, reject_reason: f.reject_reason ?? null, created_at: f.created_at });
  const settingOn = (k) => db.get('SELECT value FROM settings WHERE key = ?', k)?.value === '1';

  // Gom ảnh thành các loạt cho DicomViewer (hợp đồng 6.4)
  const seriesOf = (o) => {
    const groups = new Map();
    for (const f of filesOf(o.id)) {
      if (f.kind === 'report_pdf') continue;
      const key = f.kind === 'image' ? 'images' : (f.series_uid || `f${f.id}`);
      if (!groups.has(key)) groups.set(key, { key, label: f.kind === 'image' ? 'Ảnh' : (f.series_desc || null), modality: f.modality || o.modality, count: 0, files: [] });
      const g = groups.get(key);
      g.count += f.kind === 'dicom' ? Math.max(1, f.num_images) : 1;
      g.files.push({ id: f.id, url: `/api/imaging/files/${f.id}/download`, name: f.name, instance_no: f.instance_no, kind: f.kind });
    }
    return [...groups.values()].map((g, i) => ({ ...g, label: g.label || `Loạt ${i + 1}`, files: g.files.sort((a, b) => (a.instance_no ?? 1e9) - (b.instance_no ?? 1e9) || a.id - b.id) }));
  };
  const pdfOf = (o) => { const f = filesOf(o.id).filter(x => x.kind === 'report_pdf').pop(); return f ? { id: f.id, name: f.name, url: `/api/imaging/files/${f.id}/download` } : null; };

  const readFile = (f) => {
    const parts = db.all('SELECT data FROM img_ext_file_parts WHERE file_id = ? ORDER BY n', f.id);
    return Buffer.concat(parts.map(x => ctx.crypto.decryptBuffer(Buffer.from(x.data))));
  };

  // ---------- cổng đối tác ----------
  const PTL = ['partner'];
  const ptl = (q) => {
    const u = q.user;
    if (u.kind !== 'partner' || u.partner_type !== 'imaging' || u.partner_id == null) q.fail(403, 'Chỉ tài khoản đối tác chẩn đoán hình ảnh được dùng cổng này');
    return Number(u.partner_id);
  };
  const ptlOrder = (q, id) => {
    const pid = ptl(q), o = orderRow(id);
    if (!o || o.partner_id !== pid) q.fail(404, 'Không thấy ca chụp');   // cùng thông báo cho ca của đối tác khác: không lộ sự tồn tại
    return o;
  };
  // ---- vị trí trong đối tác (Đợt 5): 'doctor' = bác sĩ đọc phim (ký), còn lại = 'staff' (tiếp nhận / KTV). Kiểm ở máy chủ. ----
  const myRole = (q) => (q.user.partner_role === 'doctor' ? 'doctor' : 'staff');
  const nameOf = (id) => (id ? db.get('SELECT full_name FROM users WHERE id = ?', id)?.full_name ?? null : null);
  const iso = () => new Date().toISOString();
  const imgStat = (id) => db.get(`SELECT COALESCE(SUM(kind IN ('dicom','image')), 0) AS images, COALESCE(SUM(kind = 'report_pdf'), 0) AS pdfs,
      MIN(CASE WHEN kind IN ('dicom','image') THEN created_at END) AS first_at FROM img_ext_files WHERE order_id = ? AND status = 'ready' AND deleted_at IS NULL`, id);
  const reportState = (o) => {
    if (o.status === 'submitted' || o.status === 'completed') return o.report_source === 'doctor' ? 'signed' : 'pdf';
    if (!OPEN.includes(o.status)) return 'none';
    if (o.draft_by && !(o.returned_at && String(o.draft_at || '') < o.returned_at)) return 'draft';
    return o.returned_at ? 'returned' : 'none';
  };
  const waitingMin = (first) => (first ? Math.max(0, Math.round((Date.now() - Date.parse(String(first).replace(' ', 'T') + 'Z')) / 60000)) : null);
  const ptlExtra = (o) => {
    const st = imgStat(o.id);
    return { ready_images: st.images, has_report_pdf: st.pdfs > 0, report_state: reportState(o), read_by_name: nameOf(o.read_by), waiting_minutes: waitingMin(st.first_at),
      // màn "Đã đọc" của app Đọc phim: người ký + mã băm rút gọn ngay trong danh sách (không phải mở từng ca)
      read_by: o.read_by ?? null, read_at: o.read_at ?? null, sign_hash: o.sign_hash ? String(o.sign_hash).slice(0, 12) : null };
  };
  const ptlView = (q, o, full) => {
    const out = { id: o.id, code: o.code, status: o.status, status_label: STATUS_VI[o.status], modality: o.modality, body_part: o.body_part, contrast: !!o.contrast, priority: o.priority,
      note: o.note, clinical_info: o.clinical_info, safety_note: o.safety_note, scheduled_at: o.scheduled_at, performed_at: o.performed_at, created_at: o.created_at,
      mismatch: !!o.mismatch, critical: !!o.critical, submitted_at: o.submitted_at, cancel_reason: o.status === 'cancelled' ? o.cancel_reason : null,
      patient: { full_name: o.patient_name, dob: o.patient_dob, gender: o.patient_gender, ...(settingOn('imaging.share_phone') ? { phone: db.get('SELECT phone FROM patients WHERE id = ?', o.patient_id)?.phone ?? null } : {}) },
      branch_name: db.get('SELECT name FROM branches WHERE id = ?', o.branch_id)?.name ?? null, ...ptlExtra(o) };
    if (full) {
      const open = OPEN.includes(o.status), mine = myRole(q);
      Object.assign(out, { description: o.description, conclusion: o.conclusion, radiologist_name: o.radiologist_name, radiologist_license: o.radiologist_license,
        editable: open, files: filesOf(o.id, true).map(fileMeta), my_role: mine, can_sign: mine === 'doctor' && open, can_submit_pdf: mine === 'staff' && open && out.has_report_pdf && !o.draft_by,
        locked_by_doctor: mine === 'staff' && open && signedLocked(o), locked_message: mine === 'staff' && open && signedLocked(o) ? SIGNED_MSG : null,
        returned_at: o.returned_at, return_reason: o.return_reason,
        report: { description: o.description, conclusion: o.conclusion, critical: !!o.critical, critical_note: o.critical_note, radiologist_name: o.radiologist_name, radiologist_license: o.radiologist_license,
          read_by: o.read_by, read_by_name: out.read_by_name, read_at: o.read_at, sign_hash: o.sign_hash, signature: o.signature, signature_mode: o.signature ? 'mock' : null, source: o.report_source,
          returned_at: o.returned_at, return_reason: o.return_reason, template_key: o.report_template,
          draft_by_me: !!o.draft_by && o.draft_by === q.user.id && open, draft_by_other: !!o.draft_by && o.draft_by !== q.user.id && open, draft_by_name: open ? nameOf(o.draft_by) : null } });
    }
    return out;
  };
  r.get('/api/imaging/ptl/orders', PTL, (q) => {
    const pid = ptl(q), { status, q: s } = q.query;
    // Ca đã hoàn tất / đã hủy chỉ hiện DONE_DAYS ngày (ngày địa phương); tên + ngày sinh không nằm lại mãi trên cổng đối tác
    const cut = new Date(Date.now() - DONE_DAYS * 86400000).toLocaleDateString('sv-SE');
    const rows = db.all(ORDER_SQL + ` WHERE o.partner_id = ? AND (? IS NULL OR o.status = ?)
      AND (o.status <> 'completed' OR substr(COALESCE(o.accepted_at, o.submitted_at, ''), 1, 10) >= ?)
      AND (o.status <> 'cancelled' OR substr(COALESCE(o.cancelled_at, ''), 1, 10) >= ?)
      ORDER BY CASE WHEN o.status IN ('sent','scheduled','in_progress') THEN 0 ELSE 1 END, o.id DESC LIMIT 300`, pid, status ?? null, status ?? null, cut, cut);
    const k = String(s || '').trim().toLowerCase();
    q.audit('view', 'img_ext_orders', null, { count: rows.length });
    return rows.filter(o => !k || o.code.toLowerCase().includes(k) || String(o.patient_name).toLowerCase().includes(k))
      .map(o => ({ ...ptlView(q, o, false), file_count: db.get("SELECT COUNT(*) AS n FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status = 'ready'", o.id).n }));
  });
  r.get('/api/imaging/ptl/lookup', PTL, (q) => {
    const pid = ptl(q), code = String(q.query.code || '').trim().toUpperCase();
    const o = code && db.get('SELECT id, code, status FROM img_ext_orders WHERE code = ? AND partner_id = ?', code, pid);
    if (!o) q.fail(404, 'Không thấy ca chụp với mã này');
    return o;
  });
  r.get('/api/imaging/ptl/orders/:id', PTL, (q) => {
    const o = ptlOrder(q, q.params.id);
    q.audit('view', 'img_ext_order', o.id, { code: o.code, patient_id: o.patient_id });
    return ptlView(q, o, true);
  });
  r.post('/api/imaging/ptl/orders/:id/status', PTL, (q) => {
    const o = ptlOrder(q, q.params.id), st = q.body.status;
    if (!OPEN.includes(o.status)) q.fail(409, 'Ca đã nộp kết quả hoặc đã đóng');
    if (st === 'scheduled') {
      if (!isStamp(q.body.scheduled_at)) q.fail(400, 'Giờ hẹn không hợp lệ (YYYY-MM-DDTHH:mm)', { field: 'scheduled_at' });
      db.run("UPDATE img_ext_orders SET status = 'scheduled', scheduled_at = ? WHERE id = ?", q.body.scheduled_at, o.id);
    } else if (st === 'in_progress') {
      const at = q.body.performed_at ?? nowIso();
      if (!isStamp(at)) q.fail(400, 'Giờ chụp không hợp lệ (YYYY-MM-DDTHH:mm)', { field: 'performed_at' });
      db.run("UPDATE img_ext_orders SET status = 'in_progress', performed_at = ? WHERE id = ?", at, o.id);
    } else q.fail(400, 'Trạng thái chỉ được là scheduled hoặc in_progress', { field: 'status' });
    q.audit('status', 'img_ext_order', o.id, { status: st }); return { status: st };
  });

  // Tải lên theo phần: khởi tạo -> PUT từng phần (≤ 1 MB) -> complete (kiểm tra chữ ký tệp, đọc tiêu đề DICOM, đối chiếu bệnh nhân)
  r.post('/api/imaging/ptl/orders/:id/files', PTL, (q) => {
    const o = ptlOrder(q, q.params.id), b = q.body, lg = legalOf(q);
    // Khóa chống trùng (app tải ảnh khi mất mạng gửi lại): cùng ca + cùng client_key trả lại đúng tệp đã tạo, không tạo thêm bản.
    const ck = b.client_key ?? null;
    if (ck !== null && (typeof ck !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(ck))) q.fail(400, 'Mã chống trùng (client_key) phải dài 8-64 ký tự chữ, số, - hoặc _', { field: 'client_key' });
    const dup = ck && db.get('SELECT * FROM img_ext_files WHERE order_id = ? AND client_key = ?', o.id, ck);
    if (dup) {
      if (dup.deleted_at) q.fail(409, 'Tệp này đã bị xóa khỏi ca, hãy chọn lại tệp');
      if (dup.status === 'rejected') q.fail(409, dup.reject_reason || 'Tệp này đã bị từ chối');
      if (dup.size !== b.size || dup.name !== String(b.name || '').replace(/[\\/\0]/g, '_').trim().slice(0, 200)) q.fail(409, 'Mã chống trùng này đã dùng cho một tệp khác', { field: 'client_key' });
      const have = db.all('SELECT n FROM img_ext_file_parts WHERE file_id = ? ORDER BY n', dup.id).map(x => x.n);
      return { id: dup.id, parts: dup.parts, part_size: PART_MAX, status: dup.status, duplicate: true, have, ...(dup.status === 'ready' ? { file: fileMeta(dup) } : {}) };
    }
    if (!OPEN.includes(o.status)) q.fail(409, 'Ca đã nộp kết quả hoặc đã đóng, không tải thêm tệp');
    const name = String(b.name || '').replace(/[\\/\0]/g, '_').trim().slice(0, 200), size = b.size, kind = b.kind ?? 'dicom';
    if (!name) q.fail(400, 'Thiếu tên tệp', { field: 'name' });
    if (/\.(heic|heif)$/i.test(name)) q.fail(400, HEIC_MSG, { field: 'name' });
    if (typeof kind !== 'string' || !Object.hasOwn(dicom.MAGIC, kind)) q.fail(400, 'Loại tệp phải là dicom, image hoặc report_pdf', { field: 'kind' });
    if (!Number.isInteger(size) || size <= 0) q.fail(400, 'Kích thước tệp không hợp lệ', { field: 'size' });
    if (size > lg.max_file_mb * 1048576) q.fail(413, `Tệp quá lớn (tối đa ${lg.max_file_mb} MB mỗi tệp)`, { field: 'size' });
    const used = db.get("SELECT COALESCE(SUM(size), 0) AS s FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status <> 'rejected'", o.id).s;
    if (used + size > lg.max_order_mb * 1048576) q.fail(413, `Ca này đã vượt giới hạn dung lượng (${lg.max_order_mb} MB)`);
    const parts = Math.ceil(size / PART_MAX);
    const id = db.run('INSERT INTO img_ext_files(order_id, kind, name, size, parts, uploaded_by, client_key) VALUES (?,?,?,?,?,?,?)', o.id, kind, name, size, parts, q.user.id, ck).id;
    if (o.status !== 'in_progress') db.run("UPDATE img_ext_orders SET status = 'in_progress', performed_at = COALESCE(performed_at, ?) WHERE id = ?", nowIso(), o.id);
    return { id, parts, part_size: PART_MAX };
  });
  const ptlFile = (q, id) => {
    const pid = ptl(q), f = db.get('SELECT f.*, o.partner_id, o.status AS order_status FROM img_ext_files f JOIN img_ext_orders o ON o.id = f.order_id WHERE f.id = ?', Number(id));
    if (!f || f.partner_id !== pid || f.deleted_at) q.fail(404, 'Không thấy tệp');
    return f;
  };
  r.put('/api/imaging/ptl/files/:id/parts/:n', PTL, (q) => {
    const f = ptlFile(q, q.params.id), n = Number(q.params.n);
    if (f.status !== 'uploading') q.fail(409, 'Tệp đã hoàn tất hoặc bị từ chối');
    if (!OPEN.includes(f.order_status)) q.fail(409, 'Ca đã đóng');
    if (!Number.isInteger(n) || n < 0 || n >= f.parts) q.fail(400, 'Số thứ tự phần không hợp lệ');
    const s = q.body.data;
    if (typeof s !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) q.fail(400, 'Dữ liệu phần phải là base64');
    const buf = Buffer.from(s, 'base64'), want = n < f.parts - 1 ? PART_MAX : f.size - PART_MAX * (f.parts - 1);
    if (buf.length !== want) q.fail(400, `Phần ${n} phải dài ${want} byte (nhận ${buf.length})`);
    db.run('INSERT OR REPLACE INTO img_ext_file_parts(file_id, n, data) VALUES (?,?,?)', f.id, n, ctx.crypto.encryptBuffer(buf));
    return { ok: true, n };
  }, { maxBody: 2e6 });
  r.post('/api/imaging/ptl/files/:id/complete', PTL, (q) => {
    const f = ptlFile(q, q.params.id), o = orderRow(f.order_id);
    if (f.status !== 'uploading') q.fail(409, 'Tệp đã hoàn tất hoặc bị từ chối');
    if (!OPEN.includes(o.status)) q.fail(409, 'Ca đã nộp kết quả hoặc đã đóng, không hoàn tất thêm tệp');
    if (!Object.hasOwn(dicom.MAGIC, f.kind)) q.fail(400, 'Loại tệp không hợp lệ');
    const reject = (msg) => {
      db.run('DELETE FROM img_ext_file_parts WHERE file_id = ?', f.id);
      db.run("UPDATE img_ext_files SET status = 'rejected', reject_reason = ? WHERE id = ?", msg, f.id);
      q.fail(400, msg);
    };
    const rows = db.all('SELECT n, data FROM img_ext_file_parts WHERE file_id = ? ORDER BY n', f.id);
    if (rows.length !== f.parts || rows.some((x, i) => x.n !== i)) q.fail(409, `Còn thiếu phần (có ${rows.length}/${f.parts}); hãy tải lại phần lỗi`, { missing: Array.from({ length: f.parts }, (_, i) => i).filter(i => !rows.some(x => x.n === i)) });
    const hash = crypto.createHash('sha256'); let total = 0, head = Buffer.alloc(0);
    rows.forEach((x, i) => { const p = ctx.crypto.decryptBuffer(Buffer.from(x.data)); hash.update(p); total += p.length; if (i < 3) head = Buffer.concat([head, p]); });
    if (total !== f.size) reject('Sai kích thước tệp sau khi ghép; hãy tải lại');
    if (f.kind === 'image' && isHeicHead(head)) reject(HEIC_MSG);
    if (!dicom.MAGIC[f.kind](head)) reject(f.kind === 'dicom' ? 'Nội dung không phải tệp DICOM (thiếu chữ ký DICM)' : f.kind === 'image' ? 'Nội dung không phải ảnh JPG/PNG' : 'Nội dung không phải PDF');
    const sha = hash.digest('hex'), set = { sha256: sha, mime: dicom.mimeOf(f.kind, head), status: 'ready' };
    const h = f.kind === 'dicom' ? dicom.readHeader(head) : null;
    const tooBig = dicom.sizeProblem(f.kind, head, h);
    if (tooBig) reject(tooBig);
    if (f.kind === 'dicom') {
      Object.assign(set, { study_uid: h?.study_uid ?? null, series_uid: h?.series_uid ?? null, sop_uid: h?.sop_uid ?? null, instance_no: h?.instance_no ?? null, series_desc: h?.series_desc ?? null,
        modality: h?.modality ?? null, num_images: h?.frames ?? 1, num_series: 1, patient_match: dicom.matchPatient(h, { full_name: o.patient_name, dob: o.patient_dob }) });
    } else if (f.kind === 'image') Object.assign(set, { num_images: 1, num_series: 1 });
    const cols = Object.keys(set);
    db.tx(() => {
      db.run(`UPDATE img_ext_files SET ${cols.map(c => c + ' = ?').join(', ')} WHERE id = ?`, ...cols.map(c => set[c]), f.id);
      recomputeMismatch(o.id);
    });
    if (set.patient_match === 'mismatch') q.audit('patient_mismatch', 'img_ext_file', f.id, { order: o.code, level: 'high' });
    q.audit('upload', 'img_ext_file', f.id, { order: o.code, kind: f.kind, size: f.size });
    const m = set.patient_match === 'mismatch';
    return { ok: true, file: fileMeta({ ...f, ...set }), warning: m ? 'Họ tên hoặc ngày sinh trong tệp DICOM không khớp hồ sơ bệnh nhân của ca này. Hãy kiểm tra lại ca chụp; phòng khám sẽ được báo.' : null };
  });
  r.post('/api/imaging/ptl/files/:id/delete', PTL, (q) => {
    const f = ptlFile(q, q.params.id);
    if (!OPEN.includes(f.order_status)) q.fail(409, 'Ca đã nộp kết quả, không xóa được tệp');
    db.tx(() => {
      db.run('DELETE FROM img_ext_file_parts WHERE file_id = ?', f.id);
      db.run('UPDATE img_ext_files SET deleted_at = ?, delete_reason = ?, status = ? WHERE id = ?', nowIso(), String(q.body.reason || 'Đối tác xóa').slice(0, 200), f.status === 'ready' ? 'rejected' : f.status, f.id);
      recomputeMismatch(f.order_id);
    });
    q.audit('delete', 'img_ext_file', f.id, { order_id: f.order_id }); return { ok: true };
  });
  r.get('/api/imaging/ptl/files/:id/download', PTL, (q) => {
    const f = ptlFile(q, q.params.id);
    if (f.status !== 'ready') q.fail(409, 'Tệp chưa sẵn sàng');
    q.audit('download', 'img_ext_file', f.id, { order_id: f.order_id, via: 'partner' });
    return q.file(readFile(f), f.mime || 'application/octet-stream', f.name);
  });
  r.get('/api/imaging/ptl/orders/:id/series', PTL, (q) => {
    const o = ptlOrder(q, q.params.id);
    q.audit('view', 'img_ext_images', o.id, { code: o.code, via: 'partner' });
    return { order: { id: o.id, code: o.code, modality: o.modality }, series: seriesOf(o).map(s => ({ ...s, files: s.files.map(x => ({ ...x, url: `/api/imaging/ptl/files/${x.id}/download` })) })), report_pdf: pdfOf(o) && { ...pdfOf(o), url: `/api/imaging/ptl/files/${pdfOf(o).id}/download` } };
  });
  const reportFields = (q, b) => {
    const t = (k, max) => { const v = b[k] == null ? '' : String(b[k]).trim(); if (v.length > max) q.fail(400, `Quá dài (tối đa ${max} ký tự)`, { field: k }); return v; };
    return { description: t('description', 20000), conclusion: t('conclusion', 5000), radiologist_name: t('radiologist_name', 120), radiologist_license: t('radiologist_license', 40),
      critical: +(b.critical === true || b.critical === 1), critical_note: t('critical_note', 500) };
  };
  // Mẫu báo cáo CĐHA của phòng khám (modules/clinical/wave2_data.js); mã loại chụp của mẫu 'CR' = X-quang của cổng này
  const TPL_MOD = { CR: 'XR', DX: 'XR' };
  const templates = () => IMAGING_TEMPLATES.map(t => ({ key: t.key, label: t.name, modality: TPL_MOD[t.modality] ?? t.modality, description: t.description, conclusion: t.conclusion }));
  r.get('/api/imaging/ptl/templates', PTL, (q) => {
    ptl(q);
    const m = String(q.query.modality || '').toUpperCase(), all = templates(), hit = m ? all.filter(t => t.modality === m || (m === 'MG' && t.modality === 'XR')) : all;
    return hit.length ? hit : all;   // không có mẫu đúng loại: trả đủ mẫu để bác sĩ chọn
  });
  r.get('/api/imaging/ptl/worklist', PTL, (q) => {
    const pid = ptl(q);
    if (myRole(q) !== 'doctor') q.fail(403, 'Danh sách chờ đọc chỉ dành cho bác sĩ đọc phim');
    const rows = db.all(ORDER_SQL + ` WHERE o.partner_id = ? AND o.status IN ('sent','scheduled','in_progress')
      AND EXISTS (SELECT 1 FROM img_ext_files f WHERE f.order_id = o.id AND f.kind IN ('dicom','image') AND f.status = 'ready' AND f.deleted_at IS NULL) LIMIT 300`, pid);
    const rank = { stat: 0, urgent: 1, routine: 2 };
    q.audit('view', 'img_ext_worklist', null, { count: rows.length });
    return rows.map(o => ({ ...ptlView(q, o, false), file_count: db.get("SELECT COUNT(*) AS n FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status = 'ready'", o.id).n,
      draft_by_me: !!o.draft_by && o.draft_by === q.user.id, draft_by_other: !!o.draft_by && o.draft_by !== q.user.id }))
      .sort((a, b) => (rank[a.priority] ?? 2) - (rank[b.priority] ?? 2) || (b.waiting_minutes ?? 0) - (a.waiting_minutes ?? 0) || a.id - b.id);
  });
  // Ca bác sĩ đã ký rồi bị trả: draft_by giữ nguyên bác sĩ đó; nhân viên đối tác không được viết lại / nộp
  const SIGNED_MSG = 'Bác sĩ đã ký ca này. Chỉ bác sĩ đọc phim sửa và ký lại.';
  const lastReturn = (orderId) => db.get('SELECT * FROM img_ext_returns WHERE order_id = ? ORDER BY id DESC LIMIT 1', orderId);
  const signedLocked = (o) => !!(o.draft_by && o.returned_at && lastReturn(o.id)?.report_source === 'doctor');
  // Cờ nguy kịch bị hạ 1 -> 0 ở lần nộp lại / ký lại sau khi trả ca: ghi dấu vết mức cao
  const auditCriticalDown = (q, o, nowCritical, via) => {
    if (lastReturn(o.id)?.critical === 1 && !nowCritical) q.audit('critical_downgrade', 'img_ext_order', o.id, { code: o.code, via, level: 'high' });
  };
  const draftConflict = (q, o) => {
    if (!o.draft_by || o.draft_by === q.user.id) return false;
    if (q.body.take_over !== true) q.fail(409, `Ca đang có bản nháp của ${nameOf(o.draft_by) || 'bác sĩ khác'}. Chỉ tiếp quản (take_over) khi đã trao đổi với người đó`, { draft_by_other: true });
    return true;
  };
  r.post('/api/imaging/ptl/orders/:id/report', PTL, (q) => {
    const o = ptlOrder(q, q.params.id);
    if (!OPEN.includes(o.status)) q.fail(409, 'Ca đã nộp kết quả, không sửa báo cáo');
    const f = reportFields(q, q.body);
    if (myRole(q) === 'doctor') {   // nháp của bác sĩ đọc phim: họ tên + CCHN KHÔNG nhận từ trình duyệt
      const took = draftConflict(q, o), tk = q.body.template_key == null || q.body.template_key === '' ? null : String(q.body.template_key);
      if (tk && !IMAGING_TEMPLATES.some(t => t.key === tk)) q.fail(400, 'Mẫu báo cáo không tồn tại', { field: 'template_key' });
      db.run('UPDATE img_ext_orders SET description = ?, conclusion = ?, critical = ?, critical_note = ?, report_template = ?, draft_by = ?, draft_at = ? WHERE id = ?',
        f.description, f.conclusion, f.critical, f.critical_note, tk ?? o.report_template, q.user.id, iso(), o.id);
      if (took) q.audit('report_take_over', 'img_ext_order', o.id, { code: o.code, from_user: o.draft_by, level: 'high' });
      q.audit('report_save', 'img_ext_order', o.id, { critical: f.critical, role: 'doctor' });
      return { ok: true, report_state: 'draft' };
    }
    if (o.draft_by) q.fail(409, signedLocked(o) ? SIGNED_MSG : 'Ca đang có bản nháp của bác sĩ đọc phim', { signed_by_doctor: signedLocked(o) });
    db.run('UPDATE img_ext_orders SET description = ?, conclusion = ?, radiologist_name = ?, radiologist_license = ?, critical = ?, critical_note = ? WHERE id = ?', f.description, f.conclusion, f.radiologist_name, f.radiologist_license, f.critical, f.critical_note, o.id);
    q.audit('report_save', 'img_ext_order', o.id, { critical: f.critical, role: 'staff' });
    return { ok: true, report_state: reportState(orderRow(o.id)) };
  });
  // Nộp: đẩy báo cáo vào phòng khám + cảnh báo bác sĩ chỉ định (tin nguy kịch giữ tiền tố '[NGUY KỊCH]' cho nguồn đẩy bs_critical)
  const finalize = (q, o, set) => {
    const at = nowIso(), cols = Object.keys(set);
    db.tx(() => {
      db.run(`UPDATE img_ext_orders SET status = 'submitted', submitted_at = ?, performed_at = COALESCE(performed_at, ?), ${cols.map(c => c + ' = ?').join(', ')} WHERE id = ?`, at, at, ...cols.map(c => set[c]), o.id);
      const note = set.critical && set.critical_note ? ` - Đã báo: ${set.critical_note}` : '';
      const msg = `${set.critical ? '[NGUY KỊCH] ' : ''}Đối tác ${o.partner_name} đã nộp kết quả CĐHA ${o.code}: ${o.patient_code} ${o.patient_name} - ${o.service_name}${o.mismatch ? ' (CÓ TỆP LỆCH THÔNG TIN BỆNH NHÂN, cần kiểm tra)' : ''}${note}`;
      for (const d of new Set([o.ordering_doctor_id, o.visit_doctor_id].filter(Boolean)))
        db.run('INSERT INTO clinical_alerts(kind, doctor_id, visit_service_id, patient_id, message) VALUES (?,?,?,?,?)', 'imaging_ext', d, o.visit_service_id, o.patient_id, msg);
    });
    return at;
  };
  const noUploading = (q, o) => { if (db.get("SELECT 1 AS x FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status = 'uploading'", o.id)) q.fail(409, 'Còn tệp đang tải lên, hãy chờ hoặc xóa tệp đó'); };
  r.post('/api/imaging/ptl/orders/:id/submit', PTL, (q) => {
    let o = ptlOrder(q, q.params.id);
    if (myRole(q) === 'doctor') q.fail(409, 'Bác sĩ đọc phim dùng "Ký và nộp" (/sign); nộp kết quả PDF của trung tâm do bộ phận tiếp nhận làm');
    if (!OPEN.includes(o.status)) q.fail(409, 'Ca đã nộp kết quả hoặc đã đóng');
    if (o.draft_by) q.fail(409, signedLocked(o) ? SIGNED_MSG : 'Ca đang có bản nháp của bác sĩ đọc phim, hãy để bác sĩ ký và nộp', { signed_by_doctor: signedLocked(o) });
    if (q.body.description !== undefined || q.body.conclusion !== undefined) {   // cho phép gửi báo cáo cùng lúc nộp
      const f = reportFields(q, q.body);
      db.run('UPDATE img_ext_orders SET description = ?, conclusion = ?, radiologist_name = ?, radiologist_license = ?, critical = ?, critical_note = ? WHERE id = ?', f.description, f.conclusion, f.radiologist_name, f.radiologist_license, f.critical, f.critical_note, o.id);
      o = orderRow(o.id);
    }
    for (const [k, msg] of [['description', 'Thiếu mô tả hình ảnh'], ['conclusion', 'Thiếu kết luận'], ['radiologist_name', 'Thiếu họ tên bác sĩ đọc phim'], ['radiologist_license', 'Thiếu số chứng chỉ hành nghề bác sĩ đọc phim']])
      if (!String(o[k] || '').trim()) q.fail(400, msg, { field: k });
    if (o.critical && String(o.critical_note || '').trim().length < 3) q.fail(400, 'Kết quả nguy kịch: phải ghi đã báo cho ai, lúc nào (critical_note)', { field: 'critical_note' });
    noUploading(q, o);
    if (!imgStat(o.id).pdfs) q.fail(400, 'Cần tải PDF kết quả đã ký từ hệ thống của trung tâm (loại report_pdf) trước khi nộp', { field: 'report_pdf' });
    finalize(q, o, { report_source: 'pdf', critical: o.critical, critical_note: o.critical ? o.critical_note : null });
    auditCriticalDown(q, o, o.critical, 'submit');
    q.audit('submit', 'img_ext_order', o.id, { code: o.code, critical: o.critical, source: 'pdf', ...(o.critical ? { level: 'high' } : {}) });
    return { status: 'submitted' };
  });
  // ---- Phạm vi hành nghề của bác sĩ đọc phim đối tác (Đợt 9): bảng img_reader_scopes, do quản trị nhập; 'ALL' = mọi loại ca ----
  const scopeList = (userId) => { const s = db.get('SELECT modalities FROM img_reader_scopes WHERE user_id = ?', userId); return s ? String(s.modalities).split(',').filter(Boolean) : null; };
  const scopeCheck = (userId, modality) => {
    const mods = scopeList(userId), label = MODALITIES[modality] || modality || 'này';
    if (!mods || !mods.length) return { ok: false, reason: 'Phạm vi hành nghề của bạn chưa được khai báo, chưa ký được báo cáo hình ảnh. Hãy nhờ quản trị nhập các loại ca bạn được đọc (CT, MRI, X-quang, siêu âm...)' };
    if (!mods.includes('ALL') && !mods.includes(modality)) return { ok: false, reason: `Chứng chỉ hành nghề của bạn chưa ghi phạm vi đọc ca ${label}, không ký được. Hãy nhờ quản trị kiểm tra lại phạm vi hành nghề` };
    return { ok: true };
  };
  const targetOf = (q, id) => {
    const u = db.get("SELECT id, full_name, branch_id, kind, partner_type, partner_id, partner_role, practice_license_no FROM users WHERE id = ?", Number(id));
    if (!u || u.kind !== 'partner' || u.partner_type !== 'imaging') q.fail(404, 'Không thấy tài khoản bác sĩ đối tác CĐHA');
    const region = db.get('SELECT region_id FROM branches WHERE id = ?', u.branch_id || 1)?.region_id ?? 1;
    if (!q.scope.canAdminRegion(region)) q.fail(403, 'Tài khoản này không thuộc khu vực bạn quản trị');
    return u;
  };
  r.get('/api/imaging/reader-scopes', ['admin'], (q) => db.all("SELECT id, full_name, branch_id, partner_id, practice_license_no FROM users WHERE kind = 'partner' AND partner_type = 'imaging' AND partner_role = 'doctor' ORDER BY full_name")
    .filter(u => { try { targetOf(q, u.id); return true; } catch { return false; } }).map(u => ({ ...u, modalities: scopeList(u.id) || [], note: db.get('SELECT note FROM img_reader_scopes WHERE user_id = ?', u.id)?.note ?? null })));
  r.put('/api/imaging/reader-scopes/:id', ['admin'], (q) => {
    const u = targetOf(q, q.params.id), b = q.body, mods = b.modalities;
    ctx.accounts.needGlobalAdmin(q);   // như mọi thay đổi tài khoản đối tác (Đợt 5, A2): phạm vi ký áp lên ca mọi chi nhánh
    if (u.partner_role !== 'doctor') q.fail(400, 'Chỉ nhập phạm vi cho bác sĩ đọc phim của đối tác');
    if (!Array.isArray(mods) || mods.length > 10 || mods.some(m => typeof m !== 'string' || (m !== 'ALL' && !Object.hasOwn(MODALITIES, m)))) q.fail(400, 'Phạm vi phải là danh sách loại ca hợp lệ: ALL, CT, MR, XR, US, MG, OT', { field: 'modalities' });
    const note = b.note == null ? null : String(b.note).trim().slice(0, 300) || null;
    const list = [...new Set(mods)];
    if (!list.length) db.run('DELETE FROM img_reader_scopes WHERE user_id = ?', u.id);
    else db.run('INSERT INTO img_reader_scopes(user_id, modalities, note, updated_by, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET modalities = excluded.modalities, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at', u.id, list.join(','), note, q.user.id, iso());
    q.audit('reader_scope', 'user', u.id, { modalities: list, level: 'high' });
    return { ok: true, user_id: u.id, modalities: list, note };
  });
  r.get('/api/imaging/ptl/my-scope', PTL, (q) => { ptl(q); return { modalities: scopeList(q.user.id) || [], labels: MODALITIES }; });  // Bác sĩ đọc phim KÝ và nộp: họ tên + CCHN lấy từ TÀI KHOẢN; chữ ký mô phỏng như approveImaging (modules/clinical/wave2.js)
  r.post('/api/imaging/ptl/orders/:id/sign', PTL, (q) => {
    const o = ptlOrder(q, q.params.id), b = q.body;
    if (myRole(q) !== 'doctor') q.fail(403, 'Chỉ bác sĩ đọc phim (có chứng chỉ hành nghề) được ký báo cáo');
    const me = db.get('SELECT full_name, practice_license_no FROM users WHERE id = ?', q.user.id), lic = String(me?.practice_license_no || '').trim();
    if (!lic) q.fail(409, 'Tài khoản chưa có số chứng chỉ hành nghề (CCHN), không ký được. Hãy nhờ quản trị bổ sung');
    // Hạn CCHN (users.license_expires_at hoặc giấy phép trong hồ sơ nhân sự, core/license.js): quá hạn thì không ký được
    const lc = ctx.checkLicense ? ctx.checkLicense(q.user.id) : { ok: true };
    if (!lc.ok) q.fail(409, lc.reason + '. Không ký được; hãy nhờ quản trị cập nhật', { license: 'invalid' });
    // Phạm vi hành nghề (Đợt 9): CCHN phải ghi loại ca này (CT, MRI, X-quang, siêu âm...) thì mới được ký
    const sc = scopeCheck(q.user.id, o.modality);
    if (!sc.ok) q.fail(409, sc.reason, { license: 'scope', modality: o.modality });
    if (!OPEN.includes(o.status)) q.fail(409, 'Ca đã nộp kết quả hoặc đã đóng');
    noUploading(q, o);
    const took = draftConflict(q, o);
    const f = reportFields(q, { description: b.description ?? o.description, conclusion: b.conclusion ?? o.conclusion, critical: b.critical ?? !!o.critical, critical_note: b.critical_note ?? o.critical_note });
    if (f.description.length < 5) q.fail(400, 'Thiếu mô tả hình ảnh (tối thiểu 5 ký tự)', { field: 'description' });
    if (f.conclusion.length < 3) q.fail(400, 'Thiếu kết luận (tối thiểu 3 ký tự)', { field: 'conclusion' });
    if (f.critical && f.critical_note.length < 3) q.fail(400, 'Kết quả nguy kịch: phải ghi đã báo cho ai, lúc nào (critical_note)', { field: 'critical_note' });
    if (!db.get("SELECT 1 AS x FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status = 'ready'", o.id)) q.fail(400, 'Cần có ít nhất một tệp ảnh hoặc PDF trước khi ký');
    const name = String(me.full_name || '').trim(), readAt = nowIso();
    const critNote = f.critical ? f.critical_note : null;
    // Băm v2: thêm critical_note, partner_id, read_at và sha256 của mọi tệp sẵn sàng (đã sắp xếp)
    const shas = db.all("SELECT sha256 FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status = 'ready'", o.id).map(x => x.sha256 || '').sort();
    const hash = SIG.hashV2([o.code, o.patient_code, o.partner_id, f.description, f.conclusion, f.critical, critNote ?? '', name, lic, readAt, shas]);
    const signature = SIG.mockSign(hash);
    finalize(q, o, { description: f.description, conclusion: f.conclusion, critical: f.critical, critical_note: critNote, radiologist_name: name, radiologist_license: lic,
      read_by: q.user.id, read_at: readAt, sign_hash: hash, signature, report_source: 'doctor', hash_ver: SIG.HASH_VER, draft_by: q.user.id, draft_at: iso() });
    auditCriticalDown(q, o, f.critical, 'sign');
    if (took) q.audit('report_take_over', 'img_ext_order', o.id, { code: o.code, from_user: o.draft_by, level: 'high' });
    q.audit('sign', 'img_ext_order', o.id, { code: o.code, sign_hash: hash, critical: f.critical, note: 'chữ ký mô phỏng; cần chữ ký số thật để có giá trị pháp lý', ...(f.critical ? { level: 'high' } : {}) });
    return { status: 'submitted', sign_hash: hash, signature, read_at: readAt, signature_mode: 'mock' };
  });  r.get('/api/imaging/ptl/stats', PTL, (q) => {
    const pid = ptl(q), month = q.query.month ?? nowIso().slice(0, 7);
    if (!isMonth(month)) q.fail(400, 'Tháng không hợp lệ (YYYY-MM)', { field: 'month' });
    const rows = db.all("SELECT code, status, modality, body_part, partner_cost, submitted_at, accepted_at FROM img_ext_orders WHERE partner_id = ? AND status IN ('submitted','completed') AND substr(submitted_at, 1, 7) = ? ORDER BY submitted_at, id", pid, month);
    const count = (st) => db.get('SELECT COUNT(*) AS n FROM img_ext_orders WHERE partner_id = ? AND status = ?', pid, st).n;
    const by = {}; for (const x of rows) by[x.modality] = (by[x.modality] || 0) + 1;
    return { month, submitted: rows.length, completed: rows.filter(x => x.status === 'completed').length, amount: rows.reduce((s, x) => s + x.partner_cost, 0),
      amount_accepted: rows.filter(x => x.status === 'completed').reduce((s, x) => s + x.partner_cost, 0), by_modality: by,
      open: { sent: count('sent'), scheduled: count('scheduled'), in_progress: count('in_progress') }, rows };
  });

  // ---------- phía phòng khám ----------
  const loadOrder = (q, id) => {
    const o = orderRow(id);
    if (!o) q.fail(404, 'Không thấy ca chụp');
    if (q.scope && !q.scope.has(o.branch_id, 'patients')) q.fail(403, 'Ca thuộc khu vực ngoài phạm vi của bạn');
    return o;
  };
  // Xem ảnh/báo cáo: bác sĩ chỉ định, bác sĩ của lượt khám, bác sĩ có phạm vi 'records' của chi nhánh; KTV cùng chi nhánh.
  const canView = (q, o) => {
    if (q.user.kind === 'partner') return false;
    const roles = q.user.roles || [];
    if (roles.includes('doctor') && (o.ordering_doctor_id === q.user.id || o.visit_doctor_id === q.user.id || q.scope.has(o.branch_id, 'records'))) return true;
    return roles.includes('technician') && Number(q.user.branch_id || 1) === Number(o.branch_id || 1);
  };
  const needView = (q, o) => { if (!canView(q, o)) q.fail(403, 'Bạn không có quyền xem ảnh và báo cáo của ca này'); };
  const staffView = (q, o) => {
    const v = canView(q, o), out = { id: o.id, code: o.code, status: o.status, status_label: STATUS_VI[o.status], visit_service_id: o.visit_service_id, visit_id: o.visit_id, visit_code: o.visit_code, branch_id: o.branch_id,
      patient_id: o.patient_id, patient_name: o.patient_name, patient_code: o.patient_code, service_name: o.service_name, partner_id: o.partner_id, partner_name: o.partner_name, modality: o.modality, body_part: o.body_part,
      contrast: !!o.contrast, priority: o.priority, note: o.note, scheduled_at: o.scheduled_at, performed_at: o.performed_at, submitted_at: o.submitted_at, accepted_at: o.accepted_at, cancel_reason: o.cancel_reason,
      partner_cost: o.partner_cost, price: o.price, mismatch: !!o.mismatch, mismatch_ack: !!o.mismatch_ack_at, critical: !!o.critical, consent_at: o.consent_at, ordering_doctor_name: o.ordering_doctor_name, created_at: o.created_at, can_view: v,
      can_accept: v && o.status === 'submitted', can_return: v && o.status === 'submitted' && ['doctor', 'technician'].some(x => (q.user.roles || []).includes(x)),
      read_by_name: nameOf(o.read_by), signed: o.report_source === 'doctor', report_source: o.report_source ?? (['submitted', 'completed'].includes(o.status) ? 'pdf' : null), returned_at: o.returned_at, return_reason: o.return_reason };
    if (v) Object.assign(out, { sign_hash: o.sign_hash, signature: o.signature, signature_mode: o.signature ? 'mock' : null, read_at: o.read_at, critical_note: o.critical_note, clinical_info: o.clinical_info, safety_note: o.safety_note, description: o.description, conclusion: o.conclusion, radiologist_name: o.radiologist_name, radiologist_license: o.radiologist_license,
      files: filesOf(o.id).map(fileMeta) });
    return out;
  };
  r.get('/api/imaging/partners', STAFF.concat('accountant'), () => db.all("SELECT id, code, name, address, phone FROM ph_partners WHERE active = 1 AND (',' || types || ',') LIKE '%,imaging,%' ORDER BY name"));
  r.get('/api/imaging/config', STAFF.concat('accountant'), (q) => ({ modalities: MODALITIES, priorities: PRIORITIES, consent_version: CONSENT_VERSION, consent_text: CONSENT_TEXT, retention_years: legalOf(q).retention_years }));
  r.get('/api/imaging/candidates', STAFF, (q) => {
    const sc = q.scope.sql('v.branch_id', 'patients');
    return db.all(`SELECT vs.id AS visit_service_id, vs.visit_id, vs.created_at, vs.unit_price, s.name AS service_name, s.code AS service_code, v.code AS visit_code, v.branch_id, p.code AS patient_code, p.full_name AS patient_name
      FROM visit_services vs JOIN services s ON s.id = vs.service_id AND s.category = 'imaging' JOIN visits v ON v.id = vs.visit_id JOIN patients p ON p.id = v.patient_id
      WHERE vs.status = 'ordered' AND ${sc.sql} AND NOT EXISTS (SELECT 1 FROM img_ext_orders o WHERE o.visit_service_id = vs.id AND o.status <> 'cancelled') ORDER BY vs.id DESC LIMIT 200`, ...sc.params)
      .map(x => ({ ...x, modality: guessModality(x.service_name) }));
  });
  r.get('/api/imaging/orders', STAFF, (q) => {
    const sc = q.scope.sql('o.branch_id', 'patients'), { status, partner_id, q: s } = q.query, k = String(s || '').trim().toLowerCase();
    if (status && !STATUS_VI[status]) q.fail(400, 'Trạng thái không hợp lệ');
    const rows = db.all(ORDER_SQL + ` WHERE ${sc.sql} AND (? IS NULL OR o.status = ?) AND (? IS NULL OR o.partner_id = ?) ORDER BY o.id DESC LIMIT 300`, ...sc.params, status ?? null, status ?? null, partner_id ?? null, partner_id ?? null)
      .filter(o => !k || o.code.toLowerCase().includes(k) || String(o.patient_name).toLowerCase().includes(k) || String(o.patient_code).toLowerCase().includes(k));
    q.audit('view', 'img_ext_orders', null, { count: rows.length });
    return rows.map(o => ({ ...staffView(q, o), files: undefined, file_count: db.get("SELECT COUNT(*) AS n FROM img_ext_files WHERE order_id = ? AND deleted_at IS NULL AND status = 'ready'", o.id).n }));
  });
  r.post('/api/imaging/orders', STAFF, (q) => {
    const b = q.body;
    const vs = db.get(`SELECT vs.id, vs.visit_id, vs.status, vs.unit_price, vs.ordered_by, s.name AS service_name, s.category, v.patient_id, COALESCE(v.branch_id, 1) AS branch_id, v.doctor_id AS visit_doctor_id
      FROM visit_services vs JOIN services s ON s.id = vs.service_id JOIN visits v ON v.id = vs.visit_id WHERE vs.id = ?`, Number(b.visit_service_id));
    if (!vs) q.fail(404, 'Không thấy chỉ định', { field: 'visit_service_id' });
    if (!q.scope.has(vs.branch_id, 'patients')) q.fail(403, 'Chỉ định thuộc khu vực ngoài phạm vi của bạn');
    if (vs.category !== 'imaging') q.fail(400, 'Chỉ gửi đối tác với dịch vụ chẩn đoán hình ảnh', { field: 'visit_service_id' });
    if (vs.status !== 'ordered') q.fail(409, 'Chỉ định đã có kết quả hoặc đã hủy');
    if (db.get("SELECT 1 AS x FROM img_ext_orders WHERE visit_service_id = ? AND status <> 'cancelled'", vs.id)) q.fail(409, 'Chỉ định này đã được gửi đối tác');
    if (b.consent !== true) q.fail(400, 'Cần ghi nhận bệnh nhân đồng ý gửi thông tin cho đối tác chẩn đoán hình ảnh (consent: true)', { field: 'consent' });
    const partner = db.get('SELECT * FROM ph_partners WHERE id = ?', Number(b.partner_id));
    if (!partner || !partner.types.split(',').includes('imaging')) q.fail(400, 'Đối tác phải thuộc loại chẩn đoán hình ảnh', { field: 'partner_id' });
    if (!partner.active) q.fail(409, 'Đối tác đã ngừng hợp tác', { field: 'partner_id' });
    const modality = b.modality ?? guessModality(vs.service_name), priority = b.priority ?? 'routine';
    if (!MODALITIES[modality]) q.fail(400, 'Loại chụp không hợp lệ', { field: 'modality' });
    if (!PRIORITIES[priority]) q.fail(400, 'Mức ưu tiên không hợp lệ', { field: 'priority' });
    const cost = b.partner_cost ?? 0, price = b.price ?? vs.unit_price;
    if (!Number.isInteger(cost) || cost < 0 || !Number.isInteger(price) || price < 0) q.fail(400, 'Giá đối tác và giá bán phải là số nguyên >= 0');
    const txt = (k, max) => { const v = b[k] == null ? null : String(b[k]).trim() || null; if (v && v.length > max) q.fail(400, `Quá dài (tối đa ${max} ký tự)`, { field: k }); return v; };
    const doctor = vs.ordered_by ?? (q.user.roles.includes('doctor') ? q.user.id : null);
    let code; do code = randCode(); while (db.get('SELECT 1 AS x FROM img_ext_orders WHERE code = ?', code));
    return db.tx(() => {
      const id = db.run(`INSERT INTO img_ext_orders(code, visit_service_id, patient_id, visit_id, branch_id, partner_id, modality, body_part, contrast, priority, note, clinical_info, safety_note, consent_at, consent_by, consent_version, consent_note,
        partner_cost, price, ordering_doctor_id, visit_doctor_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, vs.id, vs.patient_id, vs.visit_id, vs.branch_id, partner.id, modality, txt('body_part', 100), +!!b.contrast, priority,
      txt('note', 500), txt('clinical_info', 500), txt('safety_note', 300), new Date().toISOString(), q.user.id, CONSENT_VERSION, txt('consent_note', 300), cost, price, doctor, vs.visit_doctor_id ?? null, q.user.id).id;
      q.audit('create', 'img_ext_order', id, { code, patient_id: vs.patient_id, partner_id: partner.id, consent: CONSENT_VERSION });
      q.audit('consent', 'patient_record', vs.patient_id, { purpose: 'imaging_partner', partner_id: partner.id, order: code, version: CONSENT_VERSION });
      return { id, code };
    });
  });
  r.get('/api/imaging/orders/:id', STAFF, (q) => {
    const o = loadOrder(q, q.params.id);
    q.audit('view', 'img_ext_order', o.id, { code: o.code, patient_id: o.patient_id });
    return staffView(q, o);
  });
  r.post('/api/imaging/orders/:id/cancel', STAFF, (q) => {
    const o = loadOrder(q, q.params.id);
    if (!OPEN.includes(o.status)) q.fail(409, 'Chỉ hủy được ca chưa nộp kết quả');
    const reason = String(q.body.reason || '').trim();
    if (!reason) q.fail(400, 'Phải có lý do hủy', { field: 'reason' });
    db.run("UPDATE img_ext_orders SET status = 'cancelled', cancel_reason = ?, cancelled_at = ? WHERE id = ?", reason.slice(0, 300), nowIso(), o.id);
    q.audit('cancel', 'img_ext_order', o.id, { reason }); return { status: 'cancelled' };
  });
  // Phòng khám trả ca đã nộp về đối tác sửa: ca -> in_progress, báo cáo thành nháp (giữ nội dung, bỏ chữ ký), ghi lý do + nhật ký
  r.post('/api/imaging/orders/:id/return', ['doctor', 'technician'], (q) => {
    const o = loadOrder(q, q.params.id); needView(q, o);
    if (o.status !== 'submitted') q.fail(409, o.status === 'completed' ? 'Ca đã nhận kết quả, không trả về được' : 'Chỉ trả về được ca đối tác đã nộp kết quả');
    const reason = String(q.body.reason ?? '').trim();
    if (reason.length < 5) q.fail(400, 'Phải có lý do trả về (tối thiểu 5 ký tự)', { field: 'reason' });
    if (reason.length > 500) q.fail(400, 'Lý do quá dài (tối đa 500 ký tự)', { field: 'reason' });
    const at = new Date().toISOString();
    // Ca bác sĩ đã ký: giữ bác sĩ đó làm chủ bản nháp (nhân viên đối tác không viết lại được); ca PDF: bỏ chủ nháp để nhân viên nộp lại PDF
    const keepDoctor = o.report_source === 'doctor' && o.read_by ? o.read_by : null, notify = o.ordering_doctor_id ?? o.visit_doctor_id;
    db.tx(() => {
      db.run(`UPDATE img_ext_orders SET status = 'in_progress', submitted_at = NULL, read_by = NULL, read_at = NULL, sign_hash = NULL, signature = NULL, report_source = NULL, hash_ver = NULL, draft_by = ?, draft_at = ?,
        returned_at = ?, return_reason = ?, returned_by = ? WHERE id = ?`, keepDoctor, null, at, reason, q.user.id, o.id);
      db.run(`INSERT INTO img_ext_returns(order_id, reason, returned_by, prev_hash, description, conclusion, critical, critical_note, radiologist_name, radiologist_license, signature, sign_hash, read_by, read_at, report_source, hash_ver)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, o.id, reason, q.user.id, o.sign_hash ?? null, o.description ?? null, o.conclusion ?? null, o.critical ? 1 : 0, o.critical_note ?? null, o.radiologist_name ?? null,
      o.radiologist_license ?? null, o.signature ?? null, o.sign_hash ?? null, o.read_by ?? null, o.read_at ?? null, o.report_source ?? null, o.hash_ver ?? null);
      // Ca nguy kịch bị trả: báo người chỉ định (nếu không phải người trả); thông điệp trung tính, không dùng tiền tố nguy kịch
      if (o.critical && notify && notify !== q.user.id)
        db.run('INSERT INTO clinical_alerts(kind, doctor_id, visit_service_id, patient_id, message) VALUES (?,?,?,?,?)', 'imaging_return', notify, o.visit_service_id, o.patient_id,
          `Ca CĐHA ${o.code} (${o.patient_code} ${o.patient_name}, ${o.service_name}) đã được trả về đối tác để sửa báo cáo. Lý do: ${reason}. Hãy theo dõi kết quả nộp lại.`);
    });
    q.audit('return', 'img_ext_order', o.id, { code: o.code, reason, prev_hash: o.sign_hash ?? null, prev_source: o.report_source ?? null, critical: o.critical ? 1 : 0, level: 'high' });
    return { status: 'in_progress', returned_at: at };
  });  r.get('/api/imaging/orders/:id/slip', STAFF, (q) => {
    const o = loadOrder(q, q.params.id), br = db.get('SELECT name, address, phone FROM branches WHERE id = ?', o.branch_id) || {};
    q.audit('print', 'img_ext_order', o.id, { code: o.code });
    const qr = QR.svg(`CDHA:${o.code}`, 4);
    const html = `<h3>${esc(br.name)}</h3><p>${esc(br.address)} ${esc(br.phone)}</p><h2 style="text-align:center">PHIẾU HẸN CHỤP CĐHA</h2>
<div style="display:flex;gap:16px;align-items:center"><div style="width:120px">${qr}</div><div><p>Mã ca: <b style="font-size:18px">${esc(o.code)}</b></p><p>Mức ưu tiên: ${esc(PRIORITIES[o.priority])}</p></div></div>
<table><tr><th>Người bệnh</th><td>${esc(o.patient_name)} (${esc(o.patient_code)}) · ${esc(o.patient_dob || '')}</td></tr><tr><th>Dịch vụ</th><td>${esc(o.service_name)}</td></tr>
<tr><th>Loại chụp</th><td>${esc(MODALITIES[o.modality])}${o.body_part ? ' · ' + esc(o.body_part) : ''}${o.contrast ? ' · CÓ cản quang' : ''}</td></tr>
<tr><th>Nơi chụp</th><td>${esc(o.partner_name)}<br>${esc(o.partner_address || '')} ${esc(o.partner_phone || '')}</td></tr>
<tr><th>Hẹn lúc</th><td>${o.scheduled_at ? esc(o.scheduled_at.replace('T', ' ')) : 'Liên hệ đối tác để hẹn giờ'}</td></tr>${o.safety_note ? `<tr><th>Lưu ý an toàn</th><td>${esc(o.safety_note)}</td></tr>` : ''}</table>
<p>Mang theo phiếu này và giấy tờ tùy thân. Đưa mã ca cho nhân viên đối tác.</p>`;
    return { title: `Phiếu hẹn chụp ${o.code}`, html };
  });
  r.get('/api/imaging/orders/:id/series', STAFF, (q) => {
    const o = loadOrder(q, q.params.id); needView(q, o);
    q.audit('view', 'img_ext_images', o.id, { code: o.code, patient_id: o.patient_id, via: 'staff' });
    return { order: staffView(q, o), series: seriesOf(o), report: { description: o.description, conclusion: o.conclusion, radiologist_name: o.radiologist_name, radiologist_license: o.radiologist_license, critical: !!o.critical, critical_note: o.critical_note, read_by_name: nameOf(o.read_by), read_at: o.read_at, sign_hash: o.sign_hash, report_source: o.report_source }, report_pdf: pdfOf(o) };
  });
  r.get('/api/imaging/files/:id/download', STAFF, (q) => {
    const f = db.get('SELECT * FROM img_ext_files WHERE id = ? AND deleted_at IS NULL', Number(q.params.id));
    const o = f && loadOrder(q, f.order_id);
    if (!f) q.fail(404, 'Không thấy tệp');
    needView(q, o);
    if (f.status !== 'ready') q.fail(409, 'Tệp chưa sẵn sàng');
    q.audit('download', 'img_ext_file', f.id, { order: o.code, patient_id: o.patient_id, via: 'staff' });
    return q.file(readFile(f), f.mime || 'application/octet-stream', f.name);
  });
  // Nhận kết quả: ca -> completed, chỉ định -> done kèm tóm tắt kết luận, liên kết vào clinical_imaging_studies loại 'partner'
  r.post('/api/imaging/orders/:id/accept', ['doctor', 'technician'], (q) => {
    const o = loadOrder(q, q.params.id); needView(q, o);
    if (o.status !== 'submitted') q.fail(409, 'Chỉ nhận kết quả của ca đối tác đã nộp');
    if (o.mismatch && q.body.confirm_mismatch !== true) q.fail(409, 'Có tệp lệch họ tên/ngày sinh so với hồ sơ bệnh nhân. Hãy kiểm tra rồi xác nhận (confirm_mismatch: true) để nhận kết quả.', { need_confirm: true });
    // B-12: PDF do nhân viên đối tác nộp, tên và CCHN người ký do họ gõ, phần mềm không xác thực chữ ký: phòng khám phải xác nhận đã đối chiếu trên tệp.
    const pdfSource = o.report_source !== 'doctor';   // 'pdf' hoặc bản ghi cũ chưa có nguồn
    if (pdfSource && q.body.confirm_pdf_signer !== true) q.fail(409, PDF_UNVERIFIED_MSG + ' Hãy mở tệp PDF, kiểm tên và số chứng chỉ hành nghề của người ký rồi xác nhận (confirm_pdf_signer: true) để nhận kết quả.', { need_confirm_pdf: true });
    const at = nowIso(), first = filesOf(o.id).find(x => x.study_uid);
    db.tx(() => {
      db.run("UPDATE img_ext_orders SET status = 'completed', accepted_at = ?, accepted_by = ?, mismatch_ack_by = ?, mismatch_ack_at = ? WHERE id = ?", at, q.user.id, o.mismatch ? q.user.id : null, o.mismatch ? at : null, o.id);
      db.run("UPDATE visit_services SET status = 'done', result = ?, result_at = ? WHERE id = ? AND status = 'ordered'", `CĐHA đối tác ${o.partner_name}: ${String(o.conclusion || '').slice(0, 400)}`, at, o.visit_service_id);
      db.run("INSERT INTO clinical_imaging_studies(visit_service_id, kind, study_uid, accession, modality, linked_by) VALUES (?,?,?,?,?,?)", o.visit_service_id, 'partner', first?.study_uid ?? null, o.code, o.modality, q.user.id);
      ctx.services.completions?.completeService(q, {
        visit_service_id: o.visit_service_id, source_type: 'partner_accept', source_id: o.id,
        transition: 'partner_accept', actor_user_id: q.user.id, occurred_at: at, external: true, credits: [],
      });
    });
    q.audit('accept', 'img_ext_order', o.id, { code: o.code, mismatch_confirmed: !!o.mismatch, ...(pdfSource ? { pdf_signer_confirmed: true, radiologist_name: o.radiologist_name, radiologist_license: o.radiologist_license } : {}), ...(o.mismatch ? { level: 'high' } : {}) });
    return { status: 'completed' };
  });
  r.get('/api/imaging/reconcile', FIN, (q) => {
    const { partner_id, from, to } = q.query;
    if (!partner_id || !isDate(from) || !isDate(to)) q.fail(400, 'Cần partner_id, from, to (YYYY-MM-DD)');
    const sc = q.scope.sql('o.branch_id', 'reports');
    const rows = db.all(`SELECT o.id, o.code, o.status, o.modality, o.body_part, o.partner_cost, o.price, o.submitted_at, o.accepted_at, o.mismatch, p.code AS patient_code FROM img_ext_orders o JOIN patients p ON p.id = o.patient_id
      WHERE o.partner_id = ? AND o.status IN ('submitted','completed') AND substr(o.submitted_at,1,10) >= ? AND substr(o.submitted_at,1,10) <= ? AND ${sc.sql} ORDER BY o.submitted_at, o.id`, Number(partner_id), from, to, ...sc.params);
    const by = {}; for (const x of rows) by[x.modality] = (by[x.modality] || 0) + 1;
    q.audit('view', 'img_ext_reconcile', null, { partner_id: Number(partner_id), from, to });
    return { rows, cases: rows.length, accepted: rows.filter(x => x.status === 'completed').length, not_accepted: rows.filter(x => x.status === 'submitted').length, mismatches: rows.filter(x => x.mismatch).length,
      total_cost: rows.reduce((s, x) => s + x.partner_cost, 0), total_cost_accepted: rows.filter(x => x.status === 'completed').reduce((s, x) => s + x.partner_cost, 0), total_price: rows.reduce((s, x) => s + x.price, 0), by_modality: by };
  });

  // ---------- dịch vụ cho module khác (HS, app bệnh nhân, trang CĐHA của bác sĩ) ----------
  const ids = (a) => [...new Set([].concat(a ?? []).map(Number).filter(Number.isInteger))];
  ctx.services.imagingExt = {
    resultsForPatient: ({ patientIds } = {}) => {
      const pids = ids(patientIds);
      if (!pids.length) return [];
      return db.all(ORDER_SQL + ` WHERE o.status = 'completed' AND o.patient_id IN (${pids.map(() => '?').join(',')}) ORDER BY o.accepted_at DESC, o.id DESC LIMIT 200`, ...pids).map(o => ({
        id: o.id, code: o.code, modality: o.modality, body_part: o.body_part, partner_name: o.partner_name, performed_at: o.performed_at, submitted_at: o.submitted_at, completed_at: o.accepted_at,
        findings: o.description, conclusion: o.conclusion, radiologist_name: o.radiologist_name, critical: o.critical, visit_id: o.visit_id, visit_code: o.visit_code, report_pdf_file_id: pdfOf(o)?.id ?? null,
        series: seriesOf(o).map(s => ({ ...s, files: s.files.map(({ id, name, instance_no, kind }) => ({ id, name, instance_no, kind })) })) }));
    },
    fileForPatient: ({ patientIds, fileId } = {}) => {
      const pids = ids(patientIds), f = db.get("SELECT f.*, o.patient_id, o.status AS order_status FROM img_ext_files f JOIN img_ext_orders o ON o.id = f.order_id WHERE f.id = ? AND f.status = 'ready' AND f.deleted_at IS NULL", Number(fileId));
      if (!f || f.order_status !== 'completed' || !pids.includes(f.patient_id)) return null;
      return { buffer: readFile(f), mime: f.mime || 'application/octet-stream', name: f.name };
    },
    studiesFor: (visitServiceId) => db.all(ORDER_SQL + " WHERE o.visit_service_id = ? AND o.status <> 'cancelled' ORDER BY o.id", Number(visitServiceId)).map(o => ({
      ext_order_id: o.id, code: o.code, modality: o.modality, partner_name: o.partner_name, status: o.status, series: seriesOf(o) })),
  };
}

module.exports = {
  name: 'imaging',
  migrate,
  routes,
  menu: [
    { key: 'img_orders', label: 'CĐHA gửi đối tác', roles: ['doctor', 'technician', 'receptionist', 'nurse', 'manager', 'accountant'], icon: 'scan', group: 'clinical', order: 60 },
    { key: 'img_ptl_orders', label: 'Ca chụp', roles: ['partner'], partner_types: ['imaging'], icon: 'scan', group: 'partner', order: 10 },
    { key: 'img_ptl_stats', label: 'Đối soát ca chụp', roles: ['partner'], partner_types: ['imaging'], icon: 'chart', group: 'partner', order: 20 },
  ],
};
