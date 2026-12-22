// Kết nối SQLite (node:sqlite, Node >= 22.5) và các bảng DÙNG CHUNG.
// QUY ƯỚC: chỉ core được sửa bảng dùng chung. Module tự tạo bảng riêng trong migrate().
const { DatabaseSync } = require('node:sqlite');
const C = require('./crypto');

// CỘT ĐƯỢC MÃ HÓA (AES-256-GCM, tiền tố enc1:). Ghi: trigger tự mã hóa. Đọc: db.all/db.get tự giải mã.
// hash: cột băm có khóa để tìm chính xác theo SĐT (dùng ph_hash(?) trong SQL, không so sánh/LIKE trên cột gốc).
const ENCRYPTED = [
  { table: 'patients', cols: ['phone', 'guardian_phone', 'allergy', 'medical_history'], hash: { phone: 'phone_hash', guardian_phone: 'guardian_phone_hash' } },
  { table: 'clinical_encounters', cols: ['history', 'extra_allergy'] },
  { table: 'appointments', cols: ['guest_phone'], hash: { guest_phone: 'guest_phone_hash' } },
  { table: 'reminders', cols: ['phone'] },
  { table: 'crm_dnc', cols: ['phone'], hash: { phone: 'phone_hash' } },
  { table: 'patient_merges', cols: ['snapshot'] },   // bản chụp hồ sơ trước khi gộp (có SĐT, dị ứng)
  { table: 'patient_photos', cols: ['data_url'] },   // ảnh chân dung bệnh nhân
  { table: 'hr_attachments', cols: ['data'] },       // giấy tờ nhân viên (CCCD, bằng cấp, giấy khám sức khỏe)
  // hồ sơ nhân viên (Đợt 9): SĐT, email, địa chỉ, tài khoản ngân hàng, liên hệ khẩn cấp, số BHXH, mã số thuế; băm để tìm / kiểm trùng
  { table: 'hr_employees', cols: ['phone', 'email', 'address', 'bank_account', 'emergency_contact', 'si_no', 'tax_code'],
    hash: { phone: 'phone_hash', email: { col: 'email_hash', fn: 'em_hash' }, tax_code: { col: 'tax_code_hash', fn: 'bl_hash' } } },
  { table: 'hr_dependants', cols: ['tax_code'] },   // MST người phụ thuộc: không có chỗ tra theo MST nên không cần cột băm
{ table: 'hr_employee_history', cols: ['old_value', 'new_value'] },   // lịch sử sửa hồ sơ (giá trị cũ / mới có thể là dữ liệu trên)
  { table: 'hr_profile_changes', cols: ['old_value', 'new_value'] },    // yêu cầu sửa hồ sơ chờ duyệt
  // khóa bí mật 2FA; SĐT và email đăng nhập (bản mã + băm để tìm: phone_hash = ph_hash(SĐT), email_hash = em_hash(email chữ thường))
  { table: 'users', cols: ['totp_secret', 'phone_enc', 'email'], hash: { phone_enc: 'phone_hash', email: { col: 'email_hash', fn: 'em_hash' } } },
  { table: 'deliveries', cols: ['recipient_phone', 'address'], hash: { recipient_phone: 'recipient_phone_hash' } },
  { table: 'ph_lab_orders', cols: ['result_text', 'result_file'] },   // kết quả xét nghiệm gửi ngoài (chữ + tệp PDF), Đợt 9 (KT-25)
  { table: 'delivery_proofs', cols: ['photo', 'signature'] },   // ảnh xác nhận giao hàng, chữ ký người nhận (module delivery tạo bảng)
  { table: 'clinical_rx_delivery', cols: ['address', 'phone'] }, // địa chỉ, SĐT nhận thuốc giao tận nơi (module clinical tạo bảng)
  { table: 'ph_lab_orders', cols: ['result_text', 'result_file'] }, // kết quả xét nghiệm gửi ngoài (module pharmacy)
  { table: 'ph_referrals', cols: ['summary'] },                     // tóm tắt bệnh án khi chuyển tuyến (module pharmacy)
  // Không đưa vào đây: bảng có trigger chặn UPDATE (trigger mã hóa dùng UPDATE) hoặc cột BLOB nhị phân
  // (fin_attachments.data). clinical_attachment_parts tự mã hóa trong module.
];

// opts.crypto: bộ hàm mã hóa gắn với khóa của phòng khám (C.forKey). Mặc định: khóa theo ngữ cảnh (C).
function openDb(file, opts = {}) {
  const Cx = opts.crypto || C;
  const decRow = (r) => {
    if (!r) return r;
    for (const k in r) if (C.isEncField(r[k])) r[k] = Cx.decField(r[k]);
    return r;
  };
  const db = new DatabaseSync(file);
  let spSeq = 0;
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  db.function('enc_field', (v) => Cx.encField(v));
  db.function('ph_hash', (v) => Cx.phoneHash(v));
  db.function('em_hash', (v) => Cx.emailHash(v));
  db.function('bl_hash', (v) => (v == null || v === '' ? null : Cx.blindHash(Cx.decField(v))));   // băm có khóa của chuỗi (vd. mã số thuế) để kiểm trùng khi cột đã mã hóa
  const h = {
    raw: db,
    crypto: Cx,
    exec: (sql) => db.exec(sql),
    all: (sql, ...p) => db.prepare(sql).all(...p).map(decRow),
    get: (sql, ...p) => decRow(db.prepare(sql).get(...p)),
    run: (sql, ...p) => {
      const r = db.prepare(sql).run(...p);
      return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
    },
    // Giao dịch: lỗi thì rollback toàn bộ. Gọi lồng nhau (module này gọi dịch vụ của module khác trong giao dịch)
    // thì dùng SAVEPOINT: lỗi ở trong chỉ hoàn tác phần trong, lỗi lan ra ngoài thì hoàn tác cả giao dịch ngoài.
    tx(fn) {
      if (db.isTransaction) {
        const sp = 'sp_' + (++spSeq);
        db.exec('SAVEPOINT ' + sp);
        try { const r = fn(); db.exec('RELEASE ' + sp); return r; } catch (e) { db.exec('ROLLBACK TO ' + sp); db.exec('RELEASE ' + sp); throw e; }
      }
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); throw e; }
    },
    hasColumn: (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col),
    // Gọi sau khi mọi module đã tạo bảng: thêm cột băm, trigger mã hóa, mã hóa dữ liệu cũ.
    protectColumns() { for (const spec of ENCRYPTED) protect(h, spec); },
  };
  migrateShared(h);
  return h;
}

function protect(db, { table, cols, hash = {} }) {
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", table)) return;
  cols = cols.filter(c => db.hasColumn(table, c));
  if (!cols.length) return;
  // hash: { cột_gốc: 'cột_băm' } (băm SĐT ph_hash) hoặc { cột_gốc: { col: 'cột_băm', fn: 'em_hash' } } (hàm băm khác, vd. email)
  const hashes = Object.entries(hash).filter(([s]) => cols.includes(s))
    .map(([s, h]) => (typeof h === 'string' ? { src: s, col: h, fn: 'ph_hash' } : { src: s, col: h.col, fn: h.fn }));
  for (const { col: hc } of hashes) {
    if (!db.hasColumn(table, hc)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${hc} TEXT`);
    db.exec(`CREATE INDEX IF NOT EXISTS ix_${table}_${hc} ON ${table}(${hc})`);
  }
  // Vế phải của SET đọc giá trị CŨ của hàng, nên ph_hash(phone) băm bản rõ trước khi phone bị thay bằng bản mã.
  // Cột băm mới thêm vào dữ liệu cũ đã mã hóa: hàm băm tự giải mã trước khi băm (decField), nên điền được cho hàng cũ.
  for (const { src, col: hc, fn } of hashes) db.run(`UPDATE ${table} SET ${hc} = ${fn}(${src}) WHERE ${hc} IS NULL AND ${src} IS NOT NULL AND ${src} <> ''`);
  const sets = [...cols.map(c => `${c} = enc_field(${c})`), ...hashes.map(({ src, col: hc, fn }) => `${hc} = ${fn}(${src})`)].join(', ');
  const plain = cols.map(c => `(${c} IS NOT NULL AND ${c} <> '' AND substr(${c}, 1, 5) <> 'enc1:')`).join(' OR ');
  db.exec(`
    DROP TRIGGER IF EXISTS enc_${table}_ins; DROP TRIGGER IF EXISTS enc_${table}_upd;
    CREATE TRIGGER enc_${table}_ins AFTER INSERT ON ${table} BEGIN UPDATE ${table} SET ${sets} WHERE rowid = NEW.rowid; END;
    CREATE TRIGGER enc_${table}_upd AFTER UPDATE OF ${cols.join(', ')} ON ${table} BEGIN UPDATE ${table} SET ${sets} WHERE rowid = NEW.rowid; END;`);
  // Dữ liệu cũ còn bản rõ: mã hóa một lần.
  db.run(`UPDATE ${table} SET ${sets} WHERE ${plain}`);
}

function migrateShared(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS branches(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, address TEXT, phone TEXT,
    license_no TEXT,                 -- số giấy phép hoạt động KCB
    tax_code TEXT, active INTEGER DEFAULT 1);
  INSERT OR IGNORE INTO branches(id, code, name) VALUES (1, 'CN01', 'Phòng khám chính');

  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL, roles TEXT NOT NULL DEFAULT '',   -- danh sách vai trò, phân cách bởi dấu phẩy
    branch_id INTEGER REFERENCES branches(id) DEFAULT 1,
    practice_license_no TEXT,        -- số chứng chỉ/giấy phép hành nghề (bác sĩ, dược sĩ, điều dưỡng)
    active INTEGER DEFAULT 1, must_change_password INTEGER DEFAULT 1,
    failed_logins INTEGER DEFAULT 0, locked_until TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);

  CREATE TABLE IF NOT EXISTS sessions(
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL, ip TEXT, last_seen TEXT);

  -- Nhật ký thao tác: chỉ thêm, không sửa, không xóa.
  CREATE TABLE IF NOT EXISTS audit_log(
    id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, user_id INTEGER, username TEXT,
    ip TEXT, action TEXT NOT NULL, entity TEXT, entity_id TEXT, detail TEXT);
  CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

  -- Bệnh nhân. Trường *_enc được mã hóa AES-256-GCM (core/crypto.js).
  CREATE TABLE IF NOT EXISTS patients(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE, branch_id INTEGER DEFAULT 1 REFERENCES branches(id),
    full_name TEXT NOT NULL, dob TEXT, gender TEXT, phone TEXT, email TEXT, address TEXT,
    ethnicity TEXT, nationality TEXT DEFAULT 'Việt Nam', occupation TEXT,
    national_id_enc TEXT,            -- CCCD/định danh cá nhân (mã hóa)
    national_id_hash TEXT,           -- băm để tìm trùng, không lộ số gốc
    insurance_no TEXT, insurance_from TEXT, insurance_to TEXT, insurance_place TEXT,   -- thẻ BHYT
    guardian_name TEXT, guardian_phone TEXT, guardian_relation TEXT,                  -- người giám hộ (bắt buộc với trẻ em)
    allergy TEXT, medical_history TEXT,
    consent_at TEXT, consent_version TEXT,      -- đồng ý xử lý dữ liệu cá nhân (Luật BVDLCN)
    marketing_consent INTEGER DEFAULT 0,        -- đồng ý nhận tin tiếp thị (tách riêng)
    merged_into INTEGER, deleted_at TEXT,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS ix_patients_phone ON patients(phone);
  CREATE INDEX IF NOT EXISTS ix_patients_nid ON patients(national_id_hash);

  -- Lượt khám: tạo khi đăng ký khám. Module reception tạo, clinical cập nhật, finance thu tiền.
  CREATE TABLE IF NOT EXISTS visits(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE, branch_id INTEGER DEFAULT 1 REFERENCES branches(id),
    patient_id INTEGER NOT NULL REFERENCES patients(id),
    appointment_id INTEGER, doctor_id INTEGER REFERENCES users(id), room TEXT,
    queue_no INTEGER, priority INTEGER DEFAULT 0,   -- 1 = ưu tiên (người cao tuổi, trẻ dưới 6 tuổi, khuyết tật, phụ nữ có thai, cấp cứu)
    reason TEXT, visit_type TEXT DEFAULT 'new',     -- new | followup
    payer TEXT DEFAULT 'self',                      -- self | bhyt | private_insurance
    status TEXT DEFAULT 'waiting',                  -- waiting | examining | done | cancelled
    registered_at TEXT DEFAULT CURRENT_TIMESTAMP, started_at TEXT, finished_at TEXT,
    created_by INTEGER);
  CREATE INDEX IF NOT EXISTS ix_visits_day ON visits(substr(registered_at,1,10));

  -- Danh mục thuốc (pharmacy quản lý, clinical đọc để kê đơn).
  CREATE TABLE IF NOT EXISTS drugs(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL,          -- tên thương mại
    active_ingredient TEXT NOT NULL,                                       -- hoạt chất (kê đơn ghi theo tên chung quốc tế)
    strength TEXT, dosage_form TEXT, route TEXT, unit TEXT NOT NULL,
    registration_no TEXT,                                                  -- số đăng ký lưu hành
    control_class TEXT DEFAULT 'normal',     -- normal | narcotic (gây nghiện) | psychotropic (hướng thần) | precursor (tiền chất) | antibiotic
    rx_required INTEGER DEFAULT 1, bhyt_covered INTEGER DEFAULT 0, bhyt_code TEXT,
    sale_price INTEGER DEFAULT 0, active INTEGER DEFAULT 1);

  -- Đơn thuốc (clinical tạo; pharmacy phát; finance tính tiền).
  CREATE TABLE IF NOT EXISTS prescriptions(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE, visit_id INTEGER NOT NULL REFERENCES visits(id),
    patient_id INTEGER NOT NULL REFERENCES patients(id), doctor_id INTEGER NOT NULL REFERENCES users(id),
    diagnosis_icd TEXT, diagnosis_text TEXT, rx_type TEXT DEFAULT 'normal',   -- normal | narcotic | psychotropic | traditional
    advice TEXT, followup_date TEXT, national_rx_code TEXT,                    -- mã đơn thuốc quốc gia (khi liên thông)
    status TEXT DEFAULT 'issued',    -- issued | dispensed | partially_dispensed | cancelled
    issued_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS prescription_items(
    id INTEGER PRIMARY KEY, prescription_id INTEGER NOT NULL REFERENCES prescriptions(id),
    drug_id INTEGER NOT NULL REFERENCES drugs(id), quantity REAL NOT NULL, unit TEXT,
    dose TEXT, frequency TEXT, route TEXT, days INTEGER, instructions TEXT,   -- cách dùng
    dispensed_qty REAL DEFAULT 0);

  -- Bảng giá dịch vụ (finance quản lý; clinical chỉ định).
  CREATE TABLE IF NOT EXISTS services(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL,
    category TEXT,                   -- exam | lab | imaging | procedure | package
    price INTEGER NOT NULL DEFAULT 0, bhyt_price INTEGER, bhyt_code TEXT,
    vat_rate REAL DEFAULT 0,         -- dịch vụ y tế thường không chịu thuế GTGT; để cấu hình
    active INTEGER DEFAULT 1);
  -- Dịch vụ đã chỉ định trong lượt khám (clinical thêm; finance tính tiền).
  CREATE TABLE IF NOT EXISTS visit_services(
    id INTEGER PRIMARY KEY, visit_id INTEGER NOT NULL REFERENCES visits(id),
    service_id INTEGER NOT NULL REFERENCES services(id), quantity INTEGER DEFAULT 1,
    unit_price INTEGER NOT NULL, ordered_by INTEGER, status TEXT DEFAULT 'ordered',   -- ordered | done | cancelled
    result TEXT, result_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);

  -- Quyền hạn riêng của từng tài khoản, cộng/trừ vào quyền mặc định theo vai trò.
  -- grant: cấp thêm; deny: thu hồi dù vai trò có. Quyền hết hạn (expires_at) tự mất hiệu lực.
  CREATE TABLE IF NOT EXISTS user_permissions(
    user_id INTEGER NOT NULL REFERENCES users(id), perm TEXT NOT NULL,
    effect TEXT NOT NULL CHECK (effect IN ('grant','deny')), expires_at TEXT, note TEXT,
    granted_by INTEGER REFERENCES users(id), granted_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, perm));
  `);
  if (!db.hasColumn('sessions', 'last_seen')) db.exec('ALTER TABLE sessions ADD COLUMN last_seen TEXT');

  // ---- Tài khoản: loại, đối tác, hạn dùng, 2FA
  // kind: owner (chủ phòng khám, đúng 1) | staff (nhân viên) | partner (đối tác, chỉ vào cổng đối tác)
  for (const [col, ddl] of [['kind', "TEXT NOT NULL DEFAULT 'staff'"], ['partner_type', 'TEXT'], ['partner_id', 'INTEGER'], ['expires_at', 'TEXT'],
    ['totp_secret', 'TEXT'], ['totp_enabled', 'INTEGER DEFAULT 0'], ['totp_last_step', 'INTEGER'], ['backup_codes', 'TEXT'], ['email', 'TEXT'],
    ['phone_enc', 'TEXT'], ['phone_hash', 'TEXT'],    // SĐT nhân viên / đối tác: bản mã + băm (protectColumns)
    ['partner_role', 'TEXT'],    // partner_role: vị trí trong đối tác (core/accounts.js PARTNER_ROLES), vd. CĐHA: staff | doctor
    ['license_expires_at', 'TEXT']])   // hạn CCHN (YYYY-MM-DD) khi không có hồ sơ nhân sự, vd. bác sĩ đọc phim của đối tác
    if (!db.hasColumn('users', col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${ddl}`);
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_users_one_owner ON users(kind) WHERE kind = 'owner'");   // mỗi phòng khám đúng 1 tài khoản chủ

  // ---- Khu vực và liên khu vực. Phòng khám -> khu vực -> chi nhánh.
  db.exec(`
  CREATE TABLE IF NOT EXISTS regions(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  INSERT OR IGNORE INTO regions(id, code, name) VALUES (1, 'KV1', 'Khu vực 1');
  -- Khu vực thêm của một tài khoản (ngoài khu vực chính theo chi nhánh). is_admin = 1: quản trị khu vực đó.
  CREATE TABLE IF NOT EXISTS user_regions(
    user_id INTEGER NOT NULL REFERENCES users(id), region_id INTEGER NOT NULL REFERENCES regions(id),
    is_admin INTEGER DEFAULT 0, PRIMARY KEY(user_id, region_id));
  -- Nhóm liên kết: các khu vực trong nhóm dùng chung phần dữ liệu ghi trong scopes
  -- (patients, records, pharmacy, staff, reports). Không tự bắc cầu giữa các nhóm.
  CREATE TABLE IF NOT EXISTS region_links(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, scopes TEXT NOT NULL DEFAULT 'patients', active INTEGER DEFAULT 1,
    note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS region_link_members(
    link_id INTEGER NOT NULL REFERENCES region_links(id), region_id INTEGER NOT NULL REFERENCES regions(id),
    PRIMARY KEY(link_id, region_id));

  -- Đơn giao thuốc (dùng chung). pharmacy tạo khi đóng gói; module delivery quản lý vòng đời, ảnh xác nhận;
  -- finance đối soát tiền thu hộ. SĐT và địa chỉ người nhận được mã hóa.
  CREATE TABLE IF NOT EXISTS deliveries(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE, branch_id INTEGER DEFAULT 1 REFERENCES branches(id),
    source_type TEXT NOT NULL,           -- prescription | partner_order | retail | other
    source_id INTEGER, patient_id INTEGER REFERENCES patients(id), partner_id INTEGER,
    recipient_name TEXT, recipient_phone TEXT, address TEXT, note TEXT,
    cod_amount INTEGER DEFAULT 0, fee INTEGER DEFAULT 0,
    status TEXT DEFAULT 'pending',       -- pending | packed | assigned | in_transit | delivered | failed | returned | cancelled
    assigned_to INTEGER REFERENCES users(id), carrier_partner_id INTEGER,
    requires_cold INTEGER DEFAULT 0, seal_code TEXT,
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS ix_deliveries_status ON deliveries(status, branch_id);
  -- Người giao nộp tiền thu hộ (COD) cho thu ngân. delivery tạo (submitted); finance xác nhận (received/disputed) và ghi sổ quỹ.
  CREATE TABLE IF NOT EXISTS cod_handovers(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE, branch_id INTEGER DEFAULT 1 REFERENCES branches(id), shipper_id INTEGER NOT NULL REFERENCES users(id),
    amount INTEGER NOT NULL, delivery_ids TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'submitted',   -- submitted | received | disputed
    received_by INTEGER REFERENCES users(id), received_at TEXT, received_amount INTEGER, cashbook_ref TEXT, note TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  // SQLite không cho thêm cột REFERENCES có giá trị mặc định khác NULL: cột thường, mặc định khu vực 1.
  for (const [col, ddl] of [['scheduled_at', 'TEXT'], ['picked_at', 'TEXT'], ['delivered_at', 'TEXT'], ['attempts', 'INTEGER DEFAULT 0'], ['otp_hash', 'TEXT']])
    if (!db.hasColumn('deliveries', col)) db.exec(`ALTER TABLE deliveries ADD COLUMN ${col} ${ddl}`);
  if (!db.hasColumn('branches', 'region_id')) db.exec('ALTER TABLE branches ADD COLUMN region_id INTEGER DEFAULT 1');
  db.exec('UPDATE branches SET region_id = 1 WHERE region_id IS NULL');
}

module.exports = { openDb };
