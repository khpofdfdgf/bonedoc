// TC-23: hệ thống tài khoản (TT 133/2016/TT-BTC) và sổ cái cơ bản: bút toán tự động/thủ công, sổ nhật ký chung, sổ cái,
// sổ chi tiết công nợ, bảng cân đối phát sinh, khóa kỳ. TC-25 (chi phí, lãi lỗ, ngân sách) và TC-26 (thuế) nằm ở ledger/mgmt.js.
// Xem docs/modules/finance-ledger.md. Tiền = số nguyên VND. Sổ chỉ thêm (trigger), sai sót sửa bằng bút toán đảo.
const L = require('./lib');
const mgmt = require('./ledger/mgmt');

// Danh mục tài khoản nạp sẵn (TT 133/2016/TT-BTC, rút gọn cho phòng khám). [mã, tên, loại, số dư bình thường]
const ACCOUNTS = [
  ['111', 'Tiền mặt', 'asset', 'debit'], ['112', 'Tiền gửi ngân hàng', 'asset', 'debit'],
  ['131', 'Phải thu của khách hàng (người bệnh, BHYT, đối tác)', 'asset', 'debit'], ['133', 'Thuế GTGT được khấu trừ', 'asset', 'debit'],
  ['138', 'Phải thu khác', 'asset', 'debit'], ['1388', 'Phải thu khác (chi tiết)', 'asset', 'debit'],
  ['141', 'Tạm ứng', 'asset', 'debit'], ['152', 'Nguyên liệu, vật liệu, thuốc', 'asset', 'debit'], ['153', 'Công cụ, dụng cụ', 'asset', 'debit'],
  ['156', 'Hàng hóa', 'asset', 'debit'], ['211', 'Tài sản cố định hữu hình', 'asset', 'debit'], ['214', 'Hao mòn tài sản cố định', 'asset', 'credit'],
  ['242', 'Chi phí trả trước', 'asset', 'debit'],
  ['331', 'Phải trả cho người bán', 'liability', 'credit'], ['333', 'Thuế và các khoản phải nộp Nhà nước', 'liability', 'credit'],
  ['3331', 'Thuế GTGT phải nộp', 'liability', 'credit'], ['3334', 'Thuế thu nhập doanh nghiệp', 'liability', 'credit'],
  ['3335', 'Thuế thu nhập cá nhân', 'liability', 'credit'], ['334', 'Phải trả người lao động', 'liability', 'credit'],
  ['338', 'Phải trả, phải nộp khác', 'liability', 'credit'], ['3382', 'Kinh phí công đoàn', 'liability', 'credit'], ['3383', 'Bảo hiểm xã hội', 'liability', 'credit'],
  ['3384', 'Bảo hiểm y tế', 'liability', 'credit'], ['3386', 'Bảo hiểm thất nghiệp', 'liability', 'credit'],
  ['3387', 'Doanh thu chưa thực hiện (gói khám bán trước)', 'liability', 'credit'], ['3388', 'Phải trả, phải nộp khác (chi tiết)', 'liability', 'credit'],
  ['411', 'Vốn đầu tư của chủ sở hữu', 'equity', 'credit'], ['421', 'Lợi nhuận sau thuế chưa phân phối', 'equity', 'credit'],
  ['511', 'Doanh thu bán hàng và cung cấp dịch vụ', 'revenue', 'credit'], ['515', 'Doanh thu hoạt động tài chính', 'revenue', 'credit'],
  ['521', 'Các khoản giảm trừ doanh thu (hoàn tiền)', 'expense', 'debit'],
  ['632', 'Giá vốn hàng bán', 'expense', 'debit'], ['635', 'Chi phí tài chính', 'expense', 'debit'],
  ['642', 'Chi phí quản lý kinh doanh', 'expense', 'debit'], ['6421', 'Chi phí bán hàng (marketing...)', 'expense', 'debit'], ['6422', 'Chi phí quản lý doanh nghiệp', 'expense', 'debit'],
  ['711', 'Thu nhập khác', 'revenue', 'credit'], ['811', 'Chi phí khác', 'expense', 'debit'], ['821', 'Chi phí thuế thu nhập doanh nghiệp', 'expense', 'debit'],
];
const ACC_TYPES = ['asset', 'liability', 'equity', 'revenue', 'expense'];

// Ánh xạ danh mục sổ quỹ -> tài khoản đối ứng với quỹ (111 tiền mặt / 112 tiền gửi). '@other' = chuyển quỹ (đối ứng là quỹ còn lại).
// Danh mục là bản sao của thanh toán/tạm ứng/hoàn tiền (SKIP_CB) KHÔNG ghi lần hai: các nguồn đó có bút toán riêng.
const CASHBOOK_MAP = {
  thu: { thu_khac: '711', thu_ho_cod: '131', thu_doi_tac: '131', ban_goi: '3387', von_dau_ky: '411', rut_ngan_hang: '@other', kiem_ke_thua: '711', dieu_chinh_ca: '711' },
  chi: { marketing: '6421', luong: '6422', mua_hang: '152', thue_mat_bang: '6422', dien_nuoc: '6422', van_phong: '6422', thue_phi: '333', gui_ngan_hang: '@other',
    chi_khac: '6422', hoan_goi: '3387', phi_pos: '6422', kiem_ke_thieu: '811', dieu_chinh_ca: '811', hoan_tam_ung: '131' },
};
const SKIP_CB = { thu: ['thu_vien_phi', 'tam_ung'], chi: ['hoan_tien'] };

const inTx = (db, fn) => (db.raw?.isTransaction ? fn() : db.tx(fn));
const throwFail = (status, msg) => { const e = new Error(msg); e.status = status; throw e; };
const periodOf = (d) => String(d).slice(0, 7);
const isClosed = (db, p) => !!db.get("SELECT 1 FROM fin_periods WHERE period = ? AND status = 'closed'", p);
const nextMonth = (p) => { let [y, m] = p.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${String(m).padStart(2, '0')}`; };
const isPeriod = (p) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p));
const fundAcc = (m) => (m === 'cash' || m === '111' ? '111' : '112');
// Nguồn nằm trong kỳ đã khóa: ghi vào kỳ mở gần nhất sau đó (ngày ghi = ngày 01 của kỳ đó), diễn giải giữ ngày gốc.
function openDateFor(db, date) {
  let p = periodOf(date), n = 0;
  while (isClosed(db, p) && n++ < 600) p = nextMonth(p);
  return p === periodOf(date) ? { date, moved: false } : { date: p + '-01', moved: true };
}

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS fin_accounts(
    code TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('asset','liability','equity','revenue','expense')),
    normal TEXT NOT NULL CHECK(normal IN ('debit','credit')), active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS fin_periods(
    period TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')), closed_by INTEGER, closed_at TEXT, note TEXT);
  CREATE TRIGGER IF NOT EXISTS fin_period_lock BEFORE UPDATE ON fin_periods WHEN OLD.status = 'closed'
    BEGIN SELECT RAISE(ABORT, 'fin_periods: kỳ đã khóa không mở lại'); END;
  CREATE TRIGGER IF NOT EXISTS fin_period_no_delete BEFORE DELETE ON fin_periods BEGIN SELECT RAISE(ABORT, 'fin_periods: không xóa'); END;

  CREATE TABLE IF NOT EXISTS fin_journal(
    id INTEGER PRIMARY KEY, entry_no INTEGER UNIQUE NOT NULL, code TEXT UNIQUE NOT NULL, entry_date TEXT NOT NULL, period TEXT NOT NULL, memo TEXT NOT NULL,
    source_type TEXT, source_id INTEGER, source_code TEXT, kind TEXT NOT NULL DEFAULT 'manual' CHECK(kind IN ('auto','manual','reversal')),
    reversed_of INTEGER REFERENCES fin_journal(id), branch_id INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_fin_journal_date ON fin_journal(entry_date);
  CREATE INDEX IF NOT EXISTS ix_fin_journal_period ON fin_journal(period);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_fin_journal_reversed ON fin_journal(reversed_of) WHERE reversed_of IS NOT NULL;
  CREATE TABLE IF NOT EXISTS fin_journal_lines(
    id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES fin_journal(id), line_no INTEGER NOT NULL, account TEXT NOT NULL REFERENCES fin_accounts(code),
    debit INTEGER NOT NULL DEFAULT 0 CHECK(debit >= 0), credit INTEGER NOT NULL DEFAULT 0 CHECK(credit >= 0), memo TEXT,
    party_type TEXT, party_id INTEGER, party_name TEXT);
  CREATE INDEX IF NOT EXISTS ix_fin_jl_entry ON fin_journal_lines(entry_id);
  CREATE INDEX IF NOT EXISTS ix_fin_jl_account ON fin_journal_lines(account);
  CREATE INDEX IF NOT EXISTS ix_fin_jl_party ON fin_journal_lines(party_type, party_id);
  CREATE TRIGGER IF NOT EXISTS fin_j_no_update BEFORE UPDATE ON fin_journal BEGIN SELECT RAISE(ABORT, 'fin_journal: chỉ thêm, không sửa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_j_no_delete BEFORE DELETE ON fin_journal BEGIN SELECT RAISE(ABORT, 'fin_journal: chỉ thêm, không xóa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_j_closed BEFORE INSERT ON fin_journal WHEN EXISTS (SELECT 1 FROM fin_periods WHERE period = NEW.period AND status = 'closed')
    BEGIN SELECT RAISE(ABORT, 'fin_journal: kỳ kế toán đã khóa, không ghi thêm'); END;
  CREATE TRIGGER IF NOT EXISTS fin_jl_no_update BEFORE UPDATE ON fin_journal_lines BEGIN SELECT RAISE(ABORT, 'fin_journal_lines: chỉ thêm, không sửa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_jl_no_delete BEFORE DELETE ON fin_journal_lines BEGIN SELECT RAISE(ABORT, 'fin_journal_lines: chỉ thêm, không xóa'); END;
  CREATE TRIGGER IF NOT EXISTS fin_jl_closed BEFORE INSERT ON fin_journal_lines
    WHEN EXISTS (SELECT 1 FROM fin_journal j JOIN fin_periods p ON p.period = j.period WHERE j.id = NEW.entry_id AND p.status = 'closed')
    BEGIN SELECT RAISE(ABORT, 'fin_journal_lines: kỳ kế toán đã khóa, không ghi thêm'); END;

  -- Mỗi nguồn chứng từ chỉ sinh bút toán tự động một lần (entry_id NULL = nguồn không cần ghi sổ, vd. bản sao của thanh toán).
  CREATE TABLE IF NOT EXISTS fin_gl_posted(
    source_type TEXT NOT NULL, source_id INTEGER NOT NULL, entry_id INTEGER, posted_at TEXT, UNIQUE(source_type, source_id));
  CREATE TRIGGER IF NOT EXISTS fin_glp_no_update BEFORE UPDATE ON fin_gl_posted BEGIN SELECT RAISE(ABORT, 'fin_gl_posted: chỉ thêm'); END;
  CREATE TRIGGER IF NOT EXISTS fin_glp_no_delete BEFORE DELETE ON fin_gl_posted BEGIN SELECT RAISE(ABORT, 'fin_gl_posted: chỉ thêm'); END;

  -- NS-27: bút toán do dịch vụ khác gửi (nhân sự...) chỉ ghi một lần theo (source, ref); hash để nhận ra gửi lại với nội dung khác.
  CREATE TABLE IF NOT EXISTS fin_ext_posted(
    source TEXT NOT NULL, ref TEXT NOT NULL, entry_id INTEGER NOT NULL REFERENCES fin_journal(id), hash TEXT NOT NULL, posted_at TEXT NOT NULL, UNIQUE(source, ref));
  CREATE TRIGGER IF NOT EXISTS fin_extp_no_update BEFORE UPDATE ON fin_ext_posted BEGIN SELECT RAISE(ABORT, 'fin_ext_posted: chỉ thêm'); END;
  CREATE TRIGGER IF NOT EXISTS fin_extp_no_delete BEFORE DELETE ON fin_ext_posted BEGIN SELECT RAISE(ABORT, 'fin_ext_posted: chỉ thêm'); END;
  `);
  for (const [c, n, t, nm] of ACCOUNTS) db.run('INSERT OR IGNORE INTO fin_accounts(code, name, type, normal) VALUES (?,?,?,?)', c, n, t, nm);
  mgmt.migrate(db);
}

// ---------------------------------------------------------------- ghi bút toán
// e = { date, memo, source_type, source_id, source_code, kind, reversed_of, branch_id, user_id, lines:[{account, debit, credit, memo, party_type, party_id, party_name}] }
function insertEntry(db, e, fail = throwFail) {
  const lines = e.lines || [];
  if (lines.length < 2) fail(400, 'Bút toán cần ít nhất 2 dòng');
  if (!L.isDate(e.date)) fail(400, 'Ngày hạch toán phải dạng YYYY-MM-DD');
  if (String(e.memo || '').trim().length < 3) fail(400, 'Cần diễn giải/lý do bút toán');
  let dr = 0, cr = 0;
  const norm = lines.map((l, i) => {
    const debit = Number(l.debit || 0), credit = Number(l.credit || 0);
    if (!Number.isInteger(debit) || !Number.isInteger(credit) || debit < 0 || credit < 0) fail(400, `Dòng ${i + 1}: số tiền phải là số nguyên VND ≥ 0`);
    if ((debit > 0) === (credit > 0)) fail(400, `Dòng ${i + 1}: mỗi dòng chỉ ghi Nợ hoặc Có (đúng một bên > 0)`);
    const acc = db.get('SELECT code, active FROM fin_accounts WHERE code = ?', String(l.account ?? ''));
    if (!acc) fail(400, `Dòng ${i + 1}: tài khoản ${l.account} không tồn tại`);
    if (!acc.active) fail(400, `Dòng ${i + 1}: tài khoản ${l.account} đã ngưng sử dụng`);
    dr += debit; cr += credit;
    return { account: acc.code, debit, credit, memo: l.memo ? String(l.memo).slice(0, 300) : null, party_type: l.party_type ?? null,
      party_id: l.party_id ?? null, party_name: l.party_name ? String(l.party_name).slice(0, 200) : null };
  });
  if (dr !== cr) fail(400, `Bút toán không cân: tổng Nợ ${dr} khác tổng Có ${cr}`, { debit: dr, credit: cr });
  const period = periodOf(e.date);
  if (isClosed(db, period)) fail(409, `Kỳ kế toán ${period} đã khóa: không ghi thêm`);
  return inTx(db, () => {
    const no = L.nextNumber(db, 'GL'), code = 'BT-' + String(no).padStart(6, '0');
    const id = db.run(`INSERT INTO fin_journal(entry_no, code, entry_date, period, memo, source_type, source_id, source_code, kind, reversed_of, branch_id, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, no, code, e.date, period, String(e.memo).trim().slice(0, 500), e.source_type ?? null, e.source_id ?? null, e.source_code ?? null,
      e.kind || 'manual', e.reversed_of ?? null, e.branch_id ?? 1, e.user_id ?? null, L.nowLocal()).id;
    norm.forEach((l, i) => db.run('INSERT INTO fin_journal_lines(entry_id, line_no, account, debit, credit, memo, party_type, party_id, party_name) VALUES (?,?,?,?,?,?,?,?,?)',
      id, i + 1, l.account, l.debit, l.credit, l.memo, l.party_type, l.party_id, l.party_name));
    return { id, code, entry_no: no, period, debit: dr, credit: cr };
  });
}

function reverseEntry(db, id, o, fail = throwFail) {
  const e = db.get('SELECT * FROM fin_journal WHERE id = ?', id);
  if (!e) fail(404, 'Không thấy bút toán');
  if (e.kind === 'reversal') fail(409, 'Không đảo một bút toán đảo: hãy lập bút toán thủ công mới');
  if (db.get('SELECT 1 FROM fin_journal WHERE reversed_of = ?', id)) fail(409, 'Bút toán đã được đảo');
  const lines = db.all('SELECT * FROM fin_journal_lines WHERE entry_id = ? ORDER BY line_no', id);
  return insertEntry(db, { date: o.date, memo: o.memo, source_type: o.source_type ?? e.source_type, source_id: o.source_id ?? e.source_id, source_code: o.source_code ?? e.source_code,
    kind: 'reversal', reversed_of: id, branch_id: e.branch_id, user_id: o.user_id,
    lines: lines.map(l => ({ account: l.account, debit: l.credit, credit: l.debit, memo: l.memo, party_type: l.party_type, party_id: l.party_id, party_name: l.party_name })) }, fail);
}

// ---------------------------------------------------------------- NS-27: dịch vụ kế toán nhận bút toán từ module khác
// postJournal({ source, ref, date, memo?, lines:[{ account, debit, credit, branch_id?, note? }] }) -> { id, code, entry_no, period, debit, credit, duplicate }
// Chỉ dùng tài khoản đã có trong fin_accounts (không tự tạo); kỳ đã khóa thì từ chối (không dời sang kỳ sau); (source, ref) ghi một lần:
// gửi lại cùng nội dung trả bút toán cũ (duplicate: true), khác nội dung thì 409.
// Tương thích hàng đợi nhân sự (modules/hr/ext.js gửi nguyên kết quả journalOf: { period 'YYYY-MM', lines:[{ account, debit, credit, memo, branch_id }] },
// không kèm source/ref/date): source = 'hr_payroll', date = ngày cuối tháng, ref = period + băm nội dung.
// shortcut: bút toán nhiều chi nhánh ghi vào chi nhánh của dòng đầu có branch_id (sổ chỉ có branch_id ở đầu bút toán); đổi khi cần báo cáo theo dòng.
const lastDayOf = (p) => { const [y, m] = p.split('-').map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
function postJournal(db, o, fail = throwFail) {
  o = o && typeof o === 'object' ? o : {};
  const raw = Array.isArray(o.lines) ? o.lines : [];
  const lines = raw.map(l => ({ account: String(l?.account ?? ''), debit: Number(l?.debit || 0), credit: Number(l?.credit || 0), branch_id: l?.branch_id ?? null, note: l?.note ?? l?.memo ?? null }));
  const hash = require('node:crypto').createHash('sha256').update(JSON.stringify(lines.map(l => [l.account, l.debit, l.credit, l.branch_id, l.note]))).digest('hex');
  let { source, ref, date } = o;
  if (!source && !ref && isPeriod(o.period)) { source = 'hr_payroll'; ref = `${o.period}:${hash.slice(0, 12)}`; date ??= lastDayOf(o.period); }
  source = String(source ?? '').trim(); ref = String(ref ?? '').trim();
  if (!source || source.length > 40) fail(400, 'Thiếu nguồn bút toán (source, tối đa 40 ký tự)');
  if (!ref || ref.length > 100) fail(400, 'Thiếu mã tham chiếu bút toán (ref, tối đa 100 ký tự)');
  const prev = db.get('SELECT p.entry_id, p.hash, j.code, j.entry_no, j.period FROM fin_ext_posted p JOIN fin_journal j ON j.id = p.entry_id WHERE p.source = ? AND p.ref = ?', source, ref);
  if (prev) {
    if (prev.hash !== hash) fail(409, `Bút toán ${source} / ${ref} đã ghi (${prev.code}) với nội dung khác: không ghi đè, hãy dùng bút toán đảo`);
    const t = db.get('SELECT COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c FROM fin_journal_lines WHERE entry_id = ?', prev.entry_id);
    return { id: prev.entry_id, code: prev.code, entry_no: prev.entry_no, period: prev.period, debit: t.d, credit: t.c, duplicate: true };
  }
  if (!L.isDate(date)) fail(400, 'Ngày hạch toán (date) phải dạng YYYY-MM-DD');
  if (lines.length < 2) fail(400, 'Bút toán cần ít nhất 2 dòng');
  const known = new Map(db.all('SELECT code, active FROM fin_accounts').map(a => [a.code, a.active]));
  const missing = [...new Set(lines.map(l => l.account).filter(a => !known.has(a)))], off = [...new Set(lines.map(l => l.account).filter(a => known.get(a) === 0))];
  if (missing.length) fail(400, `Hệ thống tài khoản chưa có tài khoản ${missing.join(', ')}: kế toán cần thêm tài khoản (Sổ cái > Hệ thống tài khoản) rồi gửi lại`);
  if (off.length) fail(400, `Tài khoản ${off.join(', ')} đã ngưng sử dụng: kế toán cần bật lại rồi gửi lại`);
  const branches = [...new Set(lines.map(l => l.branch_id).filter(b => b != null))];
  const branch = branches.length ? Number(branches[0]) : 1;
  if (!Number.isInteger(branch) || !db.get('SELECT 1 FROM branches WHERE id = ?', branch)) fail(400, `Chi nhánh ${branches[0]} không tồn tại`);
  return inTx(db, () => {
    const e = insertEntry(db, { date, memo: String(o.memo || '').trim() || `Bút toán từ ${source} (${ref})`, source_type: source, source_code: ref, kind: 'auto', branch_id: branch,
      lines: lines.map(l => ({ account: l.account, debit: l.debit, credit: l.credit, memo: l.note })) }, fail);
    db.run('INSERT INTO fin_ext_posted(source, ref, entry_id, hash, posted_at) VALUES (?,?,?,?,?)', source, ref, e.id, hash, L.nowLocal());
    return { ...e, duplicate: false };
  });
}

// ---------------------------------------------------------------- bút toán tự động
const { receiptVat } = mgmt;
const thirdParty = (db, rcId) => {
  const t = db.get('SELECT payer_type, ref_id FROM fin_third_party WHERE receipt_id = ?', rcId);
  if (!t) return null;
  const name = t.payer_type === 'company' ? db.get('SELECT company_name n FROM fin_contracts WHERE id = ?', t.ref_id)?.n : db.get('SELECT insurer_name n FROM fin_policies WHERE id = ?', t.ref_id)?.n;
  return { party_type: t.payer_type === 'company' ? 'company' : 'insurer', party_id: t.ref_id, party_name: name || 'Bên thứ ba' };
};

function postAll(db, userId = null) {
  const out = { receipt: 0, receipt_cancel: 0, payment: 0, refund: 0, advance: 0, invoice: 0, invoice_void: 0, cashbook: 0, skipped: 0, unmapped: [] };
  const posted = (t, id) => !!db.get('SELECT 1 FROM fin_gl_posted WHERE source_type = ? AND source_id = ?', t, id);
  const mark = (t, id, entryId) => db.run('INSERT INTO fin_gl_posted(source_type, source_id, entry_id, posted_at) VALUES (?,?,?,?)', t, id, entryId ?? null, L.nowLocal());
  const NOTPOSTED = (t, col) => `NOT EXISTS (SELECT 1 FROM fin_gl_posted g WHERE g.source_type = '${t}' AND g.source_id = ${col})`;
  const auto = (t, id, code, date, memo, branch, lines) => {
    const d = openDateFor(db, String(date).slice(0, 10));
    const e = insertEntry(db, { date: d.date, memo: d.moved ? `${memo} (ngày gốc ${String(date).slice(0, 10)}, kỳ gốc đã khóa)` : memo, source_type: t, source_id: id, source_code: code,
      kind: 'auto', branch_id: branch ?? 1, user_id: userId, lines });
    mark(t, id, e.id); out[t]++; return e;
  };
  const patientParty = (pid) => ({ party_type: 'patient', party_id: pid, party_name: db.get('SELECT full_name n FROM patients WHERE id = ?', pid)?.n ?? null });
  inTx(db, () => {
    // 1. Phiếu thu hiệu lực: Nợ 131 (người bệnh/BHYT/bên thứ ba) / Có 511 + 3331
    for (const rc of db.all(`SELECT * FROM fin_receipts WHERE status = 'active' AND ${NOTPOSTED('receipt', 'fin_receipts.id')} ORDER BY id`)) {
      const v = receiptVat(db, rc);
      if (v.gross <= 0) { mark('receipt', rc.id, null); out.skipped++; continue; }
      const lines = [];
      if (rc.patient_due > 0) lines.push({ account: '131', debit: rc.patient_due, ...patientParty(rc.patient_id), memo: 'Người bệnh phải trả' });
      if (rc.bhyt_pay > 0) lines.push({ account: '131', debit: rc.bhyt_pay, party_type: 'bhyt', party_id: 0, party_name: 'Quỹ BHYT/BHXH', memo: 'BHYT chi trả' });
      if (rc.third_pay > 0) lines.push({ account: '131', debit: rc.third_pay, ...(thirdParty(db, rc.id) || { party_type: 'company', party_id: 0, party_name: 'Bên thứ ba' }), memo: 'Bên thứ ba chi trả' });
      if (v.net > 0) lines.push({ account: '511', credit: v.net, memo: 'Doanh thu khám chữa bệnh/thuốc (chưa VAT)' });
      if (v.vat > 0) lines.push({ account: '3331', credit: v.vat, memo: 'VAT đầu ra' });
      auto('receipt', rc.id, rc.code, rc.created_at, `Phiếu thu ${rc.code}`, rc.branch_id, lines);
    }
    // 2. Thanh toán hiệu lực (loại tạm ứng và khoản chờ đối soát): Nợ 111/112 / Có 131
    for (const p of db.all(`SELECT fin_payments.*, rc.patient_id, rc.code rcode FROM fin_payments JOIN fin_receipts rc ON rc.id = fin_payments.receipt_id
        WHERE fin_payments.kind = 'pay' AND fin_payments.method <> 'advance' AND ${L.PAY_OK} AND ${NOTPOSTED('payment', 'fin_payments.id')} ORDER BY fin_payments.id`)) {
      auto('payment', p.id, p.voucher_no, p.created_at, `Thu tiền ${p.rcode} (${p.method})`, p.branch_id,
        [{ account: fundAcc(p.method), debit: p.amount }, { account: '131', credit: p.amount, ...patientParty(p.patient_id), memo: `Thanh toán ${p.rcode}` }]);
    }
    // 3. Hoàn tiền: Nợ 521 (+ 3331 theo tỷ lệ VAT của phiếu) / Có 111/112
    for (const p of db.all(`SELECT fin_payments.*, rc.code rcode FROM fin_payments JOIN fin_receipts rc ON rc.id = fin_payments.receipt_id
        WHERE fin_payments.kind = 'refund' AND ${NOTPOSTED('refund', 'fin_payments.id')} ORDER BY fin_payments.id`)) {
      const amt = -p.amount, rc = db.get('SELECT * FROM fin_receipts WHERE id = ?', p.receipt_id), v = receiptVat(db, rc);
      const vat = v.gross > 0 ? Math.min(amt, Math.round(amt * v.vat / v.gross)) : 0;
      const lines = [{ account: '521', debit: amt - vat, memo: 'Hoàn tiền người bệnh' }, { account: fundAcc(p.method), credit: amt }];
      if (vat > 0) lines.splice(1, 0, { account: '3331', debit: vat, memo: 'Giảm VAT đầu ra' });
      if (amt > 0) auto('refund', p.id, p.voucher_no, p.created_at, `Hoàn tiền ${p.rcode}`, p.branch_id, lines); else mark('refund', p.id, null);
    }
    // 4. Tạm ứng hiệu lực: Nợ 111/112 / Có 131
    for (const a of db.all(`SELECT * FROM fin_advances WHERE ${L.ADV_OK} AND ${NOTPOSTED('advance', 'fin_advances.id')} ORDER BY id`)) {
      auto('advance', a.id, a.voucher_no, a.created_at, `Tạm ứng viện phí ${a.voucher_no}`, a.branch_id,
        [{ account: fundAcc(a.method), debit: a.amount }, { account: '131', credit: a.amount, ...patientParty(a.patient_id), memo: 'Tạm ứng của người bệnh' }]);
    }
    // 5. Hóa đơn cho nguồn ngoài phiếu thu (đối tác): Nợ 131 / Có 511 + 3331; hóa đơn điều chỉnh âm = bút toán ngược chiều
    for (const inv of db.all('SELECT * FROM fin_invoices WHERE source IS NOT NULL AND number IS NOT NULL ORDER BY id')) {
      if (inv.state === 'issued' && !posted('invoice', inv.id)) {
        const gross = Math.abs(inv.total), vat = Math.min(gross, Math.abs(inv.vat_amount || 0)), net = gross - vat, neg = inv.total < 0;
        if (!gross) { mark('invoice', inv.id, null); out.skipped++; continue; }
        const party = { party_type: inv.source, party_id: inv.source_id, party_name: inv.buyer_name };
        const lines = [{ ...(neg ? { credit: gross } : { debit: gross }), account: '131', ...party }];
        if (net > 0) lines.push({ ...(neg ? { debit: net } : { credit: net }), account: '511' });
        if (vat > 0) lines.push({ ...(neg ? { debit: vat } : { credit: vat }), account: '3331' });
        auto('invoice', inv.id, `${inv.symbol}-${inv.number}`, inv.issued_at || inv.created_at, `Hóa đơn ${inv.symbol}-${inv.number} (${inv.source} #${inv.source_id})`, inv.branch_id, lines);
      } else if ((inv.state === 'cancelled' || inv.state === 'replaced') && posted('invoice', inv.id) && !posted('invoice_void', inv.id)) {
        const orig = db.get("SELECT entry_id FROM fin_gl_posted WHERE source_type = 'invoice' AND source_id = ?", inv.id).entry_id;
        const d = openDateFor(db, L.today());
        const e = orig ? (db.get('SELECT id FROM fin_journal WHERE reversed_of = ?', orig) || reverseEntry(db, orig, { date: d.date, memo: `Đảo bút toán do hóa đơn ${inv.symbol}-${inv.number} ${inv.state === 'cancelled' ? 'bị hủy' : 'bị thay thế'}`, user_id: userId, source_type: 'invoice_void' })) : null;
        mark('invoice_void', inv.id, e?.id ?? null); out.invoice_void++;
      }
    }
    // 6. Phiếu thu đã hủy sau khi ghi sổ: bút toán đảo
    for (const rc of db.all(`SELECT fin_receipts.* FROM fin_receipts WHERE status = 'cancelled' AND EXISTS (SELECT 1 FROM fin_gl_posted g WHERE g.source_type = 'receipt' AND g.source_id = fin_receipts.id AND g.entry_id IS NOT NULL)
        AND ${NOTPOSTED('receipt_cancel', 'fin_receipts.id')}`)) {
      const orig = db.get("SELECT entry_id FROM fin_gl_posted WHERE source_type = 'receipt' AND source_id = ?", rc.id).entry_id;
      const ex = db.get('SELECT id FROM fin_journal WHERE reversed_of = ?', orig);
      const e = ex || reverseEntry(db, orig, { date: openDateFor(db, L.today()).date, memo: `Đảo bút toán do hủy phiếu thu ${rc.code}`, user_id: userId, source_type: 'receipt_cancel' });
      mark('receipt_cancel', rc.id, e.id); out.receipt_cancel++;
    }
    // 7. Phiếu thu/chi nội bộ (sổ quỹ) không phải bản sao của thanh toán/tạm ứng/hoàn tiền
    for (const c of db.all(`SELECT * FROM fin_cashbook WHERE ${NOTPOSTED('cashbook', 'fin_cashbook.id')} ORDER BY id`)) {
      if ((SKIP_CB[c.kind] || []).includes(c.category)) { mark('cashbook', c.id, null); out.skipped++; continue; }
      let acc = CASHBOOK_MAP[c.kind]?.[c.category];
      if (!acc) { out.unmapped.push(c.code); continue; }
      if (acc === '@other') acc = c.fund === 'cash' ? '112' : '111';
      let party = {};
      if (acc === '131') {
        if (c.ref_type === 'advance') { const a = db.get('SELECT patient_id FROM fin_advances WHERE id = ?', c.ref_id); if (a) party = patientParty(a.patient_id); }
        else if (c.ref_type === 'invoice') { const i = db.get('SELECT source, source_id, buyer_name FROM fin_invoices WHERE id = ?', c.ref_id); if (i) party = { party_type: i.source || 'partner', party_id: i.source_id, party_name: i.buyer_name }; }
        else if (c.ref_type === 'cod_handover') party = { party_type: 'cod', party_id: c.ref_id, party_name: `Phiếu nộp thu hộ #${c.ref_id}` };
      }
      const f = fundAcc(c.fund), memo = `${c.kind === 'thu' ? 'Phiếu thu' : 'Phiếu chi'} ${c.code}${c.memo ? ': ' + c.memo : ''}`;
      auto('cashbook', c.id, c.code, c.occurred_at, memo, c.branch_id,
        c.kind === 'thu' ? [{ account: f, debit: c.amount }, { account: acc, credit: c.amount, ...party }] : [{ account: acc, debit: c.amount, ...party }, { account: f, credit: c.amount }]);
    }
  });
  return out;
}

// ---------------------------------------------------------------- routes
function routes(r0, ctx, H) {
  const { db, BOOK } = H;
  const P = '/api/finance';
  ctx.services.accounting = { postJournal: (o) => postJournal(db, o) };   // NS-27
  const r = { get: (p, ro, fn) => r0.get(p, ro, fn), post: (p, ro, fn) => r0.post(p, ro, fn), put: (p, ro, fn) => r0.put(p, ro, fn) };
  const range = (q) => {
    const from = q.query.from || L.today().slice(0, 8) + '01', to = q.query.to || L.today();
    if (!L.isDate(from) || !L.isDate(to)) q.fail(400, 'from/to phải là ngày dạng YYYY-MM-DD');
    return { from, to };
  };
  const csv = (q, rows, cols, name) => q.file(L.toCsv(rows, cols.map(([key, label]) => ({ key, label }))), 'text/csv; charset=utf-8', name);
  const scopeOf = (q, col = 'e.branch_id') => L.reportScope(db, q, col);
  const wrap = (q, fn) => { try { return fn(); } catch (e) { if (e.status) q.fail(e.status, e.message, e.extra); throw e; } };

  // ---- danh mục tài khoản
  r.get(`${P}/gl/accounts`, BOOK, (q) => ({ accounts: db.all('SELECT * FROM fin_accounts ORDER BY code'), cashbook_map: CASHBOOK_MAP }));
  r.post(`${P}/gl/accounts`, BOOK, (q) => {
    const b = q.body;
    if (!/^\d{3,6}$/.test(String(b.code || ''))) q.fail(400, 'Mã tài khoản gồm 3-6 chữ số');
    if (!String(b.name || '').trim()) q.fail(400, 'Thiếu tên tài khoản');
    if (!ACC_TYPES.includes(b.type)) q.fail(400, 'Loại tài khoản: ' + ACC_TYPES.join(' | '));
    if (!['debit', 'credit'].includes(b.normal)) q.fail(400, 'Số dư bình thường: debit | credit');
    if (db.get('SELECT 1 FROM fin_accounts WHERE code = ?', b.code)) q.fail(409, 'Mã tài khoản đã tồn tại');
    db.run('INSERT INTO fin_accounts(code, name, type, normal) VALUES (?,?,?,?)', b.code, String(b.name).trim(), b.type, b.normal);
    q.audit('create', 'gl_account', null, { code: b.code }); return { code: b.code };
  });
  r.put(`${P}/gl/accounts/:code`, BOOK, (q) => {
    const a = db.get('SELECT * FROM fin_accounts WHERE code = ?', q.params.code); if (!a) q.fail(404, 'Không thấy tài khoản');
    if (q.body.name !== undefined) { if (!String(q.body.name).trim()) q.fail(400, 'Thiếu tên'); db.run('UPDATE fin_accounts SET name = ? WHERE code = ?', String(q.body.name).trim(), a.code); }
    if (q.body.active !== undefined) db.run('UPDATE fin_accounts SET active = ? WHERE code = ?', q.body.active ? 1 : 0, a.code);
    q.audit('update', 'gl_account', null, { code: a.code, ...q.body }); return { ok: true };
  });

  // ---- sinh bút toán tự động theo yêu cầu
  r.post(`${P}/gl/post`, BOOK, (q) => {
    const res = wrap(q, () => postAll(db, q.user.id));
    q.audit('gl_post', 'gl_journal', null, res); return res;
  });

  // ---- bút toán thủ công / đảo
  r.post(`${P}/gl/journal`, BOOK, (q) => {
    const b = q.body, date = b.date || L.today();
    if (!Array.isArray(b.lines)) q.fail(400, 'Cần danh sách dòng bút toán');
    if (b.lines.length > 100) q.fail(400, 'Tối đa 100 dòng');
    let branch = q.user.branch_id || 1;
    if (b.branch_id != null) { branch = Number(b.branch_id); if (!L.opHas(db, q, branch)) q.fail(403, 'Chi nhánh nằm ngoài phạm vi của bạn'); }
    const e = wrap(q, () => insertEntry(db, { date, memo: b.memo, source_type: 'manual', kind: 'manual', branch_id: branch, user_id: q.user.id, lines: b.lines }, q.fail));
    q.audit('create', 'gl_journal', e.id, { code: e.code, debit: e.debit, memo: b.memo }); return e;
  });
  r.post(`${P}/gl/journal/:id/reverse`, BOOK, (q) => {
    const id = Number(q.params.id), e = db.get('SELECT * FROM fin_journal WHERE id = ?', id); if (!e) q.fail(404, 'Không thấy bút toán');
    if (!L.opHas(db, q, e.branch_id)) q.fail(403, 'Bút toán thuộc chi nhánh/khu vực khác');
    const why = String(q.body.reason || '').trim(); if (why.length < 5) q.fail(400, 'Cần lý do đảo bút toán');
    const res = wrap(q, () => reverseEntry(db, id, { date: q.body.date || L.today(), memo: `Đảo ${e.code}: ${why}`, user_id: q.user.id }, q.fail));
    q.audit('reverse', 'gl_journal', id, { reversal: res.code, reason: why }); return res;
  });

  // ---- nhật ký chung
  const journalRows = (q, { from, to }, limit) => {
    const sc = scopeOf(q), s = q.query.q ? `%${q.query.q}%` : null;
    const rows = db.all(`SELECT e.* FROM fin_journal e WHERE e.entry_date BETWEEN ? AND ? AND ${sc.sql} AND (? IS NULL OR e.memo LIKE ? OR e.code LIKE ? OR e.source_code LIKE ?)
      AND (? IS NULL OR e.source_type = ?) AND (? IS NULL OR e.kind = ?) ORDER BY e.entry_date, e.id LIMIT ?`, from, to, ...sc.params, s, s, s, s,
      q.query.source_type ?? null, q.query.source_type ?? null, q.query.kind ?? null, q.query.kind ?? null, limit);
    for (const e of rows) e.lines = db.all('SELECT * FROM fin_journal_lines WHERE entry_id = ? ORDER BY line_no', e.id);
    return rows;
  };
  r.get(`${P}/gl/journal`, BOOK, (q) => {
    const rg = range(q); q.audit('view', 'gl_journal', null, { ...rg });
    const rows = journalRows(q, rg, Math.min(Number(q.query.limit) || 300, 2000));
    if (q.query.format === 'csv') {
      const flat = rows.flatMap(e => e.lines.map(l => ({ code: e.code, date: e.entry_date, memo: e.memo, kind: e.kind, src: e.source_code || '', line: l.line_no, account: l.account, debit: l.debit, credit: l.credit, party: l.party_name || '' })));
      return csv(q, flat, [['code', 'Số bút toán'], ['date', 'Ngày'], ['memo', 'Diễn giải'], ['kind', 'Loại'], ['src', 'Chứng từ gốc'], ['line', 'Dòng'], ['account', 'Tài khoản'], ['debit', 'Nợ'], ['credit', 'Có'], ['party', 'Đối tượng']], `nhat-ky-chung-${L.safeName(rg.from)}-${L.safeName(rg.to)}.csv`);
    }
    return { ...rg, entries: rows, note: 'Sổ nhật ký chung: chỉ thêm, sai sót sửa bằng bút toán đảo.' };
  });

  // ---- sổ cái / sổ chi tiết
  const accountOf = (q, code) => {
    if (!/^\d{3,6}$/.test(String(code || ''))) q.fail(400, 'Cần account là mã tài khoản (3-6 chữ số)');
    return db.get('SELECT * FROM fin_accounts WHERE code = ?', code) || q.fail(404, 'Không thấy tài khoản');
  };
  const traceFields = (x) => ({ entry_id: x.entry_id, entry_code: x.ecode, entry_date: x.entry_date, memo: x.l_memo || x.ememo, entry_memo: x.ememo, account: x.account, debit: x.debit, credit: x.credit,
    source_type: x.source_type, source_id: x.source_id, source_code: x.source_code, kind: x.kind, party_type: x.party_type, party_id: x.party_id, party_name: x.party_name });
  function ledger(q, acc, { from, to }, extraSql = '', extraParams = []) {
    const sc = scopeOf(q), like = acc.code + '%', sign = acc.normal === 'debit' ? 1 : -1;
    const base = `FROM fin_journal_lines l JOIN fin_journal e ON e.id = l.entry_id WHERE (l.account = ? OR l.account LIKE ?) AND ${sc.sql}${extraSql}`;
    const opening = sign * db.get(`SELECT COALESCE(SUM(l.debit - l.credit),0) n ${base} AND e.entry_date < ?`, acc.code, like, ...sc.params, ...extraParams, from).n;
    const rows = db.all(`SELECT l.*, l.memo l_memo, e.code ecode, e.entry_date, e.memo ememo, e.source_type, e.source_id, e.source_code, e.kind ${base} AND e.entry_date BETWEEN ? AND ? ORDER BY e.entry_date, e.id, l.line_no`,
      acc.code, like, ...sc.params, ...extraParams, from, to);
    let bal = opening, dr = 0, cr = 0;
    const lines = rows.map(x => { dr += x.debit; cr += x.credit; bal += sign * (x.debit - x.credit); return { ...traceFields(x), balance: bal }; });
    return { account: { code: acc.code, name: acc.name, normal: acc.normal }, from, to, opening, debit: dr, credit: cr, closing: bal, rows: lines };
  }
  const ledgerCols = [['entry_date', 'Ngày'], ['entry_code', 'Số bút toán'], ['source_code', 'Chứng từ gốc'], ['memo', 'Diễn giải'], ['party_name', 'Đối tượng'], ['debit', 'Nợ'], ['credit', 'Có'], ['balance', 'Số dư']];
  r.get(`${P}/gl/ledger`, BOOK, (q) => {
    const rg = range(q), acc = accountOf(q, q.query.account); q.audit('view', 'gl_ledger', null, { account: acc.code, ...rg });
    const res = ledger(q, acc, rg);
    if (q.query.format === 'csv') return csv(q, [{ memo: 'Số dư đầu kỳ', balance: res.opening }, ...res.rows, { memo: 'Cộng phát sinh / số dư cuối kỳ', debit: res.debit, credit: res.credit, balance: res.closing }], ledgerCols, `so-cai-${L.safeName(acc.code)}-${L.safeName(rg.from)}-${L.safeName(rg.to)}.csv`);
    return res;
  });
  r.get(`${P}/gl/subledger`, BOOK, (q) => {
    const rg = range(q), acc = accountOf(q, q.query.account || '131'); q.audit('view', 'gl_subledger', null, { account: acc.code, party: q.query.party ?? null, ...rg });
    let pt = q.query.party_type ?? null, pid = q.query.party_id ?? null;
    if (q.query.party) { const m = String(q.query.party).match(/^([a-z_]+):(\d+)$/); if (!m) q.fail(400, 'party dạng loại:id, vd. patient:12'); pt = m[1]; pid = m[2]; }
    if (pt != null && pid != null) {
      const res = ledger(q, acc, rg, ' AND l.party_type = ? AND l.party_id = ?', [pt, Number(pid)]);
      res.party = { party_type: pt, party_id: Number(pid), party_name: res.rows.find(x => x.party_name)?.party_name ?? null };
      if (q.query.format === 'csv') return csv(q, [{ memo: 'Số dư đầu kỳ', balance: res.opening }, ...res.rows, { memo: 'Cộng phát sinh / số dư cuối kỳ', debit: res.debit, credit: res.credit, balance: res.closing }], ledgerCols, `so-chi-tiet-${L.safeName(acc.code)}-${L.safeName(pt)}-${L.safeName(pid)}.csv`);
      return res;
    }
    // Không chọn đối tượng: tổng hợp theo từng đối tượng
    const sc = scopeOf(q), like = acc.code + '%', sign = acc.normal === 'debit' ? 1 : -1, s = q.query.q ? `%${q.query.q}%` : null;
    const rows = db.all(`SELECT l.party_type, l.party_id, MAX(l.party_name) party_name,
      COALESCE(SUM(CASE WHEN e.entry_date < ? THEN l.debit - l.credit END),0) o, COALESCE(SUM(CASE WHEN e.entry_date BETWEEN ? AND ? THEN l.debit END),0) dr,
      COALESCE(SUM(CASE WHEN e.entry_date BETWEEN ? AND ? THEN l.credit END),0) cr
      FROM fin_journal_lines l JOIN fin_journal e ON e.id = l.entry_id WHERE (l.account = ? OR l.account LIKE ?) AND ${sc.sql} AND e.entry_date <= ? AND l.party_type IS NOT NULL
      AND (? IS NULL OR l.party_name LIKE ?) GROUP BY l.party_type, l.party_id ORDER BY party_name`, rg.from, rg.from, rg.to, rg.from, rg.to, acc.code, like, ...sc.params, rg.to, s, s)
      .map(x => ({ party_type: x.party_type, party_id: x.party_id, party_name: x.party_name, opening: sign * x.o, debit: x.dr, credit: x.cr, closing: sign * x.o + sign * (x.dr - x.cr) }));
    if (q.query.format === 'csv') return csv(q, rows, [['party_type', 'Loại đối tượng'], ['party_name', 'Đối tượng'], ['opening', 'Dư đầu kỳ'], ['debit', 'Phát sinh Nợ'], ['credit', 'Phát sinh Có'], ['closing', 'Dư cuối kỳ']], `cong-no-${L.safeName(acc.code)}.csv`);
    return { account: { code: acc.code, name: acc.name, normal: acc.normal }, ...rg, parties: rows, total_closing: rows.reduce((a, x) => a + x.closing, 0) };
  });

  // ---- bảng cân đối phát sinh
  r.get(`${P}/gl/trial`, BOOK, (q) => {
    const rg = range(q), sc = scopeOf(q); q.audit('view', 'gl_trial', null, rg);
    const rows = db.all(`SELECT l.account code, a.name, a.normal,
      COALESCE(SUM(CASE WHEN e.entry_date < ? THEN l.debit - l.credit END),0) open_net,
      COALESCE(SUM(CASE WHEN e.entry_date BETWEEN ? AND ? THEN l.debit END),0) dr, COALESCE(SUM(CASE WHEN e.entry_date BETWEEN ? AND ? THEN l.credit END),0) cr
      FROM fin_journal_lines l JOIN fin_journal e ON e.id = l.entry_id JOIN fin_accounts a ON a.code = l.account WHERE e.entry_date <= ? AND ${sc.sql}
      GROUP BY l.account ORDER BY l.account`, rg.from, rg.from, rg.to, rg.from, rg.to, rg.to, ...sc.params).map(x => {
      const close = x.open_net + x.dr - x.cr;
      return { code: x.code, name: x.name, open_debit: Math.max(x.open_net, 0), open_credit: Math.max(-x.open_net, 0), debit: x.dr, credit: x.cr, close_debit: Math.max(close, 0), close_credit: Math.max(-close, 0) };
    });
    const sum = (k) => rows.reduce((a, x) => a + x[k], 0);
    const total = { open_debit: sum('open_debit'), open_credit: sum('open_credit'), debit: sum('debit'), credit: sum('credit'), close_debit: sum('close_debit'), close_credit: sum('close_credit') };
    const balanced = total.open_debit === total.open_credit && total.debit === total.credit && total.close_debit === total.close_credit;
    if (q.query.format === 'csv') return csv(q, [...rows, { code: '', name: 'Cộng', ...total }], [['code', 'Tài khoản'], ['name', 'Tên'], ['open_debit', 'Dư đầu kỳ Nợ'], ['open_credit', 'Dư đầu kỳ Có'], ['debit', 'Phát sinh Nợ'], ['credit', 'Phát sinh Có'], ['close_debit', 'Dư cuối kỳ Nợ'], ['close_credit', 'Dư cuối kỳ Có']], `bang-can-doi-phat-sinh-${L.safeName(rg.from)}-${L.safeName(rg.to)}.csv`);
    return { ...rg, rows, total, balanced };
  });

  // ---- truy ngược chứng từ gốc
  const TAB = { receipt: 'fin_billing', receipt_cancel: 'fin_billing', payment: 'fin_billing', refund: 'fin_billing', advance: 'fin_billing', invoice: 'fin_invoices', invoice_void: 'fin_invoices', cashbook: 'fin_cashbook' };
  r.get(`${P}/gl/trace/:entryId`, BOOK, (q) => {
    const e = db.get('SELECT * FROM fin_journal WHERE id = ?', Number(q.params.entryId)); if (!e) q.fail(404, 'Không thấy bút toán');
    if (!q.scope.has(e.branch_id, 'reports')) q.fail(403, 'Bút toán thuộc chi nhánh/khu vực ngoài phạm vi của bạn');
    q.audit('view', 'gl_trace', e.id, { source: e.source_type, source_id: e.source_id });
    const t = e.source_type, id = e.source_id; let doc = null, attachments = [];
    if (id != null) {
      if (t === 'receipt' || t === 'receipt_cancel') doc = db.get('SELECT id, code, created_at, subtotal, bhyt_pay, third_pay, discount, patient_due, status, patient_id, visit_id, branch_id FROM fin_receipts WHERE id = ?', id);
      else if (t === 'payment' || t === 'refund') doc = db.get('SELECT id, voucher_no code, receipt_id, kind, method, amount, created_at, branch_id FROM fin_payments WHERE id = ?', id);
      else if (t === 'advance') doc = db.get('SELECT id, voucher_no code, patient_id, amount, method, created_at, branch_id FROM fin_advances WHERE id = ?', id);
      else if (t === 'invoice' || t === 'invoice_void') doc = db.get('SELECT id, symbol, number, kind, state, total, vat_amount, buyer_name, issued_at, source, source_id, branch_id FROM fin_invoices WHERE id = ?', id);
      else if (t === 'cashbook') {
        doc = db.get('SELECT id, code, kind, fund, category, amount, memo, occurred_at, cost_center, branch_id FROM fin_cashbook WHERE id = ?', id);
        attachments = db.all("SELECT id, filename, mime, size FROM fin_attachments WHERE ref_type = 'cashbook' AND ref_id = ?", id);
      }
    }
    return { entry: e, lines: db.all('SELECT * FROM fin_journal_lines WHERE entry_id = ? ORDER BY line_no', e.id), source: { type: t, id, code: e.source_code, tab: TAB[t] || null, document: doc, attachments },
      reversal_of: e.reversed_of ? db.get('SELECT id, code FROM fin_journal WHERE id = ?', e.reversed_of) : null, reversed_by: db.get('SELECT id, code FROM fin_journal WHERE reversed_of = ?', e.id) || null };
  });

  // ---- kỳ kế toán
  r.get(`${P}/gl/periods`, BOOK, (q) => {
    const sc = scopeOf(q);
    const used = db.all(`SELECT e.period, COUNT(DISTINCT e.id) entries, COALESCE(SUM(l.debit),0) debit, COALESCE(SUM(l.credit),0) credit FROM fin_journal e LEFT JOIN fin_journal_lines l ON l.entry_id = e.id WHERE ${sc.sql} GROUP BY e.period`, ...sc.params);
    const map = new Map(used.map(x => [x.period, x]));
    for (const p of db.all('SELECT period FROM fin_periods')) if (!map.has(p.period)) map.set(p.period, { period: p.period, entries: 0, debit: 0, credit: 0 });
    const cur = L.today().slice(0, 7); if (!map.has(cur)) map.set(cur, { period: cur, entries: 0, debit: 0, credit: 0 });
    return { periods: [...map.values()].sort((a, b) => b.period.localeCompare(a.period)).map(x => ({ ...x, ...(db.get('SELECT status, closed_by, closed_at FROM fin_periods WHERE period = ?', x.period) || { status: 'open', closed_by: null, closed_at: null }) })) };
  });
  r.post(`${P}/gl/periods/:period/close`, BOOK, (q) => {
    const p = q.params.period;
    if (!isPeriod(p)) q.fail(400, 'Kỳ phải dạng YYYY-MM');
    if (p > L.today().slice(0, 7)) q.fail(400, 'Không khóa kỳ trong tương lai');
    if (isClosed(db, p)) q.fail(409, 'Kỳ đã khóa');
    return db.tx(() => {
      const posted = wrap(q, () => postAll(db, q.user.id));   // ghi nốt chứng từ chưa lên sổ trước khi khóa
      const bad = db.all(`SELECT e.id, e.code, COALESCE(SUM(l.debit),0) debit, COALESCE(SUM(l.credit),0) credit, COUNT(l.id) n FROM fin_journal e LEFT JOIN fin_journal_lines l ON l.entry_id = e.id
        WHERE e.period = ? GROUP BY e.id HAVING COALESCE(SUM(l.debit),0) <> COALESCE(SUM(l.credit),0) OR COUNT(l.id) < 2`, p);
      if (bad.length) q.fail(409, `Còn ${bad.length} bút toán không cân trong kỳ ${p}: không khóa được`, { unbalanced: bad });
      db.run("INSERT INTO fin_periods(period, status, closed_by, closed_at, note) VALUES (?, 'closed', ?, ?, ?)", p, q.user.id, L.nowLocal(), q.body.note ?? null);
      q.audit('close', 'gl_period', null, { period: p, posted }); return { period: p, status: 'closed', posted };
    });
  });
}

module.exports = { migrate, routes: (r, ctx, H) => { routes(r, ctx, H); mgmt.routes(r, ctx, H); }, postAll, insertEntry, reverseEntry, taxRateFor: mgmt.taxRateFor, ACCOUNTS, CASHBOOK_MAP };