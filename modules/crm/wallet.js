// Ví voucher của người bệnh trên app (nền tảng gọi qua callTenant, patientId luôn lấy từ pa_links) và "Đổi điểm lấy voucher".
//   ctx.services.crm.wallet = {
//     list({ patientId })                 -> { vouchers, promotions, points }  voucher gắn với khách + mã khách đã lưu; khuyến mãi tự áp dụng đang chạy
//     claim({ patientId, accountId, code }) -> nhập mã: lưu vào ví; mã dùng một lần chưa gắn ai thì GẮN cho khách này (người khác không dùng được nữa)
//     get({ patientId, code })            -> một voucher trong ví (404 nếu không phải của khách này)
//     convertPoints({ patientId, accountId, points }) -> đổi điểm lấy voucher (chỉ khi phòng khám bật)
//   }
// Luật kiểm tra voucher khi tính tiền KHÔNG đổi (checkVoucher trong ext.js): ví chỉ hiển thị và gắn mã, thu ngân vẫn kiểm tra như thường.
// Mô-đun này không tin gì từ trình duyệt bệnh nhân; không trả dữ liệu của khách khác (chỉ voucher gắn với khách hoặc khách đã lưu).
const crypto = require('node:crypto');
const { resolvePatient, patientIds, appAudit } = require('../pa/common');

const SOURCE_LABEL = { manual: 'Voucher của phòng khám', referral: 'Thưởng giới thiệu', birthday: 'Quà sinh nhật', points: 'Đổi từ điểm tích lũy' };
const STATE_LABEL = { active: 'Còn dùng', used: 'Đã dùng', expired: 'Hết hạn', paused: 'Tạm dừng' };
const NOCODE = 'Mã không đúng. Kiểm tra lại từng ký tự hoặc hỏi phòng khám.';
// Cài đặt đổi điểm lấy voucher (settings 'crm.points_voucher'). Mặc định TẮT.
//   step_points điểm đổi được step_vnd đồng. Không dùng VND_PER_POINT vì 1 điểm tích bằng 10.000đ chi tiêu: đổi lại đúng mức đó là hoàn 100% tiền khám.
const DEFAULT_PTS = { enabled: false, step_points: 100, step_vnd: 100000, min_points: 100, voucher_days: 90 };
const vnd = (n) => Math.round(Number(n) || 0).toLocaleString('vi-VN') + 'đ';

function migrate(db) {
  db.exec(`
  -- Mã khách đã nhập và lưu vào ví (mã dùng chung nhiều lượt không gắn riêng cho ai). Mã gắn riêng cho khách nằm ở crm_vouchers.patient_id.
  CREATE TABLE IF NOT EXISTS crm_wallet(
    id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), voucher_id INTEGER NOT NULL REFERENCES crm_vouchers(id),
    saved_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(patient_id, voucher_id));
  `);
}

function routes(r, ctx, H, kit) {
  const { db, fail } = ctx;
  const { STAFF, localDate, addDays, balance } = H;
  const { scopeOf, tiersOf, scopeLabel, isNewPatient } = kit;
  const MGR = ['manager'];

  const ptsCfg = () => {
    let c = {};
    try { c = JSON.parse(db.get("SELECT value FROM settings WHERE key = 'crm.points_voucher'")?.value || '{}') || {}; } catch { c = {}; }
    return { ...DEFAULT_PTS, ...c, enabled: c.enabled === true };
  };
  const intIn = (v, lo, hi, what, field) => {
    const n = Number(v);
    if (v === '' || v == null || !Number.isInteger(n) || n < lo || n > hi) fail(400, `${what} phải là số nguyên từ ${lo.toLocaleString('vi-VN')} đến ${hi.toLocaleString('vi-VN')}`, { field });
    return n;
  };
  const cleanCode = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const mainPatient = (patientId) => resolvePatient(db, patientId) || fail(404, 'Không thấy hồ sơ bệnh nhân ở phòng khám');
  const usedCount = (voucherId) => db.get("SELECT COUNT(*) n FROM crm_voucher_uses WHERE voucher_id = ? AND status = 'used'", voucherId).n;
  const patientUses = (promoId, ids) => db.get(`SELECT COUNT(*) n FROM crm_voucher_uses x JOIN crm_vouchers v ON v.id = x.voucher_id
    WHERE v.promotion_id = ? AND x.patient_id IN (${ids.map(() => '?').join(',')}) AND x.status = 'used'`, promoId, ...ids).n;

  // Trạng thái hiển thị: used > expired > paused > active (voucher đã hủy không hiện).
  function stateOf(v, pr, ids, today) {
    if (usedCount(v.id) >= v.max_uses) return { state: 'used', note: null };
    if (v.expires_at && today > v.expires_at.slice(0, 10)) return { state: 'expired', note: null };
    if (pr.end_date && today > pr.end_date) return { state: 'expired', note: null };
    if (pr.per_patient_max && patientUses(pr.id, ids) >= pr.per_patient_max) return { state: 'used', note: 'Bạn đã dùng hết số lượt của chương trình' };
    if (pr.status !== 'active') return { state: 'paused', note: 'Chương trình đang tạm dừng' };
    if (pr.start_date && today < pr.start_date) return { state: 'paused', note: `Chương trình bắt đầu từ ${pr.start_date}` };
    return { state: 'active', note: null };
  }
  function discountText(pr, v) {
    if (v?.amount_vnd != null) return `Giảm ${vnd(v.amount_vnd)}`;
    if (tiersOf(pr).length) return 'Giảm theo mức mua';
    return pr.kind === 'percent' ? `Giảm ${pr.value}%` : `Giảm ${vnd(pr.value)}`;
  }
  // Điều kiện bằng lời thường.
  function conditionsOf(pr, v) {
    const sc = scopeOf(pr), out = [];
    out.push(sc ? `Áp dụng cho ${scopeLabel(sc)}` : 'Áp dụng cho mọi khoản');
    const tiers = tiersOf(pr);
    if (tiers.length) out.push(tiers.map((t) => `Từ ${vnd(t.min)} giảm ${pr.kind === 'percent' ? t.value + '%' : vnd(t.value)}`).join('; '));
    if (pr.min_amount) out.push(`Đơn tối thiểu ${vnd(pr.min_amount)}`);
    if (pr.kind === 'percent' && pr.max_discount && v?.amount_vnd == null) out.push(`Giảm tối đa ${vnd(pr.max_discount)}`);
    if (pr.per_patient_max) out.push(`Mỗi khách dùng tối đa ${pr.per_patient_max} lần`);
    if (pr.new_patient_only) out.push('Chỉ dành cho khách mới (chưa từng thanh toán ở phòng khám)');
    if (v && v.max_uses === 1) out.push('Dùng một lần');
    return out;
  }
  function view(v, pr, ids, today, saved) {
    const st = stateOf(v, pr, ids, today);
    return {
      code: v.code, program: pr.name, source: v.source, source_label: SOURCE_LABEL[v.source] || (saved ? 'Mã bạn đã lưu' : SOURCE_LABEL.manual),
      discount_text: discountText(pr, v), amount_vnd: v.amount_vnd ?? (pr.kind === 'amount' && !tiersOf(pr).length ? pr.value : null), percent: v.amount_vnd == null && pr.kind === 'percent' && !tiersOf(pr).length ? pr.value : null,
      expires_at: v.expires_at ? v.expires_at.slice(0, 10) : pr.end_date ?? null, state: st.state, state_label: STATE_LABEL[st.state], note: st.note,
      conditions: conditionsOf(pr, v), bound: v.patient_id != null, saved: !!saved,
    };
  }
  const order = { active: 0, paused: 1, used: 2, expired: 3 };
  function walletRows(ids) {
    const ph = ids.map(() => '?').join(',');
    return db.all(`SELECT v.*, 0 AS saved FROM crm_vouchers v WHERE v.patient_id IN (${ph}) AND v.status = 'active' AND v.source <> 'auto'
      UNION SELECT v.*, 1 AS saved FROM crm_wallet w JOIN crm_vouchers v ON v.id = w.voucher_id WHERE w.patient_id IN (${ph}) AND v.status = 'active' AND v.source <> 'auto'
        AND (v.patient_id IS NULL OR v.patient_id IN (${ph}))`, ...ids, ...ids, ...ids);
  }
  function list({ patientId } = {}) {
    const p = mainPatient(patientId), ids = patientIds(db, p.id), today = localDate();
    const seen = new Set(), vouchers = [];
    for (const v of walletRows(ids)) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      const pr = db.get('SELECT * FROM crm_promotions WHERE id = ?', v.promotion_id);
      if (pr) vouchers.push(view(v, pr, ids, today, v.saved));
    }
    vouchers.sort((a, b) => order[a.state] - order[b.state] || String(a.expires_at ?? '9999').localeCompare(String(b.expires_at ?? '9999')) || a.code.localeCompare(b.code));
    const promotions = db.all("SELECT p.*, v.code AS auto_code FROM crm_promotions p JOIN crm_vouchers v ON v.promotion_id = p.id AND v.source = 'auto' WHERE p.auto = 1 AND p.status = 'active'")
      .filter((pr) => (!pr.start_date || today >= pr.start_date) && (!pr.end_date || today <= pr.end_date))
      .map((pr) => ({ program: pr.name, discount_text: discountText(pr, null), until: pr.end_date ?? null, conditions: conditionsOf(pr, null) }));
    const cfg = ptsCfg(), bal = balance(p.id);
    return {
      vouchers: vouchers.slice(0, 100), promotions,
      points: { balance: bal, convert: { enabled: cfg.enabled, step_points: cfg.step_points, step_vnd: cfg.step_vnd, min_points: cfg.min_points, voucher_days: cfg.voucher_days } },
    };
  }
  function get({ patientId, code } = {}) {
    const p = mainPatient(patientId), ids = patientIds(db, p.id), c = cleanCode(code);
    const v = walletRows(ids).find((x) => x.code === c) || fail(404, 'Không thấy voucher trong ví của bạn');
    return view(v, db.get('SELECT * FROM crm_promotions WHERE id = ?', v.promotion_id), ids, localDate(), v.saved);
  }
  // Nhập mã. Mã không có / của khách khác trả CÙNG một thông báo (không cho dò xem mã của ai).
  function claim({ patientId, accountId, code } = {}) {
    const p = mainPatient(patientId), ids = patientIds(db, p.id), today = localDate(), c = cleanCode(code);
    if (c.length < 4 || c.length > 24) fail(400, 'Mã không hợp lệ. Mã gồm chữ và số, ví dụ VC1A2B3C4D5E.', { field: 'code' });
    return db.tx(() => {
      const v = db.get('SELECT * FROM crm_vouchers WHERE code = ?', c);
      if (!v || v.status !== 'active') fail(404, NOCODE, { field: 'code' });
      if (v.source === 'auto') fail(409, 'Đây là khuyến mãi tự áp dụng, không cần nhập mã. Thu ngân sẽ tự áp dụng khi tính tiền.', { field: 'code' });
      if (v.patient_id != null && !ids.includes(v.patient_id)) fail(404, NOCODE, { field: 'code' });   // của khách khác: không nói rõ
      const pr = db.get('SELECT * FROM crm_promotions WHERE id = ?', v.promotion_id);
      const st = stateOf(v, pr, ids, today);
      if (st.state === 'used') fail(409, st.note ? st.note + '.' : 'Mã này đã được dùng hết.', { field: 'code' });
      if (st.state === 'expired') fail(409, `Mã đã hết hạn (${(v.expires_at || pr.end_date || '').slice(0, 10)}).`, { field: 'code' });
      if (st.state === 'paused') fail(409, `${st.note || 'Chương trình đang tạm dừng'}. Thử lại sau hoặc hỏi phòng khám.`, { field: 'code' });
      if (pr.new_patient_only && !isNewPatient(p.id, null)) fail(409, 'Mã chỉ dành cho khách mới (chưa từng thanh toán ở phòng khám).', { field: 'code' });
      let bound = v.patient_id != null, already = false;
      if (bound) already = true;   // voucher đã gắn với khách này (phát riêng, thưởng giới thiệu, đổi điểm...): đã có sẵn trong ví
      else if (v.max_uses === 1) {
        // Mã dùng một lần chưa gắn ai: gắn cho khách này, người khác không dùng được nữa. UPDATE có điều kiện chống hai người nhập cùng lúc.
        if (!db.run('UPDATE crm_vouchers SET patient_id = ? WHERE id = ? AND patient_id IS NULL', p.id, v.id).changes) fail(404, NOCODE, { field: 'code' });
        bound = true;
      } else {
        already = !!db.get('SELECT 1 FROM crm_wallet WHERE patient_id = ? AND voucher_id = ?', p.id, v.id);
        db.run('INSERT OR IGNORE INTO crm_wallet(patient_id, voucher_id) VALUES (?,?)', p.id, v.id);   // mã dùng chung nhiều lượt: chỉ lưu vào ví
      }
      if (!already) appAudit(db, 'voucher_claim', 'crm_voucher', v.id, { account_id: accountId ?? null, patient_id: p.id, bound });
      const fresh = db.get('SELECT * FROM crm_vouchers WHERE id = ?', v.id);
      return { ok: true, already, bound, voucher: view(fresh, pr, ids, today, !bound) };
    });
  }
  // Đổi điểm lấy voucher: một giao dịch (kiểm số dư, sổ điểm, voucher). Chỉ khi phòng khám bật.
  function systemPromo() {
    return db.get("SELECT id FROM crm_promotions WHERE system = 'points'")?.id
      ?? db.run("INSERT INTO crm_promotions(name, kind, value, min_amount, status, system) VALUES ('Đổi điểm lấy voucher', 'amount', 1, 0, 'active', 'points')").id;
  }
  function convertPoints({ patientId, accountId, points } = {}) {
    const cfg = ptsCfg();
    if (!cfg.enabled) fail(409, 'Phòng khám chưa bật tính năng đổi điểm lấy voucher.');
    const p = mainPatient(patientId), pts = Number(points);
    if (!Number.isInteger(pts) || pts <= 0) fail(400, 'Số điểm không hợp lệ', { field: 'points' });
    if (pts < cfg.min_points) fail(400, `Cần đổi ít nhất ${cfg.min_points.toLocaleString('vi-VN')} điểm`, { field: 'points' });
    if (pts % cfg.step_points !== 0) fail(400, `Số điểm đổi phải là bội của ${cfg.step_points.toLocaleString('vi-VN')} (mỗi ${cfg.step_points.toLocaleString('vi-VN')} điểm được ${vnd(cfg.step_vnd)})`, { field: 'points' });
    const amount = pts / cfg.step_points * cfg.step_vnd;
    const out = db.tx(() => {
      const bal = balance(p.id);
      if (bal < pts) fail(409, `Điểm không đủ: bạn có ${bal.toLocaleString('vi-VN')} điểm, cần ${pts.toLocaleString('vi-VN')} điểm`, { field: 'points' });
      const code = 'DP' + crypto.randomBytes(5).toString('hex').toUpperCase(), exp = localDate(addDays(new Date(), cfg.voucher_days));
      const vid = db.run("INSERT INTO crm_vouchers(code, promotion_id, patient_id, expires_at, max_uses, source, source_key, amount_vnd) VALUES (?,?,?,?,1,'points',?,?)",
        code, systemPromo(), p.id, exp, `points:${p.id}:${code}`, amount).id;
      db.run("INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, reason) VALUES (?,?,'redeem',?,?)", p.id, -pts, code, `Đổi ${pts} điểm lấy voucher ${vnd(amount)}`);
      appAudit(db, 'points_to_voucher', 'crm_voucher', vid, { account_id: accountId ?? null, patient_id: p.id, points: pts, amount_vnd: amount });
      return { code, amount_vnd: amount, points: pts, expires_at: exp, balance: balance(p.id) };
    });
    return out;
  }
  ctx.services.crm = Object.assign(ctx.services.crm || {}, { wallet: { list, claim, get, convertPoints } });

  // ---- Quản lý: cài đặt đổi điểm lấy voucher (tab Khuyến mãi và voucher ở Chiến dịch) ----
  r.get('/api/crm/points-voucher-config', STAFF, () => {
    const c = ptsCfg();
    const n = db.get("SELECT COUNT(*) n, COALESCE(SUM(amount_vnd),0) s FROM crm_vouchers WHERE source = 'points'");
    return { ...c, issued: n.n, issued_vnd: n.s, earn_note: 'Khách tích 1 điểm cho mỗi 10.000đ thanh toán (nhân hệ số hạng thẻ)' };
  });
  r.put('/api/crm/points-voucher-config', MGR, (q) => {
    const b = q.body, c = ptsCfg();
    if (b.enabled !== undefined) c.enabled = b.enabled === true || b.enabled === 1 || b.enabled === '1';
    if (b.step_points !== undefined) c.step_points = intIn(b.step_points, 1, 100000, 'Số điểm mỗi bậc đổi', 'step_points');
    if (b.step_vnd !== undefined) c.step_vnd = intIn(b.step_vnd, 1000, 1e8, 'Giá trị mỗi bậc (đ)', 'step_vnd');
    if (b.min_points !== undefined) c.min_points = intIn(b.min_points, 1, 1e6, 'Số điểm tối thiểu', 'min_points');
    if (b.voucher_days !== undefined) c.voucher_days = intIn(b.voucher_days, 7, 365, 'Hạn voucher (ngày)', 'voucher_days');
    if (c.min_points < c.step_points) c.min_points = c.step_points;
    const out = { enabled: c.enabled, step_points: c.step_points, step_vnd: c.step_vnd, min_points: c.min_points, voucher_days: c.voucher_days };
    db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('crm.points_voucher', ?)", JSON.stringify(out));
    if (out.enabled) systemPromo();
    q.audit('update', 'crm_points_voucher_config', null, out);
    return out;
  });
}

module.exports = { migrate, routes, DEFAULT_PTS };
