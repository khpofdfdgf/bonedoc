// Hàm dùng chung của module Giao thuốc: cấu hình, kiểm tra pháp lý, mã nhận hàng, ảnh, phí giao.
// Không giữ trạng thái ở cấp module (một tiến trình chạy nhiều phòng khám).
const crypto = require('node:crypto');

const ACTIVE = ['packed', 'assigned', 'in_transit'];
const FAIL_REASONS = {
  no_answer: 'Không liên lạc được người nhận', wrong_address: 'Sai hoặc không tìm thấy địa chỉ', refused: 'Người nhận từ chối nhận',
  absent: 'Người nhận vắng mặt', wrong_otp: 'Người nhận không có mã nhận hàng', other: 'Lý do khác',
};
const RELATIONS = ['Bản thân', 'Vợ/chồng', 'Cha/mẹ', 'Con', 'Anh/chị/em', 'Người thân khác', 'Hàng xóm', 'Bảo vệ/lễ tân', 'Khác'];
const PHOTO_MAX = 1 << 20;      // 1 MB sau khi giải mã base64
const SIGNATURE_MAX = 300 * 1024;

// Mặc định (mã dùng khi khóa pháp lý q.legal.delivery.* và bảng delivery_config chưa có). Đề xuất khóa: docs/modules/delivery.md.
const DEFAULTS = {
  max_attempts: 3,            // số lần giao tối đa (kể cả lần đầu); hết thì phải hoàn về kho
  otp_max_wrong: 5,           // số lần nhập sai mã nhận hàng trước khi khóa
  otp_ttl_minutes: 1440,      // hạn dùng của mã
  otp_max_sends: 5,           // số lần người giao được yêu cầu gửi lại mã
  otp_hard_max_sends: 10,     // trần cứng số lần gửi mã cho một đơn, tính cả điều phối
  otp_min_gap_seconds: 60,    // chờ tối thiểu giữa hai lần gửi mã cho một đơn
  otp_max_wrong_total: 10,    // trần nhập sai mã cho cả lượt giao (gửi lại mã không đặt lại)
  overdue_hours: 24,          // quá hạn: chưa giao sau số giờ này kể từ lúc tạo (hoặc quá giờ hẹn)
  free_over: 0,               // miễn phí giao khi giá trị đơn >= ngưỡng (0 = không miễn)
  default_fee: 0,             // phí khi không có dòng nào khớp
  require_signature: 0,       // bắt buộc chữ ký người nhận
  photo_retention_days: 90,   // ảnh xác nhận: 90 ngày, cho cấu hình trong [min, max]; ảnh có cờ giữ do khiếu nại không tự xóa
  photo_retention_days_min: 30, photo_retention_days_max: 365,
  signature_retention_days: 365, gps_retention_days: 30,
  records_retention_years: 10,   // phiếu giao (không kèm ảnh) không bị xóa trong thời hạn này; module không có thao tác xóa phiếu
  capture_gps: 0,                // mặc định TẮT; bật thì chỉ lấy tọa độ một lần lúc xác nhận
  photo_required: 1,
  require_pharmacist_release: true, require_valid_rx: true,
  prescription_valid_days: 5,   // GT-24: số ngày hiệu lực của đơn thuốc kể từ ngày kê; chỉnh ở "Phí và cấu hình giao". Khóa pháp lý delivery.prescription_valid_days: chờ xác nhận
  require_signed_rx: 1,         // GT-24: chỉ giao đơn thuốc đã được bác sĩ ký (bệnh án đã ký)
  cold_max_hours: 4,            // GT-25: thời gian vận chuyển tối đa của đơn cần lạnh (giờ), quá thì cảnh báo điều phối. Khóa pháp lý delivery.cold_max_hours: chờ xác nhận
  blocked_control_classes: ['narcotic', 'psychotropic', 'precursor', 'radioactive', 'toxic', 'special_control'],   // luôn chặn; khóa pháp lý chỉ thêm vào
};
const NUMERIC = ['max_attempts', 'otp_max_wrong', 'otp_ttl_minutes', 'otp_max_sends', 'overdue_hours', 'free_over', 'default_fee', 'require_signature', 'photo_retention_days', 'capture_gps', 'prescription_valid_days', 'require_signed_rx', 'cold_max_hours'];
// Cận [min, max] cho các số có ý nghĩa an ninh (B-11): chặn đặt số lần nhập sai / hạn mã tới hàng tỷ làm mã 6 số mất tác dụng.
// shortcut: otp_ttl_minutes tối đa 1440 (= mặc định đang chạy, 24 giờ), không phải 60 như đề xuất rà soát: hạ về 60 sẽ làm cấu hình mặc định không lưu được; chờ người quyết định.
const BOUNDS = {
  max_attempts: [1, 10], otp_max_wrong: [1, 10], otp_ttl_minutes: [1, 1440], otp_max_sends: [1, 10], overdue_hours: [1, 720],
  free_over: [0, 1e9], default_fee: [0, 1e7], photo_retention_days: [1, 3650], cold_max_hours: [1, 72], prescription_valid_days: [1, 365],
  capture_gps: [0, 1], require_signature: [0, 1], require_signed_rx: [0, 1],
};
const COLD_MIN = 2, COLD_MAX = 8;   // khoảng bảo quản lạnh (°C)

function legalOf(legal) {
  const l = typeof legal?.get === 'function' ? legal.get() : legal;
  return l?.delivery || {};
}

// Thứ tự ưu tiên: delivery_config (phòng khám tự chỉnh) > khóa pháp lý delivery.* > mặc định.
function config(db, legal) {
  const L = legalOf(legal), full = typeof legal?.get === 'function' ? legal.get() : legal;
  const c = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (L[k] !== undefined && L[k] !== null) c[k] = L[k];
  if (L.prescription_valid_days == null && full?.prescription?.valid_days != null) c.prescription_valid_days = full.prescription.valid_days;
  for (const r of db.all('SELECT key, value FROM delivery_config')) if (NUMERIC.includes(r.key)) c[r.key] = Number(r.value);
  for (const k of ['max_attempts', 'otp_max_wrong', 'otp_ttl_minutes', 'otp_max_sends']) c[k] = Math.max(BOUNDS[k][0], Math.min(BOUNDS[k][1], Number(c[k]) || DEFAULTS[k]));   // giá trị cũ ngoài cận (lưu trước B-11) vẫn không vượt
  c.photo_retention_days = Math.max(c.photo_retention_days_min, Math.min(c.photo_retention_days_max, c.photo_retention_days));
  c.capture_gps = c.capture_gps && c.capture_gps !== 'false' ? 1 : 0;
  c.require_signed_rx = c.require_signed_rx && c.require_signed_rx !== 'false' ? 1 : 0;
  return c;
}

// Giờ địa phương dạng ISO 'YYYY-MM-DDTHH:mm:ss'.
const localIso = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
const addDays = (iso, n) => localIso(new Date(new Date(iso).getTime() + n * 86400000));
const utcToDate = (s) => new Date(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'));   // CURRENT_TIMESTAMP (UTC)

const maskPhone = (p) => { const s = String(p || ''); return s.length > 4 ? s.slice(0, 3) + '****' + s.slice(-3) : s; };

// ---- Quá hạn: giờ hẹn đã qua, hoặc chưa giao sau overdue_hours kể từ lúc tạo.
function overdueOf(d, cfg, now = new Date()) {
  if (!ACTIVE.includes(d.status)) return false;
  if (d.scheduled_at) return new Date(d.scheduled_at) < now;
  return d.created_at ? now - utcToDate(d.created_at) > cfg.overdue_hours * 3600e3 : false;
}

// ---- Chuỗi lạnh (GT-25)
// Nhiệt độ °C: số, đúng một chữ số thập phân là nhiều nhất (4 hoặc 4.5 hoặc "4,5"), trong khoảng -40..60.
function parseTemp(fail, v, field) {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!/^-?\d{1,2}(\.\d)?$/.test(s)) fail(400, 'Nhập nhiệt độ bằng °C, tối đa một chữ số thập phân (ví dụ 5.5)', { field });
  const n = Number(s);
  if (n < -40 || n > 60) fail(400, 'Nhiệt độ ngoài khoảng đo được (-40 đến 60 °C), kiểm tra lại số liệu', { field });
  return n;
}
const tempOut = (n) => n < COLD_MIN || n > COLD_MAX;
// Thời gian đã vận chuyển (phút) của đơn lạnh: từ lúc nhận hàng đến lúc giao (hoặc đến bây giờ khi còn đang giao).
function transitMinutes(d, now = new Date()) {
  if (!d.picked_at) return null;
  const end = d.delivered_at ? new Date(d.delivered_at) : now;
  return Math.max(0, Math.round((end - new Date(d.picked_at)) / 60000));
}
// Cảnh báo chuỗi lạnh của một đơn (cho điều phối): nhiệt độ ngoài 2-8 °C, quá thời gian vận chuyển.
function coldAlerts(d, cfg, now = new Date()) {
  if (!d.requires_cold) return [];
  const out = [];
  for (const [k, label] of [['pickup', 'lúc nhận'], ['deliver', 'lúc giao']]) {
    const t = d['temp_' + k];
    if (t != null && tempOut(t)) out.push({ code: 'cold_temp_out', when: k, temp: t, reason: d['temp_' + k + '_reason'] || null, message: `Nhiệt độ ${label} ${t} °C, ngoài khoảng ${COLD_MIN}-${COLD_MAX} °C` });
  }
  const m = transitMinutes(d, now);
  if (m != null && m > cfg.cold_max_hours * 60 && ['in_transit', 'delivered'].includes(d.status)) out.push({ code: 'cold_transit_over', minutes: m, message: `Vận chuyển ${Math.floor(m / 60)} giờ ${m % 60} phút, quá ${cfg.cold_max_hours} giờ cho phép với hàng lạnh` });
  return out;
}

// ---- Ảnh: data URL base64, kiểm tra kiểu, chữ ký tệp (magic bytes) và dung lượng.
function checkImage(fail, value, { field, label, max, png = false, required = true }) {
  if (value == null || value === '') { if (required) fail(400, `Thiếu ${label}`, { field }); return null; }
  const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(value));
  if (!m || (m[1] === 'png' && !png)) fail(400, `${label} phải là ảnh ${png ? 'JPEG hoặc PNG' : 'JPEG'} (data URL)`, { field });
  const buf = Buffer.from(m[2], 'base64');
  const okMagic = m[1] === 'jpeg' ? (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) : (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47);
  if (!okMagic) fail(400, `${label} không phải tệp ảnh hợp lệ`, { field });
  if (buf.length > max) fail(413, `${label} quá lớn (tối đa ${Math.round(max / 1024)} KB sau khi thu nhỏ)`, { field });
  return String(value);
}
const coord = (fail, v, lo, hi, field) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) fail(400, 'Tọa độ không hợp lệ', { field });
  return n;
};

// Số di động Việt Nam hợp lệ (cùng quy tắc với cổng SMS): 0 + (3|5|7|8|9) + 8 số; chấp nhận +84 / 84.
const validMobile = (s) => { let p = String(s ?? '').replace(/[\s.\-()]/g, ''); if (p.startsWith('+84')) p = '0' + p.slice(3); else if (/^84\d{9}$/.test(p)) p = '0' + p.slice(2); return /^0(3|5|7|8|9)\d{8}$/.test(p); };

// ---- Mã nhận hàng (6 số). Chỉ lưu băm có khóa; mã gửi qua nhà cung cấp tin nhắn.
const newCode = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');
const otpHash = (cx, deliveryId, code) => cx.blindHash(`dl-otp:${deliveryId}:${String(code).trim()}`);
const sameHash = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Bộ gửi tin. Mặc định 'mock': không gọi mạng, giữ vài tin gần nhất trong bộ nhớ (chỉ để thử). Cần đăng ký SMS brandname / Zalo ZNS
// với nhà cung cấp rồi viết adapter cùng giao diện send({ channel, to, text }).
function makeMessenger() {
  const outbox = [];
  return {
    outbox,
    send({ channel, to, text, delivery_id }) {
      outbox.push({ at: localIso(), channel, to_masked: maskPhone(to), text, delivery_id });
      if (outbox.length > 50) outbox.shift();
      return { ok: true, mode: 'mock' };
    },
  };
}

// ---- Phí giao
function quoteFee(db, cfg, { region_id, distance_km, order_value }) {
  const value = Number(order_value) || 0;
  if (cfg.free_over > 0 && value >= cfg.free_over) return { fee: 0, rule: 'free_over', note: 'Miễn phí theo giá trị đơn' };
  const rules = db.all('SELECT * FROM delivery_fees WHERE active = 1');
  const km = distance_km == null || distance_km === '' ? null : Number(distance_km);
  if (km != null && Number.isFinite(km)) {
    const hit = rules.filter(r => r.kind === 'distance' && km >= (r.km_from ?? 0) && (r.km_to == null || km < r.km_to))
      .sort((a, b) => (b.km_from ?? 0) - (a.km_from ?? 0))[0];
    if (hit) return { fee: hit.fee, rule: 'distance', rule_id: hit.id, note: hit.note || null };
  }
  const reg = rules.find(r => r.kind === 'region' && r.region_id === Number(region_id));
  if (reg) return { fee: reg.fee, rule: 'region', rule_id: reg.id, note: reg.note || null };
  return { fee: cfg.default_fee, rule: 'default', note: 'Phí mặc định' };
}

// ---- Pháp lý: trả về { blocks: [{code, message}], warnings: [...], items: [...] }
//   - không giao thuốc gây nghiện, hướng thần, tiền chất (delivery.blocked_control_classes)
//   - chỉ giao đơn thuốc còn hạn (delivery.prescription_valid_days, mặc định theo prescription.valid_days)
//   - đơn cần bảo quản lạnh: cảnh báo
// Nguồn không phải đơn thuốc: hỏi ctx.services.pharmacy?.deliveryControlClasses?.(q, delivery) nếu dược đăng ký hàm này.
function legalCheck(q, ctx, d, cfg) {
  const blocks = [], warnings = [];
  let items = [];
  const blocked = new Set([...DEFAULTS.blocked_control_classes, ...[].concat(legalOf(ctx.legal).blocked_control_classes || [])]);   // chỉ thêm, không bớt
  const classes = new Set();
  let unknown = false;   // không biết thành phần thuốc: chặn an toàn (GT-23)
  if (d.source_type === 'prescription') {
    const rx = d.source_id ? q.db.get('SELECT id, code, rx_type, issued_at, status FROM prescriptions WHERE id = ?', d.source_id) : null;
    if (!rx) unknown = true;
    else {
      // Chỉ giao thuốc kê đơn từ đơn đã được dược sĩ xuất (delivery.require_pharmacist_release).
      if (cfg.require_pharmacist_release !== false && !['dispensed', 'partially_dispensed'].includes(rx.status)) blocks.push({ code: 'not_dispensed', message: `Đơn thuốc ${rx.code} chưa được dược sĩ xuất thuốc, không giao được` });
      items = q.db.all(`SELECT pi.quantity, pi.unit, dr.name, dr.control_class FROM prescription_items pi
        JOIN drugs dr ON dr.id = pi.drug_id WHERE pi.prescription_id = ? ORDER BY pi.id`, rx.id);
      if (!items.length) unknown = true;
      for (const it of items) classes.add(it.control_class);
      if (['narcotic', 'psychotropic'].includes(rx.rx_type)) classes.add(rx.rx_type);
      // GT-24: đơn phải đã được bác sĩ ký. Đọc qua dịch vụ chỉ đọc của khám bệnh; không có dịch vụ thì không biết nên chặn.
      if (cfg.require_signed_rx) {
        let sg = null;
        try { sg = ctx.services.clinicalSign?.isSigned?.({ kind: 'prescription', id: rx.id }) ?? null; } catch { sg = null; }
        if (!sg) blocks.push({ code: 'rx_sign_unknown', message: `Không kiểm tra được chữ ký của đơn thuốc ${rx.code}, nên chưa giao. Báo quản trị hệ thống` });
        else if (!sg.signed) blocks.push({ code: 'rx_unsigned', message: `Đơn thuốc ${rx.code} chưa được bác sĩ ký (bệnh án chưa ký), không giao được. Nhờ bác sĩ ký bệnh án rồi gán lại` });
      }
      const issued = utcToDate(rx.issued_at);
      const expires = new Date(issued.getFullYear(), issued.getMonth(), issued.getDate() + Number(cfg.prescription_valid_days) + 1);
      if (cfg.require_valid_rx !== false && new Date() >= expires) blocks.push({ code: 'rx_expired', message: `Đơn thuốc ${rx.code} đã quá hạn giá trị (${cfg.prescription_valid_days} ngày kể từ ngày kê)` });
    }
  }
  // Đơn của đối tác mua thuốc: đọc thuốc trong đơn. Bán lẻ: hỏi dược qua ctx.services.pharmacy.deliveryControlClasses (trả mảng, rỗng = biết là không có).
  if (d.source_type === 'partner_order') {
    try {
      items = d.source_id ? q.db.all(`SELECT i.qty AS quantity, dr.unit, dr.name, dr.control_class FROM ph_b2b_order_items i
        JOIN drugs dr ON dr.id = i.drug_id WHERE i.order_id = ? ORDER BY i.id`, d.source_id) : [];
    } catch { items = []; }
    if (!items.length) unknown = true;
    for (const it of items) classes.add(it.control_class);
  }
  let svcKnown = false;
  try {
    const got = ctx.services.pharmacy?.deliveryControlClasses?.(q, d);
    if (Array.isArray(got)) { svcKnown = true; for (const c of got) classes.add(c); }
  } catch { /* dược chưa hỗ trợ */ }
  if (d.source_type === 'retail' && !svcKnown) unknown = true;
  if (unknown) blocks.push({ code: 'unknown_content', message: 'Không xác định được thuốc trong đơn nên chưa kiểm tra được thuốc kiểm soát đặc biệt. Chặn để an toàn: kiểm tra đơn gốc rồi báo quản trị hệ thống' });
  const hit = [...classes].filter(c => blocked.has(c));
  if (hit.length) blocks.push({ code: 'controlled_drug', message: 'Đơn có thuốc gây nghiện, hướng thần hoặc tiền chất: không được giao tận nơi, người bệnh đến nhận trực tiếp', classes: hit });
  if (d.requires_cold) warnings.push({ code: 'cold_chain', message: `Bảo quản lạnh (${COLD_MIN}-${COLD_MAX} °C): dùng thùng giữ lạnh, ghi nhiệt độ lúc nhận và lúc giao, giao trong ${cfg.cold_max_hours} giờ, không để dưới nắng` });
  return { blocks, warnings, items };
}

module.exports = { ACTIVE, FAIL_REASONS, RELATIONS, PHOTO_MAX, SIGNATURE_MAX, DEFAULTS, NUMERIC, BOUNDS, legalOf, config, localIso, addDays, utcToDate, maskPhone,
  COLD_MIN, COLD_MAX, parseTemp, tempOut, transitMinutes, coldAlerts, overdueOf, checkImage, coord, newCode, validMobile, otpHash, sameHash, makeMessenger, quoteFee, legalCheck };
