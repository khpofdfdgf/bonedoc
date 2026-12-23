// Phần thuần của cổng SMS (không gọi mạng, không CSDL): chuẩn hóa số di động VN, bỏ dấu, đếm đoạn tin, mẫu tin,
// luật tin quảng cáo, và cách gọi / đọc kết quả của từng nhà cung cấp. Xem docs/modules/sms.md.
// Nhà cung cấp "zalo" (Zalo ZNS) gửi qua Zalo thay cho SMS, cùng mẫu tin, cùng giới hạn, cùng nhật ký: ./zalo.js.
const crypto = require('node:crypto');
const Z = require('./zalo');

const PHONE_RE = /^0(3|5|7|8|9)\d{8}$/;
function normPhone(s) {
  let p = String(s ?? '').replace(/[\s.\-()]/g, '');
  if (p.startsWith('+84')) p = '0' + p.slice(3);
  else if (/^84\d{9}$/.test(p)) p = '0' + p.slice(2);
  return p;
}
const intlPhone = (p) => '84' + p.slice(1);
const maskPhone = (p) => (p && p.length >= 7 ? p.slice(0, 3) + '****' + p.slice(-3) : '***');

// Bỏ dấu tiếng Việt (tin không dấu: 160 ký tự/đoạn, và khớp mẫu tin đã đăng ký với nhà mạng)
const noAccent = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const clean = (s) => String(s ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();

// Bảng ký tự GSM-7 (cơ bản + mở rộng). Ngoài bảng này thì tin là Unicode (70 ký tự/đoạn).
const GSM = new Set([...'@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà']);
const GSM_EXT = new Set([...'^{}\\[~]|€']);
function segments(text) {
  const chars = [...String(text ?? '')];
  const gsm = chars.every((c) => GSM.has(c) || GSM_EXT.has(c));
  const length = gsm ? chars.reduce((n, c) => n + (GSM_EXT.has(c) ? 2 : 1), 0) : chars.length;
  const single = gsm ? 160 : 70, multi = gsm ? 153 : 67;
  return { unicode: !gsm, length, segments: length === 0 ? 0 : length <= single ? 1 : Math.ceil(length / multi) };
}
const MAX_CHARS = 459;   // tối đa 3 đoạn tin không dấu

// Mẫu tin (phải đăng ký đúng nội dung với nhà cung cấp / nhà mạng khi dùng brandname chăm sóc khách hàng).
// kind: otp (mã xác thực), notice (chăm sóc khách hàng, không quảng cáo), ads (quảng cáo: cần đồng ý, chữ QC, 7:00-22:00, tối đa 3 tin/ngày).
// Không đặt thông tin sức khỏe (chẩn đoán, kết quả, tên thuốc) vào tin nhắn.
const TEMPLATES = {
  otp_login: { kind: 'otp', label: 'Mã đăng nhập app người bệnh', text: 'Ma xac thuc Bonedoc cua ban la {code}. Het han sau {minutes} phut. Khong chia se ma nay cho bat ky ai.' },
  otp_elevate: { kind: 'otp', label: 'Mã xác nhận thao tác quan trọng trong app', text: 'Ma xac nhan Bonedoc cua ban la {code}. Het han sau {minutes} phut. Khong chia se ma nay cho bat ky ai.' },
  otp_trial: { kind: 'otp', label: 'Mã xác nhận đăng ký dùng thử phần mềm', text: 'Ma xac nhan dang ky dung thu Bonedoc: {code}. Het han sau {minutes} phut.' },
  delivery_otp: { kind: 'otp', label: 'Mã nhận hàng giao thuốc', text: 'Ma nhan hang {clinic}: {code}. Chi doc ma nay cho nguoi giao khi da nhan du hang.' },
  appt_remind: { kind: 'notice', label: 'Nhắc lịch khám', text: '{clinic} nhac lich kham luc {time} ngay {date}. Can doi lich vui long goi {phone}.' },
  queue_near: { kind: 'notice', label: 'Sắp đến lượt khám', text: '{clinic}: sap den luot kham cua ban (so {no}). Vui long co mat tai phong kham.' },
  booking_confirm: { kind: 'notice', label: 'Xác nhận đặt lịch khám', text: '{clinic} da nhan lich kham luc {time} ngay {date}. Can doi lich vui long goi {phone}.' },
  followup_remind: { kind: 'notice', label: 'Nhắc lịch tái khám', text: '{clinic} nhac lich tai kham ngay {date}. Can doi lich vui long goi {phone}.' },
  waitlist_open: { kind: 'notice', label: 'Báo có giờ khám trống cho người chờ', text: '{clinic}: co gio kham trong luc {time} ngay {date}. Vui long goi {phone} de dat lich.' },
  recall_remind: { kind: 'notice', label: 'Nhắc khám lại (CRM: đơn thuốc / liệu trình đến hạn)', text: '{clinic} nhac ban den kham lai theo hen cua bac si. Can dat lich vui long goi {phone}.' },
  refill_remind: { kind: 'notice', label: 'Nhắc tái khám, lấy thuốc (KB-26: đơn bệnh mạn tính sắp hết)', text: '{clinic} nhac ban den tai kham, lay thuoc theo hen cua bac si. Can dat lich vui long goi {phone}.' },
  survey_invite: { kind: 'notice', label: 'Mời đánh giá dịch vụ (CRM)', text: '{clinic} moi ban danh gia chat luong dich vu tai: {link}' },
  test: { kind: 'notice', label: 'Tin thử của admin hệ thống', text: 'Bonedoc: tin nhan thu nghiem luc {time}.' },
};
const KINDS = ['otp', 'notice', 'ads'];

// Giá trị điền mẫu chỉ được chứa ký tự đúng loại: không chèn được đường dẫn, "%" hay nội dung quảng cáo vào tin OTP / chăm sóc
// (vd. tên phòng khám do phòng khám tự đặt). Biến không có trong bảng: chữ, số, dấu câu cơ bản, bỏ đường dẫn.
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const DOMAIN_RE = /\b[\w-]+(?:\.[\w-]+)*\.(?:vn|com|net|org|info|biz|io|me|ly|co|xyz|top|site|online|link|app|shop|store)\b\S*/gi;
const VAR_RULES = {
  code: { keep: /[^0-9]/g, max: 8 }, minutes: { keep: /[^0-9]/g, max: 4 }, n: { keep: /[^0-9.,]/g, max: 12 }, days: { keep: /[^0-9]/g, max: 4 },
  no: { keep: /[^0-9A-Za-z-]/g, max: 12 }, phone: { keep: /[^0-9+ ]/g, max: 20 }, date: { keep: /[^0-9/.-]/g, max: 12 }, time: { keep: /[^0-9:hH ]/g, max: 8 },
  clinic: { keep: /[^A-Za-z0-9 .,&()'-]/g, max: 60, url: true },
};
const LINK_RE = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9/_\-.~?=&%#]*)?$/;
function varValue(key, k, v) {
  const s = clean(noAccent(v).replace(/\s*\n\s*/g, ' '));
  if (k === 'link') { if (!LINK_RE.test(s) || s.length > 120) throw new Error(`Mẫu ${key}: đường dẫn {link} không hợp lệ`); return s; }
  const rule = VAR_RULES[k] || { keep: /[^A-Za-z0-9 .,:;!?()&'/+-]/g, max: 60, url: true };
  let out = rule.url ? s.replace(URL_RE, ' ').replace(DOMAIN_RE, ' ') : s;
  out = out.replace(rule.keep, '').replace(/\s{2,}/g, ' ').trim().slice(0, rule.max);
  if (k === 'phone' && !/\d/.test(out)) return 'phong kham';   // phòng khám chưa đặt số: "vui long goi phong kham"
  if (!out) throw new Error(`Mẫu ${key}: giá trị {${k}} không hợp lệ`);
  return out;
}

// Điền mẫu: mọi chỗ {tên} phải có giá trị hợp lệ (bỏ dấu, một dòng, đúng loại ký tự).
function render(key, vars = {}) {
  const t = TEMPLATES[key];
  if (!t || !Object.prototype.hasOwnProperty.call(TEMPLATES, key)) throw new Error(`Mẫu tin không có: ${key}`);
  const text = t.text.replace(/\{(\w+)\}/g, (_, k) => {
    if (!Object.prototype.hasOwnProperty.call(vars, k) || vars[k] == null || vars[k] === '') throw new Error(`Mẫu ${key} thiếu giá trị {${k}}`);
    return varValue(key, k, vars[k]);
  });
  return { kind: t.kind, text };
}

// Giờ Việt Nam (0-23) và ngày (YYYY-MM-DD) của một thời điểm
const vnParts = (d = new Date()) => {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
};
// Tin quảng cáo (Nghị định 91/2020/NĐ-CP): chỉ 7:00-22:00 giờ VN, có chữ "QC" ở đầu, người nhận đã đồng ý. Trả văn bản đã thêm "QC" hoặc ném lỗi.
function adsText(text, { now = new Date(), consent } = {}) {
  if (consent !== true) throw Object.assign(new Error('Tin quảng cáo chỉ gửi cho người đã đồng ý nhận'), { status: 400 });
  const h = vnParts(now).hour;
  if (h < 7 || h >= 22) throw Object.assign(new Error('Tin quảng cáo chỉ gửi từ 7:00 đến 22:00 (giờ Việt Nam)'), { status: 409 });
  return /^\[?QC\]?(?=[\s:.-]|$)/i.test(text) ? text : 'QC ' + text;   // "QC ..." hoặc "[QC] ..." đã có nhãn
}

// ---------- Nhà cung cấp ----------
// request(cfg, msg) -> { url, init } ; parse(httpStatus, body) -> { ok, id?, cost?, error?, retry? } ; dlr(input) -> { id, status } | null
// msg = { to (0xxxxxxxxx), text, unicode, ref (mã của mình, chặn trùng), callback (URL nhận trạng thái hoặc null) }
const json = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
const PROVIDERS = {
  mock: { label: 'Mô phỏng (không gửi thật)', env: [] },
  // https://developers.esms.vn/esms-api/ham-gui-tin/tin-nhan-sms-otp-cskh  (SmsType 2 = brandname chăm sóc khách hàng)
  esms: {
    label: 'eSMS.vn', env: ['SMS_ESMS_API_KEY', 'SMS_ESMS_SECRET_KEY', 'SMS_BRANDNAME'], dlrMethod: 'GET',
    request(cfg, msg) {
      const body = { ApiKey: cfg.esms_api_key, SecretKey: cfg.esms_secret_key, Phone: msg.to, Content: msg.text, Brandname: cfg.brandname,
        SmsType: '2', IsUnicode: msg.unicode ? '1' : '0', RequestId: msg.ref };
      if (msg.callback) body.CallbackUrl = msg.callback;
      if (cfg.sandbox) body.Sandbox = '1';
      return { url: 'https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/', init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } };
    },
    parse(status, raw) {
      if (status >= 500 || status === 429) return { ok: false, retry: true, error: `eSMS HTTP ${status}` };
      const b = json(raw) || {};
      if (String(b.CodeResult) === '100') return { ok: true, id: b.SMSID ? String(b.SMSID) : null };
      if (String(b.CodeResult) === '124') return { ok: true, id: b.SMSID ? String(b.SMSID) : null, note: 'trùng RequestId (đã gửi)' };
      return { ok: false, retry: false, error: `eSMS ${b.CodeResult ?? status}: ${String(b.ErrorMessage || b.error || 'lỗi').slice(0, 120)}` };
    },
    // eSMS gọi GET kèm tham số: SMSID, SendStatus (5 = gửi xong, 4 = từ chối), SendSuccess, SendFailed, TotalPrice
    dlr(q) {
      if (!q || !q.SMSID) return null;
      const st = String(q.SendStatus), ok = Number(q.SendSuccess) > 0, bad = Number(q.SendFailed) > 0;
      const status = st === '4' ? 'failed' : st === '5' ? (ok ? 'delivered' : bad ? 'failed' : null) : null;
      const cost = Number(q.TotalPrice);
      return { id: String(q.SMSID), status, cost: Number.isFinite(cost) ? cost : null };
    },
  },
  // SpeedSMS.vn: POST /index.php/sms/send, xác thực Basic (access token làm tên đăng nhập, mật khẩu 'x').
  // sms_type 3 = brandname riêng (SMS_BRANDNAME), 4 = brandname mặc định của SpeedSMS (Verify/Notify).
  speedsms: {
    label: 'SpeedSMS.vn', env: ['SMS_SPEEDSMS_TOKEN'], dlrMethod: 'POST',
    request(cfg, msg) {
      const body = { to: [intlPhone(msg.to)], content: msg.text, sms_type: cfg.brandname ? 3 : 4, sender: cfg.brandname || '' };
      return { url: 'https://api.speedsms.vn/index.php/sms/send', init: { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${cfg.speedsms_token}:x`).toString('base64') }, body: JSON.stringify(body) } };
    },
    parse(status, raw) {
      if (status >= 500 || status === 429) return { ok: false, retry: true, error: `SpeedSMS HTTP ${status}` };
      const b = json(raw) || {};
      if (b.status === 'success') { const c = Number(b.data?.totalPrice); return { ok: true, id: b.data?.tranId != null ? String(b.data.tranId) : null, cost: Number.isFinite(c) ? c : null }; }
      return { ok: false, retry: false, error: `SpeedSMS ${b.code ?? status}: ${String(b.message || 'lỗi').slice(0, 120)}` };
    },
    // Webhook báo cáo (cấu hình trong tài khoản SpeedSMS): { type: 'report', tranId, phone, status } ; status 0 = đã nhận
    dlr(b) {
      if (!b || b.tranId == null) return null;
      const s = Number(b.status);
      return { id: String(b.tranId), status: s === 0 ? 'delivered' : Number.isFinite(s) && s > 0 ? 'failed' : null, cost: null };
    },
  },
  // Cổng riêng của mình (cầu nối tới nhà mạng / nhà cung cấp khác): POST JSON có chữ ký HMAC-SHA256.
  //   header X-Bonedoc-Timestamp: giây; X-Bonedoc-Signature: hex(HMAC(SMS_HTTP_SECRET, timestamp + '.' + body))
  //   body { id, to, text, unicode, callback } ; trả 2xx { ok: true, id? } ; báo trạng thái: POST callback { id, status: delivered|failed }
  http: {
    label: 'Cổng HTTP riêng', env: ['SMS_HTTP_URL', 'SMS_HTTP_SECRET'], dlrMethod: 'POST',
    request(cfg, msg, now = Date.now()) {
      const body = JSON.stringify({ id: msg.ref, to: msg.to, text: msg.text, unicode: !!msg.unicode, callback: msg.callback || null });
      const ts = String(Math.floor(now / 1000));
      const sig = crypto.createHmac('sha256', cfg.http_secret).update(ts + '.' + body).digest('hex');
      return { url: cfg.http_url, init: { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bonedoc-Timestamp': ts, 'X-Bonedoc-Signature': sig }, body } };
    },
    parse(status, raw) {
      if (status >= 500 || status === 429) return { ok: false, retry: true, error: `HTTP ${status}` };
      const b = json(raw) || {};
      if (status >= 200 && status < 300 && b.ok !== false) return { ok: true, id: b.id != null ? String(b.id) : null };
      return { ok: false, retry: false, error: `HTTP ${status}: ${String(b.error || 'bị từ chối').slice(0, 120)}` };
    },
    dlr(b) {
      if (!b || b.id == null || !['delivered', 'failed'].includes(b.status)) return null;
      return { id: String(b.id), status: b.status, cost: null };
    },
  },
  // Zalo ZNS: tin theo mẫu Zalo đã duyệt (ZALO_ZNS_TEMPLATES: khóa mẫu Bonedoc = mã mẫu ZNS). Không gửi SMS, không gửi tin tự soạn.
  // request(cfg, { to, template_id, data, ref }, accessToken); token OA do sms.js giữ và tự làm mới (./zalo.js).
  zalo: {
    label: 'Zalo ZNS (gửi qua Zalo, không gửi SMS)', env: ['ZALO_APP_ID', 'ZALO_APP_SECRET', 'ZALO_REFRESH_TOKEN', 'ZALO_ZNS_TEMPLATES'], templateOnly: true,
    request: (cfg, msg, token) => Z.sendRequest(cfg, msg, token),
    parse: (status, raw) => Z.sendParse(status, raw),
  },
};

// Cấu hình từ biến môi trường (đọc mỗi lần, đổi biến không cần khởi động lại khi thử)
function config(env = process.env) {
  const provider = String(env.SMS_PROVIDER || 'mock').trim().toLowerCase();
  const p = PROVIDERS[provider] && Object.prototype.hasOwnProperty.call(PROVIDERS, provider) ? provider : 'mock';
  const missing = (PROVIDERS[p].env || []).filter((k) => !String(env[k] || '').trim());
  const num = (k, d, min = 1) => { const n = Number(env[k]); return Number.isInteger(n) && n >= min ? n : d; };
  const zt = Z.parseTemplates(env.ZALO_ZNS_TEMPLATES, TEMPLATES);
  if (p === 'zalo' && !Object.keys(zt.map).length && !missing.includes('ZALO_ZNS_TEMPLATES')) missing.push('ZALO_ZNS_TEMPLATES');
  return {
    zalo_app_id: String(env.ZALO_APP_ID || '').trim(), zalo_app_secret: String(env.ZALO_APP_SECRET || '').trim(), zalo_refresh_token: String(env.ZALO_REFRESH_TOKEN || '').trim(),
    zalo_templates: zt.map, zalo_templates_bad: zt.bad, zalo_dev: env.ZALO_ZNS_DEV === '1',
    // Địa chỉ API Zalo khác (máy giả lập khi kiểm thử). sms.js chỉ dùng khi SMS_ALLOW_LOCAL=1 và không chạy thật.
    zalo_api_url_test: String(env.ZALO_API_URL || '').trim(), zalo_oauth_url_test: String(env.ZALO_OAUTH_URL || '').trim(),
    provider: p, unknown: p !== provider ? provider : null, missing, live: p !== 'mock' && missing.length === 0,
    brandname: String(env.SMS_BRANDNAME || '').trim() || null, sandbox: env.SMS_ESMS_SANDBOX === '1',
    esms_api_key: env.SMS_ESMS_API_KEY || '', esms_secret_key: env.SMS_ESMS_SECRET_KEY || '', speedsms_token: env.SMS_SPEEDSMS_TOKEN || '',
    http_url: String(env.SMS_HTTP_URL || '').trim(), http_secret: env.SMS_HTTP_SECRET || '',
    daily_max: num('SMS_DAILY_MAX', 2000), tenant_daily_max: num('SMS_TENANT_DAILY_MAX', 500), otp_daily_max: num('SMS_OTP_DAILY_MAX', 1000),
    phone_10min_max: num('SMS_PHONE_10MIN_MAX', 5), phone_day_max: num('SMS_PHONE_DAY_MAX', 20), ads_phone_day_max: num('SMS_ADS_PHONE_DAY_MAX', 3),
    allow_local: env.SMS_ALLOW_LOCAL === '1', mock_ok: env.SMS_MOCK_OK === '1',
    // Cách từ chối nhận quảng cáo do nhà cung cấp cấp (vd. "Tu choi QC: soan TC gui 8079"). Bắt buộc khi gửi quảng cáo thật (Nghị định 91/2020).
    ads_optout: clean(noAccent(env.SMS_ADS_OPTOUT || '')).slice(0, 80) || null,
    timeout_ms: Math.max(100, Math.min(num('SMS_TIMEOUT_MS', 10000), 30000)),
  };
}
// Nhà cung cấp có chống gửi trùng theo mã của mình (eSMS: RequestId; cổng riêng: trường id theo hợp đồng).
// Nhà cung cấp khác: hết thời gian chờ thì KHÔNG gửi lại (có thể đã gửi), tránh người nhận nhận 2 tin và tốn 2 lần cước.
const IDEMPOTENT = new Set(['esms', 'http']);
// Địa chỉ cổng HTTP riêng: chỉ https; http://127.0.0.1 chỉ khi SMS_ALLOW_LOCAL=1 và không chạy thật (kiểm thử).
function httpUrlOk(u, { allowLocal, prod }) {
  let x; try { x = new URL(u); } catch { return false; }
  if (x.username || x.password) return false;
  if (x.protocol === 'https:') return true;
  return x.protocol === 'http:' && allowLocal && !prod && ['127.0.0.1', 'localhost'].includes(x.hostname);
}

// template_data của Zalo ZNS cho một mẫu Bonedoc (giữ dấu tiếng Việt cho chữ; số, giờ, ngày như SMS).
const zaloData = (key, vars) => Z.templateData(key, vars, TEMPLATES, varValue);

module.exports = { PHONE_RE, normPhone, intlPhone, maskPhone, noAccent, clean, segments, MAX_CHARS, TEMPLATES, KINDS, render, vnParts, adsText, PROVIDERS, config, httpUrlOk, IDEMPOTENT, zaloData };
