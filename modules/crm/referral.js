// Người giới thiệu (chương trình giới thiệu khách): CHỈ cho khách hàng (người thường). Không áp dụng cho bác sĩ, nhân viên, đối tác
// (Luật Khám bệnh, chữa bệnh 2023 Điều 7 khoản 9 cấm giới thiệu người bệnh để trục lợi; phần thưởng cho người hành nghề không làm).
//
// - Lễ tân ghi "khách mới A do B giới thiệu" (mỗi khách mới một người giới thiệu; khách mới = chưa thanh toán ở phòng khám, trừ hôm nay).
// - Lần thanh toán đầu của khách mới (phiếu thu đã thu đủ hoặc bán gói; từ "số tiền tối thiểu") -> thưởng n% số tiền đó cho B:
//     voucher: hệ thống tự tạo voucher riêng của B (số tiền cố định, dùng một lần, có hạn) - thu ngân thấy gợi ý "Áp dụng" ở lần sau;
//     cash: tiền thưởng chờ chi - thu ngân bấm "Chi tiền" (phiếu chi ở sổ quỹ, module tài chính).
// - Khách mới hoàn tiền / hủy giao dịch tính thưởng: thưởng chưa dùng / chưa chi thì hủy (chờ giao dịch sau); đã dùng / đã chi thì đánh dấu để quản lý xem.
// Cấu hình (settings 'crm.referral'): { enabled, mode: voucher|cash, pct, max_vnd, min_amount, voucher_days }. Mặc định TẮT.
// Dịch vụ cho tài chính: ctx.services.referrals = { sync(q, patientId), cashDue(q), cashDueOne(q, id), markPaid(q, id, voucherNo) }.
const crypto = require('node:crypto');

const DEFAULT_CFG = { enabled: false, mode: 'voucher', pct: 10, max_vnd: null, min_amount: 0, voucher_days: 90 };
const MODES = { voucher: 'Voucher giảm giá lần sau', cash: 'Tiền mặt' };

function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS crm_referrals(
    id INTEGER PRIMARY KEY,
    referrer_id INTEGER NOT NULL REFERENCES patients(id),         -- người giới thiệu (khách hàng)
    referee_id INTEGER NOT NULL UNIQUE REFERENCES patients(id),   -- khách mới được giới thiệu: mỗi khách một người giới thiệu
    status TEXT NOT NULL DEFAULT 'waiting',                       -- waiting: chờ khách mới thanh toán | rewarded: đã có thưởng | paid: đã chi tiền
    mode TEXT, pct INTEGER, base_vnd INTEGER, reward_vnd INTEGER, -- cách thưởng, % và số tiền lúc tính thưởng
    source_kind TEXT, source_id INTEGER, source_ref TEXT,         -- giao dịch tính thưởng: receipt (phiếu thu) | package_sale (bán gói)
    voucher_id INTEGER, rewarded_at TEXT,
    paid_at TEXT, paid_by INTEGER, paid_voucher_no TEXT,          -- chi tiền: số phiếu chi ở sổ quỹ
    flag TEXT,                                                    -- cảnh báo cho quản lý, vd. khách mới hoàn tiền sau khi đã dùng / chi thưởng
    note TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX IF NOT EXISTS ix_crm_ref_referrer ON crm_referrals(referrer_id, id);
  `);
}

function routes(r, ctx, H) {
  const { db, fail } = ctx;
  const { STAFF, getPatient, tableExists, localDate, addDays } = H;
  const MGR = ['manager'];
  const nowIso = () => new Date().toISOString();
  const intIn = (v, lo, hi, what, field) => {
    const n = Number(v);
    if (v === '' || v == null || !Number.isInteger(n) || n < lo || n > hi) fail(400, `${what} phải là số nguyên từ ${lo.toLocaleString('vi-VN')} đến ${hi.toLocaleString('vi-VN')}`, { field });
    return n;
  };
  const cfgOf = () => {
    let c = {};
    try { c = JSON.parse(db.get("SELECT value FROM settings WHERE key = 'crm.referral'")?.value || '{}') || {}; } catch { c = {}; }
    return { ...DEFAULT_CFG, ...c };
  };

  // Tài khoản nhân viên / chủ / đối tác có cùng SĐT với hồ sơ khách: không phải "người thường".
  const isStaff = (patientId) => !!db.get(`SELECT 1 FROM users u WHERE u.active = 1 AND u.phone_hash IS NOT NULL
    AND u.phone_hash = (SELECT phone_hash FROM patients WHERE id = ?)`, patientId);
  // Mã khách hàng (không phân biệt hoa thường) hoặc SĐT (đúng một hồ sơ).
  function findPatient(q, s, what, field) {
    const v = String(s ?? '').trim();
    if (!v) fail(400, `Nhập mã khách hàng hoặc số điện thoại của ${what}`, { field });
    let rows = db.all('SELECT id FROM patients WHERE upper(code) = upper(?) AND deleted_at IS NULL', v);
    if (!rows.length && /^\+?[\d .-]{8,20}$/.test(v)) rows = db.all('SELECT id FROM patients WHERE phone_hash = ph_hash(?) AND deleted_at IS NULL AND merged_into IS NULL', v);
    if (!rows.length) fail(404, `Không thấy ${what} theo mã khách hàng hoặc số điện thoại này`, { field });
    if (rows.length > 1) fail(409, `Số điện thoại này có ${rows.length} hồ sơ: nhập mã khách hàng của ${what}`, { field });
    return getPatient(rows[0].id, q);
  }

  // Các lần thanh toán còn hiệu lực của khách, cũ trước: phiếu thu đã thu đủ, không hoàn tiền; gói đã bán chưa hoàn.
  const payView = () => (db.get("SELECT 1 FROM sqlite_master WHERE type = 'view' AND name = 'fin_payments_effective'") ? 'fin_payments_effective' : 'fin_payments');
  const receiptOk = (rc) => {
    if (!rc || rc.status !== 'active' || !(rc.patient_due > 0) || !tableExists('fin_payments')) return false;
    const p = db.get(`SELECT COALESCE(SUM(CASE WHEN kind = 'pay' THEN amount ELSE 0 END),0) paid, COALESCE(SUM(CASE WHEN kind = 'refund' THEN amount ELSE 0 END),0) refunded
      FROM ${payView()} WHERE receipt_id = ?`, rc.id);
    return p.refunded === 0 && p.paid >= rc.patient_due;
  };
  function purchases(pid) {
    const out = [];
    if (tableExists('fin_receipts')) for (const rc of db.all("SELECT id, code, status, patient_due, created_at FROM fin_receipts WHERE patient_id = ? AND status = 'active' AND patient_due > 0 ORDER BY id", pid))
      if (receiptOk(rc)) out.push({ kind: 'receipt', id: rc.id, ref: rc.code, amount: rc.patient_due, at: rc.created_at });
    if (tableExists('fin_package_sales')) for (const s of db.all("SELECT id, voucher_no, price, sold_at FROM fin_package_sales WHERE patient_id = ? AND status <> 'refunded' AND price > 0 ORDER BY id", pid))
      out.push({ kind: 'package_sale', id: s.id, ref: s.voucher_no, amount: s.price, at: s.sold_at });
    return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  }
  const sourceOk = (x) => (x.source_kind === 'receipt' ? receiptOk(db.get('SELECT * FROM fin_receipts WHERE id = ?', x.source_id))
    : x.source_kind === 'package_sale' ? db.get('SELECT status FROM fin_package_sales WHERE id = ?', x.source_id)?.status === 'active' : true);
  // Chương trình hệ thống chứa voucher thưởng (số tiền riêng từng mã: crm_vouchers.amount_vnd).
  const systemPromo = () => db.get("SELECT id FROM crm_promotions WHERE system = 'referral'")?.id
    ?? db.run("INSERT INTO crm_promotions(name, kind, value, min_amount, status, system) VALUES ('Thưởng giới thiệu', 'amount', 1, 0, 'active', 'referral')").id;
  const row = (id) => db.get('SELECT * FROM crm_referrals WHERE id = ?', id);

  // Xét lại một giới thiệu: có thưởng khi khách mới thanh toán; giao dịch tính thưởng bị hoàn / hủy thì gỡ thưởng nếu còn gỡ được.
  function syncOne(q, x) {
    const c = cfgOf();
    if (x.status === 'waiting') {
      if (!c.enabled) return x;
      const p = purchases(x.referee_id).find((b) => b.amount >= (c.min_amount || 0));
      if (!p) return x;
      let reward = Math.floor(p.amount * c.pct / 100 / 1000) * 1000;   // làm tròn xuống nghìn đồng
      if (c.max_vnd) reward = Math.min(reward, c.max_vnd);
      if (reward < 1000) return x;
      return db.tx(() => {
        const cur = row(x.id); if (cur.status !== 'waiting') return cur;   // đã có người xét trước
        let voucherId = null;
        if (c.mode === 'voucher') {
          voucherId = db.run("INSERT INTO crm_vouchers(code, promotion_id, patient_id, expires_at, max_uses, source, source_key, created_by, amount_vnd) VALUES (?,?,?,?,1,'referral',?,?,?)",
            'GT' + crypto.randomBytes(4).toString('hex').toUpperCase(), systemPromo(), x.referrer_id, localDate(addDays(new Date(), c.voucher_days)),
            `ref:${x.id}:${Date.now()}`, q?.user?.id ?? null, reward).id;
        }
        db.run(`UPDATE crm_referrals SET status = 'rewarded', mode = ?, pct = ?, base_vnd = ?, reward_vnd = ?, source_kind = ?, source_id = ?, source_ref = ?, voucher_id = ?, rewarded_at = ?, flag = NULL
          WHERE id = ?`, c.mode, c.pct, p.amount, reward, p.kind, p.id, p.ref, voucherId, nowIso(), x.id);
        q?.audit?.('reward', 'crm_referral', x.id, { mode: c.mode, reward, source: p.ref });
        return row(x.id);
      });
    }
    if ((x.status === 'rewarded' || x.status === 'paid') && !sourceOk(x)) {
      const used = x.voucher_id ? db.get("SELECT COUNT(*) n FROM crm_voucher_uses WHERE voucher_id = ? AND status = 'used'", x.voucher_id).n : 0;
      if (x.status === 'rewarded' && !used) {   // chưa dùng / chưa chi: gỡ thưởng, chờ lần thanh toán sau
        return db.tx(() => {
          if (x.voucher_id) db.run("UPDATE crm_vouchers SET status = 'cancelled' WHERE id = ? AND status = 'active'", x.voucher_id);
          db.run(`UPDATE crm_referrals SET status = 'waiting', mode = NULL, pct = NULL, base_vnd = NULL, reward_vnd = NULL, source_kind = NULL, source_id = NULL, source_ref = NULL,
            voucher_id = NULL, rewarded_at = NULL, flag = ? WHERE id = ?`, `Đã gỡ thưởng vì ${x.source_ref} bị hoàn / hủy`, x.id);
          q?.audit?.('reward_revoke', 'crm_referral', x.id, { source: x.source_ref });
          return row(x.id);
        });
      }
      const flag = `${x.source_ref} đã hoàn / hủy sau khi thưởng ${x.status === 'paid' ? 'đã chi' : 'đã dùng'}`;
      if (x.flag !== flag) { db.run('UPDATE crm_referrals SET flag = ? WHERE id = ?', flag, x.id); q?.audit?.('reward_flag', 'crm_referral', x.id, { source: x.source_ref }); }
      return row(x.id);
    }
    return x;
  }
  const syncPatient = (q, pid) => { for (const x of db.all("SELECT * FROM crm_referrals WHERE referee_id = ? AND status IN ('waiting','rewarded','paid')", Number(pid))) syncOne(q, x); };

  const view = (x) => ({ ...x, mode_label: x.mode ? MODES[x.mode] : null });
  const listSql = `SELECT x.*, rr.code AS referrer_code, rr.full_name AS referrer_name, ee.code AS referee_code, ee.full_name AS referee_name,
      v.code AS voucher_code, v.expires_at AS voucher_expires, v.status AS voucher_status,
      (SELECT COUNT(*) FROM crm_voucher_uses u WHERE u.voucher_id = x.voucher_id AND u.status = 'used') AS voucher_used
    FROM crm_referrals x JOIN patients rr ON rr.id = x.referrer_id JOIN patients ee ON ee.id = x.referee_id LEFT JOIN crm_vouchers v ON v.id = x.voucher_id`;

  r.get('/api/crm/referral-config', STAFF, () => ({ ...cfgOf(), modes: MODES }));
  r.put('/api/crm/referral-config', MGR, (q) => {
    const b = q.body, c = cfgOf();
    if (b.enabled !== undefined) c.enabled = b.enabled === true || b.enabled === 1 || b.enabled === '1';
    if (b.mode !== undefined) { if (!MODES[b.mode]) fail(400, 'Cách thưởng: voucher (giảm giá lần sau) hoặc cash (tiền mặt)', { field: 'mode' }); c.mode = b.mode; }
    if (b.pct !== undefined) c.pct = intIn(b.pct, 1, 50, 'Phần trăm thưởng', 'pct');
    if (b.max_vnd !== undefined) c.max_vnd = b.max_vnd === null || b.max_vnd === '' ? null : intIn(b.max_vnd, 1000, 1e9, 'Thưởng tối đa', 'max_vnd');
    if (b.min_amount !== undefined) c.min_amount = b.min_amount === null || b.min_amount === '' ? 0 : intIn(b.min_amount, 0, 1e10, 'Số tiền tối thiểu', 'min_amount');
    if (b.voucher_days !== undefined) c.voucher_days = intIn(b.voucher_days, 7, 365, 'Hạn voucher (ngày)', 'voucher_days');
    const { enabled, mode, pct, max_vnd, min_amount, voucher_days } = c;
    const out = { enabled, mode, pct, max_vnd, min_amount, voucher_days };
    db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('crm.referral', ?)", JSON.stringify(out));
    q.audit('update', 'crm_referral_config', null, out);
    return { ...out, modes: MODES };
  });

  r.post('/api/crm/referrals', STAFF, (q) => {
    const c = cfgOf(), b = q.body;
    if (!c.enabled) fail(409, 'Chương trình giới thiệu đang tắt. Quản lý bật ở Chiến dịch > Người giới thiệu.');
    const referee = b.referee_id != null ? getPatient(b.referee_id, q) : findPatient(q, b.referee, 'khách mới', 'referee');
    const referrer = b.referrer_id != null ? getPatient(b.referrer_id, q) : findPatient(q, b.referrer, 'người giới thiệu', 'referrer');
    if (referrer.id === referee.id) fail(400, 'Khách không tự giới thiệu chính mình', { field: 'referrer' });
    if (referrer.merged_into || referee.merged_into) fail(409, 'Hồ sơ đã gộp vào hồ sơ khác: dùng hồ sơ chính');
    if (isStaff(referrer.id)) fail(409, 'Người giới thiệu trùng số điện thoại với tài khoản nhân viên hoặc đối tác. Chương trình chỉ dành cho khách hàng, không áp dụng cho bác sĩ, nhân viên.', { field: 'referrer' });
    if (db.get('SELECT 1 FROM crm_referrals WHERE referee_id = ?', referee.id)) fail(409, 'Khách này đã có người giới thiệu', { field: 'referee' });
    const first = purchases(referee.id)[0];
    if (first && String(first.at).slice(0, 10) < localDate()) fail(409, `Khách đã thanh toán ở phòng khám từ ${String(first.at).slice(0, 10)}: chỉ ghi người giới thiệu cho khách mới`, { field: 'referee' });
    const id = db.run('INSERT INTO crm_referrals(referrer_id, referee_id, note, created_by) VALUES (?,?,?,?)', referrer.id, referee.id, String(b.note || '').trim().slice(0, 200) || null, q.user.id).id;
    q.audit('create', 'crm_referral', id, { referrer: referrer.id, referee: referee.id });
    syncOne(q, row(id));   // khách mới đã thanh toán hôm nay thì có thưởng ngay
    return view(db.get(`${listSql} WHERE x.id = ?`, id));
  });
  r.get('/api/crm/referrals', STAFF, (q) => {
    for (const x of db.all("SELECT * FROM crm_referrals WHERE status IN ('waiting','rewarded','paid') ORDER BY id DESC LIMIT 500")) syncOne(q, x);   // bù lần thanh toán chưa kịp xét
    const sc = q.scope.sql('ee.branch_id', 'patients'), st = q.query.status || null, pid = q.query.patient_id ? Number(q.query.patient_id) : null;
    const rows = db.all(`${listSql} WHERE ${sc.sql} AND (? IS NULL OR x.status = ?) AND (? IS NULL OR x.referrer_id = ? OR x.referee_id = ?) ORDER BY x.id DESC LIMIT 300`,
      ...sc.params, st, st, pid, pid, pid).map(view);
    q.audit('read', 'crm_referrals', null, { status: st, patient_id: pid });
    const sum = (f) => rows.filter(f).reduce((s, x) => s + (x.reward_vnd || 0), 0);
    return { config: { ...cfgOf(), modes: MODES }, rows,
      totals: { count: rows.length, waiting: rows.filter((x) => x.status === 'waiting').length, voucher_vnd: sum((x) => x.mode === 'voucher'), cash_due_vnd: sum((x) => x.mode === 'cash' && x.status === 'rewarded'), cash_paid_vnd: sum((x) => x.status === 'paid') } };
  });
  r.del('/api/crm/referrals/:id', MGR, (q) => {
    const x = row(Number(q.params.id)) || fail(404, 'Không thấy giới thiệu');
    getPatient(x.referee_id, q);   // phạm vi khu vực
    if (x.status !== 'waiting') fail(409, 'Đã có thưởng: không xóa được');
    db.run('DELETE FROM crm_referrals WHERE id = ?', x.id);
    q.audit('delete', 'crm_referral', x.id, { referrer: x.referrer_id, referee: x.referee_id });
    return { ok: true };
  });

  // Tài chính: thưởng tiền chờ chi (thu ngân), chi xong thì đánh dấu đã chi (trong giao dịch ghi sổ quỹ).
  const cashOne = (q, id) => {
    const x = db.get(`${listSql} WHERE x.id = ?`, Number(id)) || fail(404, 'Không thấy thưởng giới thiệu');
    if (q.scope && !q.scope.has(db.get('SELECT branch_id FROM patients WHERE id = ?', x.referee_id)?.branch_id, 'patients')) fail(403, 'Khách thuộc khu vực bạn chưa được cấp quyền xem');
    syncOne(q, x);
    const y = db.get(`${listSql} WHERE x.id = ?`, x.id);
    if (y.mode !== 'cash' || y.status !== 'rewarded') fail(409, y.status === 'paid' ? `Đã chi (phiếu ${y.paid_voucher_no})` : 'Không phải thưởng tiền đang chờ chi');
    return view(y);
  };
  ctx.services.referrals = {
    sync: (q, patientId) => syncPatient(q, patientId),
    cashDue: (q) => {
      for (const x of db.all("SELECT * FROM crm_referrals WHERE mode = 'cash' AND status = 'rewarded'")) syncOne(q, x);
      const sc = q.scope.sql('ee.branch_id', 'patients');
      return db.all(`${listSql} WHERE x.mode = 'cash' AND x.status = 'rewarded' AND ${sc.sql} ORDER BY x.id`, ...sc.params).map(view);
    },
    cashDueOne: cashOne,
    markPaid: (q, id, voucherNo) => {
      if (!db.run("UPDATE crm_referrals SET status = 'paid', paid_at = ?, paid_by = ?, paid_voucher_no = ? WHERE id = ? AND status = 'rewarded' AND mode = 'cash'", nowIso(), q.user.id, voucherNo, Number(id)).changes)
        fail(409, 'Thưởng đã được chi hoặc không còn chờ chi');
      q.audit('reward_paid', 'crm_referral', id, { voucher: voucherNo });
      return { ok: true };
    },
  };
}

module.exports = { migrate, routes, DEFAULT_CFG, MODES };
