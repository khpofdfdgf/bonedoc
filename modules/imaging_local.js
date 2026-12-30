// Thư viện Hình ảnh y khoa nội bộ: ảnh JPG/PNG/DICOM gắn trực tiếp bệnh nhân, không đi qua ca đối tác.
// Bảng tiền tố img_lib_. Không dùng bảng img_ext_*, clinical_*, tài chính. Xem docs/modules/imaging-local.md.
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const dicom = require('./imaging/dicom');

const PART_SIZE = 1024 * 1024;                  // phần tải lên tối đa 1 MiB thô, giống luồng ảnh hiện có
const MAX_FILE_BYTES = 100 * 1048576;           // 100 MB/tệp
const MAX_STUDY_BYTES = 512 * 1048576;          // 512 MB/study
const MAX_PIXELS = 100e6;                       // cùng trần với trình xem hiện có
const READ_ROLES = ['owner', 'manager', 'doctor', 'nurse', 'technician']; // ktv = technician
const DELETE_ROLES = ['owner', 'manager'];
const ADMIN_SCOPE_ROLES = ['owner', 'manager'];
const MODALITIES = new Set(['CT', 'MR', 'XR', 'US', 'MG', 'OT']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png']);
const nowIso = () => new Date().toISOString();
const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
};
const cleanText = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
const clip = (v, n) => cleanText(v).slice(0, n);
const num = (v) => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v))) ? Number(v) : null;
// Cắt path và ký tự có thể thành mã HTML/tên tệp Windows; MIME vẫn do server suy ra từ magic bytes.
const safeName = (v) => clip(v, 200).replace(/[\\/:*?"<>|&']/g, '_');
const extOf = (name) => /\.[^.]+$/.exec(name)?.[0].toLowerCase() || '';
const isPositiveInt = (n) => Number.isInteger(n) && n > 0;
const limitOf = (v, fallback, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 ? Math.min(max, n) : fallback; };
const B32 = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randCode = () => 'HA-' + Array.from(crypto.randomBytes(9), (b) => B32[b % B32.length]).join('');

// Kiểm phần dữ liệu điểm ảnh: readHeader chỉ đọc tiêu đề và dừng trước (7FE0,0010), nên một tệp bị cắt
// ở phần pixel vẫn có thể có đủ metadata. Hàm này đi tiếp đến Pixel Data và kiểm độ dài thật.
const DICOM_UNDEF = 0xFFFFFFFF;
const DICOM_LONG_VR = new Set(['OB', 'OW', 'OF', 'OD', 'OL', 'OV', 'SQ', 'UT', 'UN', 'UC', 'UR']);
const TS_IMPLICIT_LE = '1.2.840.10008.1.2', TS_EXPLICIT_BE = '1.2.840.10008.1.2.2', TS_DEFLATED = '1.2.840.10008.1.2.1.99';
function dicomEl(b, off, explicit, le) {
  if (off + 8 > b.length) return null;
  const R16 = le ? (o) => b.readUInt16LE(o) : (o) => b.readUInt16BE(o);
  const R32 = le ? (o) => b.readUInt32LE(o) : (o) => b.readUInt32BE(o);
  const group = R16(off), elem = R16(off + 2), delim = group === 0xFFFE;
  let vr = null, len, vOff;
  if (explicit && !delim) {
    vr = b.toString('latin1', off + 4, off + 6);
    if (!/^[A-Z]{2}$/.test(vr)) return null;
    if (DICOM_LONG_VR.has(vr)) { if (off + 12 > b.length) return null; len = R32(off + 8); vOff = off + 12; }
    else { len = R16(off + 6); vOff = off + 8; }
  } else { len = R32(off + 4); vOff = off + 8; }
  return { group, elem, vr, len, vOff };
}
function skipDicomUndefined(b, off, explicit, le, depth = 0) {
  if (depth > 8) return -1;
  for (;;) {
    const e = dicomEl(b, off, false, le);
    if (!e) return -1;
    if (e.group === 0xFFFE && e.elem === 0xE0DD) return e.vOff;
    if (e.group !== 0xFFFE || e.elem !== 0xE000) return -1;
    if (e.len !== DICOM_UNDEF) {
      if (e.vOff + e.len > b.length) return -1;
      off = e.vOff + e.len;
      continue;
    }
    off = e.vOff;
    for (;;) {
      const x = dicomEl(b, off, explicit, le);
      if (!x) return -1;
      if (x.group === 0xFFFE && x.elem === 0xE00D) { off = x.vOff; break; }
      if (x.len === DICOM_UNDEF) { off = skipDicomUndefined(b, x.vOff, explicit, le, depth + 1); if (off < 0) return -1; }
      else { if (x.vOff + x.len > b.length) return -1; off = x.vOff + x.len; }
    }
  }
}
// -> { ok: true } nếu có Pixel Data đầy đủ; { ok: false } nếu thiếu/cụt/không đọc được.
function checkDicomPixels(buf, h) {
  let b = buf, off = 132;
  while (off + 8 <= b.length) {
    const e = dicomEl(b, off, true, true);
    if (!e || e.group !== 0x0002) break;
    if (e.vOff + e.len > b.length) return { ok: false };
    off = e.vOff + e.len;
  }
  const ts = h?.transfer_syntax;
  let explicit = true, le = true;
  if (ts === TS_DEFLATED) {
    try { b = zlib.inflateRawSync(buf.subarray(off), { maxOutputLength: MAX_STUDY_BYTES }); }
    catch { return { ok: false }; }
    off = 0;
  } else {
    le = ts !== TS_EXPLICIT_BE;
    explicit = ts !== TS_IMPLICIT_LE;
  }
  const tags = {};
  for (let n = 0; n < 100000 && off + 8 <= b.length; n++) {
    const e = dicomEl(b, off, explicit, le);
    if (!e) return { ok: false };
    if (e.len !== DICOM_UNDEF && e.vOff + e.len > b.length) return { ok: false };
    if (e.group === 0x7FE0 && e.elem === 0x0010) {
      if (e.len === DICOM_UNDEF) {
        // Pixel Data đóng gói (RLE/JPEG...): duyệt item và bắt buộc có Sequence Delimitation Item.
        let p = e.vOff;
        for (;;) {
          const it = dicomEl(b, p, false, le);
          if (!it || it.group !== 0xFFFE) return { ok: false };
          if (it.elem === 0xE0DD) return it.len === 0 ? { ok: true } : { ok: false };
          if (it.elem !== 0xE000 || it.len === DICOM_UNDEF || it.vOff + it.len > b.length) return { ok: false };
          p = it.vOff + it.len;
        }
      }
      if (!e.len || e.vOff + e.len > b.length) return { ok: false };
      const frames = Math.max(1, tags.frames || 1), samples = Math.max(1, tags.samples || 1);
      if (tags.rows && tags.cols && tags.bits) {
        let expected = Math.ceil(tags.rows * tags.cols * frames * samples * tags.bits / 8);
        if (expected % 2) expected++;
        if (e.len < expected) return { ok: false };
      }
      return { ok: true };
    }
    if (e.group === 0x0028 && e.len === 2) {
      const v = le ? b.readUInt16LE(e.vOff) : b.readUInt16BE(e.vOff);
      if (e.elem === 0x0002) tags.samples = v;
      else if (e.elem === 0x0010) tags.rows = v;
      else if (e.elem === 0x0011) tags.cols = v;
      else if (e.elem === 0x0100) tags.bits = v;
    } else if (e.group === 0x0028 && e.elem === 0x0008) {
      tags.frames = parseInt(b.toString('latin1', e.vOff, e.vOff + e.len), 10) || 1;
    }
    if (e.len === DICOM_UNDEF) {
      off = skipDicomUndefined(b, e.vOff, explicit, le);
      if (off < 0) return { ok: false };
    } else {
      if (e.vOff + e.len > b.length) return { ok: false };
      off = e.vOff + e.len;
    }
  }
  return { ok: false };
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS img_lib_studies(
      id INTEGER PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      branch_id INTEGER NOT NULL DEFAULT 1 REFERENCES branches(id),
      modality TEXT NOT NULL DEFAULT 'OT',
      body_part TEXT,
      study_date TEXT,
      note TEXT,
      study_uid TEXT,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      deleted_at TEXT,
      delete_reason TEXT);
    CREATE INDEX IF NOT EXISTS ix_img_lib_studies_patient ON img_lib_studies(patient_id, deleted_at);
    CREATE INDEX IF NOT EXISTS ix_img_lib_studies_branch ON img_lib_studies(branch_id, deleted_at, id);
    CREATE TABLE IF NOT EXISTS img_lib_files(
      id INTEGER PRIMARY KEY,
      study_id INTEGER NOT NULL REFERENCES img_lib_studies(id),
      kind TEXT NOT NULL CHECK(kind IN ('dicom','image')),
      name TEXT NOT NULL,
      mime TEXT,
      size INTEGER NOT NULL,
      parts INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'uploading' CHECK(status IN ('uploading','ready','rejected')),
      sha256 TEXT,
      study_uid TEXT,
      series_uid TEXT,
      sop_uid TEXT,
      instance_no INTEGER,
      series_desc TEXT,
      modality TEXT,
      frames INTEGER NOT NULL DEFAULT 1,
      patient_match TEXT NOT NULL DEFAULT 'unknown' CHECK(patient_match IN ('ok','mismatch','unknown')),
      client_key TEXT,
      uploaded_by INTEGER REFERENCES users(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      deleted_at TEXT,
      delete_reason TEXT,
      reject_reason TEXT);
    CREATE INDEX IF NOT EXISTS ix_img_lib_files_study ON img_lib_files(study_id, deleted_at, status);
    CREATE INDEX IF NOT EXISTS ix_img_lib_files_series ON img_lib_files(study_id, study_uid, series_uid, instance_no);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_img_lib_files_client_key ON img_lib_files(study_id, client_key) WHERE client_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS img_lib_file_parts(
      file_id INTEGER NOT NULL REFERENCES img_lib_files(id),
      n INTEGER NOT NULL,
      data BLOB NOT NULL,                                  -- ctx.crypto.encryptBuffer(phần)
      PRIMARY KEY(file_id, n));
  `);
}

function routes(r, ctx) {
  const { db } = ctx;
  const hasAny = (q, roles) => (q.user.roles || []).some((x) => roles.includes(x));
  const hasAdminScope = (q) => hasAny(q, ADMIN_SCOPE_ROLES);

  // Phạm vi chi nhánh/chăm sóc:
// - owner/manager: phạm vi bệnh nhân (quản trị khu vực).
// - doctor/nurse/technician: giao của phạm vi bệnh nhân và bệnh án; trong khu vực nhà chỉ đúng chi nhánh của mình,
//   còn khu vực được liên kết/chia sẻ thì theo phạm vi đã cấp.
const clinicalBranches = (q) => {
    const homeRegion = q.scope.home(), homeBranch = Number(q.user.branch_id) || 1;
    const records = new Set(q.scope.branches('records'));
    return q.scope.branches('patients').filter((b) => records.has(b)
      && (q.scope.regionOfBranch(b) !== homeRegion || b === homeBranch));
  };
  const inBranchScope = (q, branchId) => {
    const b = Number(branchId) || 1;
    if (hasAdminScope(q)) return q.scope.has(b, 'patients');
    return clinicalBranches(q).includes(b);
  };
  const scopeSql = (q, col) => {
    if (!/^[A-Za-z_][\w.]*$/.test(col)) throw new Error('Tên cột không hợp lệ');
    if (hasAdminScope(q)) return q.scope.sql(col, 'patients');
    const allowed = clinicalBranches(q);
    return allowed.length
      ? { sql: `COALESCE(${col}, 1) IN (${allowed.map(() => '?').join(',')})`, params: allowed }
      : { sql: '0=1', params: [] };
  };

  const patientOf = (q, id) => {
    if (!isPositiveInt(num(id))) q.fail(404, 'Không thấy bệnh nhân', { field: 'patient_id' });
    const p = db.get('SELECT id, code, full_name, dob, gender, branch_id FROM patients WHERE id = ? AND deleted_at IS NULL AND merged_into IS NULL', Number(id));
    if (!p) q.fail(404, 'Không thấy bệnh nhân', { field: 'patient_id' });
    if (!inBranchScope(q, p.branch_id)) q.fail(403, 'Bệnh nhân thuộc chi nhánh ngoài phạm vi được cấp');
    return p;
  };
  const studyRow = (id) => db.get(`SELECT s.*, p.code AS patient_code, p.full_name AS patient_name, p.dob AS patient_dob,
      p.gender AS patient_gender FROM img_lib_studies s JOIN patients p ON p.id = s.patient_id WHERE s.id = ?`, Number(id));
  const loadStudy = (q, id) => {
    if (!isPositiveInt(num(id))) q.fail(404, 'Không thấy study');
    const s = studyRow(id);
    if (!s || s.deleted_at) q.fail(404, 'Không thấy study');
    if (!inBranchScope(q, s.branch_id)) q.fail(403, 'Study thuộc chi nhánh ngoài phạm vi được cấp');
    return s;
  };
  const fileRow = (id) => db.get(`SELECT f.*, s.patient_id, s.branch_id, s.code AS study_code, s.deleted_at AS study_deleted,
      s.modality AS study_modality FROM img_lib_files f JOIN img_lib_studies s ON s.id = f.study_id WHERE f.id = ?`, Number(id));
  const loadFile = (q, id) => {
    if (!isPositiveInt(num(id))) q.fail(404, 'Không thấy tệp');
    const f = fileRow(id);
    if (!f || f.deleted_at || f.study_deleted) q.fail(404, 'Không thấy tệp');
    if (!inBranchScope(q, f.branch_id)) q.fail(403, 'Tệp thuộc chi nhánh ngoài phạm vi được cấp');
    return f;
  };
  const loadDeletedAwareFile = (q, id) => {
    if (!isPositiveInt(num(id))) q.fail(404, 'Không thấy tệp');
    const f = fileRow(id);
    if (!f || f.study_deleted) q.fail(404, 'Không thấy tệp');
    if (!inBranchScope(q, f.branch_id)) q.fail(403, 'Tệp thuộc chi nhánh ngoài phạm vi được cấp');
    return f;
  };

  const publicPatient = (p) => ({ id: p.id, code: p.code, full_name: p.full_name, dob: p.dob, gender: p.gender });
  const fileMeta = (f) => ({
    id: f.id, study_id: f.study_id, kind: f.kind, name: f.name, mime: f.mime, size: f.size, parts: f.parts,
    status: f.status, sha256: f.sha256, study_uid: f.study_uid, series_uid: f.series_uid, sop_uid: f.sop_uid,
    instance_no: f.instance_no, series_desc: f.series_desc, modality: f.modality, frames: f.frames,
    patient_match: f.patient_match, reject_reason: f.reject_reason ?? null, created_at: f.created_at,
    url: `/api/imaging-local/files/${f.id}/download`,
  });
  const studyMeta = (s) => ({
    id: s.id, code: s.code, patient_id: s.patient_id,
    patient: { id: s.patient_id, code: s.patient_code, full_name: s.patient_name, dob: s.patient_dob, gender: s.patient_gender },
    branch_id: s.branch_id, modality: s.modality, body_part: s.body_part, study_date: s.study_date,
    study_uid: s.study_uid, created_by: s.created_by, created_at: s.created_at,
  });
  const filesOf = (studyId, all = false) => db.all(`SELECT * FROM img_lib_files WHERE study_id = ? AND deleted_at IS NULL
    ${all ? '' : "AND status = 'ready'"} ORDER BY id`, Number(studyId));
  const matchSummary = (files) => files.some((f) => f.patient_match === 'mismatch') ? 'mismatch'
    : files.some((f) => f.patient_match === 'unknown') ? 'unknown' : files.length ? 'ok' : 'unknown';
  const readFile = (f) => {
    const rows = db.all('SELECT n, data FROM img_lib_file_parts WHERE file_id = ? ORDER BY n', f.id);
    if (rows.length !== f.parts || rows.some((x, i) => x.n !== i)) throw new Error('img_lib_file_parts không đầy đủ');
    return Buffer.concat(rows.map((x) => ctx.crypto.decryptBuffer(Buffer.from(x.data))));
  };

  const requiredReason = (q) => {
    const reason = clip(q.body.reason, 300);
    if (!reason) q.fail(400, 'Phải có lý do xóa', { field: 'reason' });
    return reason;
  };
  const rejectFile = (q, f, msg) => {
    db.run('DELETE FROM img_lib_file_parts WHERE file_id = ?', f.id);
    db.run("UPDATE img_lib_files SET status = 'rejected', reject_reason = ? WHERE id = ?", msg.slice(0, 300), f.id);
    q.fail(400, msg);
  };
  const checkExtension = (q, kind, name) => {
    const ext = extOf(name);
    if (kind === 'dicom' && ext !== '.dcm') q.fail(400, 'Tệp DICOM phải có phần mở rộng .dcm', { field: 'name' });
    if (kind === 'image' && !IMAGE_EXTS.has(ext)) q.fail(400, 'Ảnh phải có phần mở rộng .jpg, .jpeg hoặc .png', { field: 'name' });
  };
  const expectedImageMime = (name) => extOf(name) === '.png' ? 'image/png' : 'image/jpeg';
  const auditFile = (q, action, f, detail = {}) => q.audit(action, 'img_lib_file', f.id, {
    study_id: f.study_id, patient_id: f.patient_id, kind: f.kind, size: f.size, ...detail,
  });

  // ---------- tìm/chọn bệnh nhân ----------
  r.get('/api/imaging-local/patients', READ_ROLES, (q) => {
    const term = String(q.query.q ?? '').trim();
    if (term.length > 100) q.fail(400, 'Từ khóa tìm kiếm tối đa 100 ký tự', { field: 'q' });
    const limit = limitOf(q.query.limit, 20, 50);
    const sc = scopeSql(q, 'p.branch_id');
    const params = [...sc.params];
    let where = `p.deleted_at IS NULL AND p.merged_into IS NULL AND ${sc.sql}`;
    if (term) { where += ' AND (p.code LIKE ? OR p.full_name LIKE ?)'; params.push(`%${term}%`, `%${term}%`); }
    params.push(limit);
    const rows = db.all(`SELECT p.id, p.code, p.full_name, p.dob, p.gender FROM patients p
      WHERE ${where} ORDER BY p.id DESC LIMIT ?`, ...params);
    // Không ghi từ khóa tìm kiếm; chỉ số kết quả.
    q.audit('view', 'img_lib_patients', null, { count: rows.length });
    return rows.map(publicPatient);
  });

  // ---------- study ----------
  r.post('/api/imaging-local/studies', READ_ROLES, (q) => {
    const patientId = num(q.body.patient_id);
    if (!isPositiveInt(patientId)) q.fail(400, 'Thiếu bệnh nhân', { field: 'patient_id' });
    const p = patientOf(q, patientId);
    const modality = String(q.body.modality || 'OT').toUpperCase();
    if (!MODALITIES.has(modality)) q.fail(400, 'Loại chụp không hợp lệ', { field: 'modality' });
    const bodyPart = q.body.body_part == null ? null : clip(q.body.body_part, 100) || null;
    const note = q.body.note == null ? null : clip(q.body.note, 2000) || null;
    const studyDate = q.body.study_date == null || q.body.study_date === '' ? null : String(q.body.study_date);
    if (studyDate && !isDate(studyDate)) q.fail(400, 'Ngày chụp phải có dạng YYYY-MM-DD', { field: 'study_date' });
    let code;
    do code = randCode(); while (db.get('SELECT 1 AS x FROM img_lib_studies WHERE code = ?', code));
    const id = db.tx(() => {
      const newId = db.run(`INSERT INTO img_lib_studies(code, patient_id, branch_id, modality, body_part, study_date, note, created_by)
        VALUES (?,?,?,?,?,?,?,?)`, code, p.id, p.branch_id ?? 1, modality, bodyPart, studyDate, note, q.user.id).id;
      q.audit('create', 'img_lib_study', newId, { code, patient_id: p.id, branch_id: p.branch_id ?? 1 });
      return newId;
    });
    return { id, code };
  });

  r.get('/api/imaging-local/studies', READ_ROLES, (q) => {
    const term = String(q.query.q ?? '').trim();
    if (term.length > 100) q.fail(400, 'Từ khóa tìm kiếm tối đa 100 ký tự', { field: 'q' });
    const limit = limitOf(q.query.limit, 50, 100);
    const sc = scopeSql(q, 's.branch_id');
    const where = ['s.deleted_at IS NULL', sc.sql];
    const params = [...sc.params];
    if (q.query.patient_id !== undefined && q.query.patient_id !== '') {
      const pid = num(q.query.patient_id);
      if (!isPositiveInt(pid)) q.fail(400, 'Bệnh nhân không hợp lệ', { field: 'patient_id' });
      where.push('s.patient_id = ?'); params.push(pid);
    }
    if (q.query.modality) {
      const m = String(q.query.modality).toUpperCase();
      if (!MODALITIES.has(m)) q.fail(400, 'Loại chụp không hợp lệ', { field: 'modality' });
      where.push('s.modality = ?'); params.push(m);
    }
    if (q.query.before_id !== undefined && q.query.before_id !== '') {
      const before = num(q.query.before_id);
      if (!isPositiveInt(before)) q.fail(400, 'Mốc phân trang không hợp lệ', { field: 'before_id' });
      where.push('s.id < ?'); params.push(before);
    }
    if (term) { where.push('(s.code LIKE ? OR p.code LIKE ? OR p.full_name LIKE ? OR s.body_part LIKE ?)'); params.push(`%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`); }
    params.push(limit);
    const rows = db.all(`SELECT s.*, p.code AS patient_code, p.full_name AS patient_name, p.dob AS patient_dob, p.gender AS patient_gender,
        (SELECT COUNT(*) FROM img_lib_files f WHERE f.study_id = s.id AND f.deleted_at IS NULL AND f.status = 'ready') AS file_count,
        (SELECT COUNT(*) FROM img_lib_files f WHERE f.study_id = s.id AND f.deleted_at IS NULL AND f.status = 'ready' AND f.patient_match = 'mismatch') AS mismatch_count,
        (SELECT COUNT(*) FROM img_lib_files f WHERE f.study_id = s.id AND f.deleted_at IS NULL AND f.status = 'ready' AND f.patient_match = 'unknown') AS unknown_count
      FROM img_lib_studies s JOIN patients p ON p.id = s.patient_id WHERE ${where.join(' AND ')}
      ORDER BY s.id DESC LIMIT ?`, ...params);
    q.audit('view', 'img_lib_studies', null, { count: rows.length, patient_id: q.query.patient_id ? Number(q.query.patient_id) : null });
    return rows.map((s) => ({ ...studyMeta(s), file_count: s.file_count, mismatch_count: s.mismatch_count,
      patient_match: s.mismatch_count ? 'mismatch' : !s.file_count ? 'unknown' : s.unknown_count ? 'unknown' : 'ok' }));
  });

  r.get('/api/imaging-local/studies/:id', READ_ROLES, (q) => {
    const s = loadStudy(q, q.params.id);
    const files = filesOf(s.id);
    q.audit('view', 'img_lib_study', s.id, { patient_id: s.patient_id, branch_id: s.branch_id });
    return { ...studyMeta(s), note: s.note, files: files.map(fileMeta), file_count: files.length,
      mismatch_count: files.filter((f) => f.patient_match === 'mismatch').length, patient_match: matchSummary(files),
      can_delete: hasAny(q, DELETE_ROLES) };
  });

  r.post('/api/imaging-local/studies/:id/delete', DELETE_ROLES, (q) => {
    const s = loadStudy(q, q.params.id);
    const reason = requiredReason(q);
    const files = filesOf(s.id, true);
    db.tx(() => {
      for (const f of files) db.run('DELETE FROM img_lib_file_parts WHERE file_id = ?', f.id);
      db.run(`UPDATE img_lib_files SET deleted_at = ?, delete_reason = ? WHERE study_id = ? AND deleted_at IS NULL`, nowIso(), reason, s.id);
      db.run('UPDATE img_lib_studies SET deleted_at = ?, delete_reason = ? WHERE id = ?', nowIso(), reason, s.id);
      q.audit('delete', 'img_lib_study', s.id, { patient_id: s.patient_id, branch_id: s.branch_id, file_count: files.length, reason, level: 'high' });
    });
    return { ok: true };
  });

  // ---------- tải lên theo phần ----------
  r.post('/api/imaging-local/studies/:id/files', READ_ROLES, (q) => {
    const s = loadStudy(q, q.params.id);
    const kind = String(q.body.kind || '');
    if (!['dicom', 'image'].includes(kind)) q.fail(400, 'Loại tệp phải là dicom hoặc image', { field: 'kind' });
    const name = safeName(q.body.name);
    if (!name) q.fail(400, 'Thiếu tên tệp', { field: 'name' });
    checkExtension(q, kind, name);
    if (!isPositiveInt(q.body.size)) q.fail(400, 'Kích thước tệp không hợp lệ', { field: 'size' });
    const ck = q.body.client_key ?? null;
    // Hai dạng: khóa ngắn tương thích luồng ảnh hiện có, hoặc khóa thư viện do frontend ghép (study:path:size:mtime).
    const simpleKey = typeof ck === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(ck);
    const libraryKey = typeof ck === 'string' && ck.length >= 4 && ck.length <= 512
      && !/[\u0000-\u001f\u007f]/.test(ck) && (ck.match(/:/g) || []).length >= 3;
    if (ck !== null && !simpleKey && !libraryKey)
      q.fail(400, 'client_key phải dài 8-64 ký tự chữ/số/-/_ hoặc là khóa thư viện có dấu :', { field: 'client_key' });
    if (ck) {
      const dup = db.get('SELECT * FROM img_lib_files WHERE study_id = ? AND client_key = ?', s.id, ck);
      if (dup) {
        if (dup.deleted_at) q.fail(409, 'Tệp này đã bị xóa khỏi study, hãy chọn lại tệp');
        if (dup.status === 'rejected') q.fail(409, dup.reject_reason || 'Tệp này đã bị từ chối');
        if (dup.name !== name || dup.size !== q.body.size || dup.kind !== kind)
          q.fail(409, 'client_key đã dùng cho một tệp khác', { field: 'client_key' });
        const have = db.all('SELECT n FROM img_lib_file_parts WHERE file_id = ? ORDER BY n', dup.id).map((x) => x.n);
        return { id: dup.id, parts: dup.parts, part_size: PART_SIZE, status: dup.status, duplicate: true, have,
          ...(dup.status === 'ready' ? { file: fileMeta({ ...dup, patient_id: s.patient_id }) } : {}) };
      }
    }
    if (q.body.size > MAX_FILE_BYTES) q.fail(413, 'Tệp quá lớn (tối đa 100 MB mỗi tệp)', { field: 'size' });
    const used = db.get(`SELECT COALESCE(SUM(size), 0) AS s FROM img_lib_files WHERE study_id = ? AND deleted_at IS NULL
      AND status <> 'rejected'`, s.id).s;
    if (used + q.body.size > MAX_STUDY_BYTES) q.fail(413, 'Study đã vượt giới hạn dung lượng (512 MB)');
    const parts = Math.ceil(q.body.size / PART_SIZE);
    const id = db.run(`INSERT INTO img_lib_files(study_id, kind, name, size, parts, client_key, uploaded_by)
      VALUES (?,?,?,?,?,?,?)`, s.id, kind, name, q.body.size, parts, ck, q.user.id).id;
    return { id, parts, part_size: PART_SIZE, status: 'uploading' };
  });

  r.put('/api/imaging-local/files/:id/parts/:n', READ_ROLES, (q) => {
    const f = loadFile(q, q.params.id);
    if (f.status !== 'uploading') q.fail(409, 'Tệp đã hoàn tất hoặc bị từ chối');
    const n = Number(q.params.n);
    if (!Number.isInteger(n) || n < 0 || n >= f.parts) q.fail(400, 'Số thứ tự phần không hợp lệ');
    const want = n < f.parts - 1 ? PART_SIZE : f.size - PART_SIZE * (f.parts - 1);
    const s = q.body.data;
    if (typeof s !== 'string' || !s.length || s.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s))
      q.fail(400, 'Dữ liệu phần phải là base64');
    const buf = Buffer.from(s, 'base64');
    if (buf.length !== want || buf.toString('base64') !== s) q.fail(400, `Phần ${n} phải dài đúng ${want} byte`);
    db.run('INSERT OR REPLACE INTO img_lib_file_parts(file_id, n, data) VALUES (?,?,?)', f.id, n, ctx.crypto.encryptBuffer(buf));
    return { ok: true, n, size: buf.length };
  }, { maxBody: 2e6 });

  r.post('/api/imaging-local/files/:id/complete', READ_ROLES, (q) => {
    const f = loadFile(q, q.params.id);
    if (f.status !== 'uploading') q.fail(409, 'Tệp đã hoàn tất hoặc bị từ chối');
    const rows = db.all('SELECT n, data FROM img_lib_file_parts WHERE file_id = ? ORDER BY n', f.id);
    const missing = Array.from({ length: f.parts }, (_, i) => i).filter((i) => !rows.some((x) => x.n === i));
    if (rows.length !== f.parts || missing.length)
      q.fail(409, `Còn thiếu phần (có ${rows.length}/${f.parts}); hãy tải lại phần lỗi`, { missing });
    let buf;
    try { buf = Buffer.concat(rows.map((x) => ctx.crypto.decryptBuffer(Buffer.from(x.data)))); }
    catch { return rejectFile(q, f, 'Không đọc được phần đã tải lên; hãy tải lại'); }
    if (buf.length !== f.size) return rejectFile(q, f, 'Sai kích thước tệp sau khi ghép; hãy tải lại');
    if (!dicom.MAGIC[f.kind](buf)) {
      return rejectFile(q, f, f.kind === 'dicom' ? 'Nội dung không phải tệp DICOM (thiếu chữ ký DICM)' : 'Nội dung không phải ảnh JPG/PNG');
    }
    const h = f.kind === 'dicom' ? dicom.readHeader(buf) : null;
    if (f.kind === 'dicom' && !h) return rejectFile(q, f, 'Không đọc được tiêu đề DICOM');
    const tooBig = dicom.sizeProblem(f.kind, buf, h);
    if (tooBig) return rejectFile(q, f, tooBig);
    if (h?.rows > 0 && h?.cols > 0 && h.rows * h.cols > MAX_PIXELS)
      return rejectFile(q, f, `Tệp DICOM khai báo ${h.cols} x ${h.rows} điểm ảnh, vượt giới hạn 100 triệu điểm`);
    if (f.kind === 'dicom') {
      let pixelsOk = false;
      try { pixelsOk = checkDicomPixels(buf, h).ok; } catch { pixelsOk = false; }
      if (!pixelsOk) return rejectFile(q, f, 'Tệp DICOM bị cắt cụt hoặc thiếu dữ liệu điểm ảnh');
    }
    const mime = dicom.mimeOf(f.kind, buf);
    if (f.kind === 'image' && mime !== expectedImageMime(f.name))
      return rejectFile(q, f, 'Phần mở rộng không khớp nội dung ảnh JPG/PNG');
    const patient = db.get('SELECT full_name, dob FROM patients WHERE id = ?', f.patient_id);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const set = {
      mime, sha256, status: 'ready', reject_reason: null,
      study_uid: h?.study_uid ? clip(h.study_uid, 128) : null,
      series_uid: h?.series_uid ? clip(h.series_uid, 128) : null,
      sop_uid: h?.sop_uid ? clip(h.sop_uid, 128) : null,
      instance_no: h?.instance_no ?? null,
      series_desc: h?.series_desc ? clip(h.series_desc, 200) : null,
      modality: h?.modality ? clip(h.modality, 16).toUpperCase() : null,
      frames: h?.frames ?? 1,
      patient_match: f.kind === 'dicom' ? dicom.matchPatient(h, patient || {}) : 'ok',
    };
    const cols = Object.keys(set);
    db.tx(() => {
      db.run(`UPDATE img_lib_files SET ${cols.map((c) => c + ' = ?').join(', ')} WHERE id = ?`, ...cols.map((c) => set[c]), f.id);
      if (set.study_uid) db.run('UPDATE img_lib_studies SET study_uid = COALESCE(study_uid, ?) WHERE id = ?', set.study_uid, f.study_id);
      auditFile(q, 'upload', { ...f, patient_id: f.patient_id }, { sha256, patient_match: set.patient_match });
      if (set.patient_match === 'mismatch')
        auditFile(q, 'patient_mismatch', { ...f, patient_id: f.patient_id }, { level: 'high' });
    });
    const warning = f.kind !== 'dicom' ? null : set.patient_match === 'mismatch'
      ? 'Tên/ngày sinh trong DICOM không khớp bệnh nhân đã chọn. Không tự đổi bệnh nhân; kiểm tra lại và xóa/tải lên đúng bệnh nhân nếu cần.'
      : set.patient_match === 'unknown' ? 'Tệp DICOM thiếu tên/ngày sinh nên chưa đối chiếu được. Hãy kiểm tra đúng bệnh nhân trước khi đóng.' : null;
    return { ok: true, file: fileMeta({ ...f, ...set }), ...(warning ? { warning } : {}) };
  });

  // ---------- series / download / xóa ----------
  r.get('/api/imaging-local/studies/:id/series', READ_ROLES, (q) => {
    const s = loadStudy(q, q.params.id);
    const files = filesOf(s.id);
    const frameOf = new Map(files.map((f) => [f.id, Math.max(1, f.frames || 1)]));
    const groups = new Map();
    for (const f of files) {
      const key = f.kind === 'image' ? 'images'
        : f.study_uid && f.series_uid ? `dicom:${f.study_uid}:${f.series_uid}` : `dicom:file-${f.id}`;
      if (!groups.has(key)) groups.set(key, { key, label: f.kind === 'image' ? 'Ảnh JPG/PNG' : (f.series_desc || null),
        modality: f.modality || s.modality, files: [] });
      groups.get(key).files.push({ id: f.id, url: `/api/imaging-local/files/${f.id}/download`, name: f.name,
        instance_no: f.instance_no, kind: f.kind, patient_match: f.patient_match });
    }
    const series = [...groups.values()].map((g, i) => ({
      key: g.key, label: g.label || `Loạt ${i + 1}`, modality: g.modality,
      count: g.files.reduce((n, f) => n + (frameOf.get(f.id) || 1), 0),
      files: g.files.sort((a, b) => (a.instance_no ?? 1e9) - (b.instance_no ?? 1e9) || a.id - b.id),
    }));
    q.audit('view', 'img_lib_images', s.id, { patient_id: s.patient_id, branch_id: s.branch_id, series: series.length });
    return { study: { id: s.id, code: s.code, modality: s.modality }, series };
  });

  r.get('/api/imaging-local/files/:id/download', READ_ROLES, (q) => {
    const f = loadFile(q, q.params.id);
    if (f.status !== 'ready') q.fail(409, 'Tệp chưa sẵn sàng');
    let buf;
    try { buf = readFile(f); } catch { q.fail(409, 'Nội dung tệp không đầy đủ'); }
    auditFile(q, 'download', f);
    return q.file(buf, f.mime || 'application/octet-stream', f.name);
  });

  r.post('/api/imaging-local/files/:id/delete', DELETE_ROLES, (q) => {
    const f = loadDeletedAwareFile(q, q.params.id);
    if (f.deleted_at) q.fail(404, 'Không thấy tệp');
    const reason = requiredReason(q);
    db.tx(() => {
      db.run('DELETE FROM img_lib_file_parts WHERE file_id = ?', f.id);
      db.run('UPDATE img_lib_files SET deleted_at = ?, delete_reason = ? WHERE id = ?', nowIso(), reason, f.id);
      auditFile(q, 'delete', f, { reason, level: 'high' });
    });
    return { ok: true };
  });
}

module.exports = {
  name: 'imaging_local',
  migrate,
  routes,
  menu: [
    { key: 'img_library', label: 'Hình ảnh y khoa', roles: READ_ROLES, icon: 'scan', group: 'clinical', order: 61 },
  ],
};

// Giữ các hằng số có chủ đích ở cuối để test/tài liệu có thể rà mà không export route nội bộ.
module.exports.LIMITS = { PART_SIZE, MAX_FILE_BYTES, MAX_STUDY_BYTES, MAX_PIXELS, READ_ROLES, DELETE_ROLES };