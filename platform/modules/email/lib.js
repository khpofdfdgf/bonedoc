// Phần thuần của cổng email (không gọi mạng, không CSDL): chuẩn hóa / che địa chỉ, mẫu thư, dựng thư MIME (UTF-8),
// cấu hình nhà cung cấp. Xem docs/modules/email.md.
const crypto = require('node:crypto');

// Phần trước @ chỉ chữ, số, . _ + - (giống EMAIL_RE của platform/modules/marketing.js)
const EMAIL_RE = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const normEmail = (s) => String(s ?? '').trim().toLowerCase();
const isEmail = (s) => { const e = normEmail(s); return e.length <= 254 && EMAIL_RE.test(e); };
const maskEmail = (e) => {
  const [u, d] = String(e || '').split('@');
  if (!u || !d) return '***';
  return (u.length <= 2 ? u[0] + '*' : u.slice(0, 2) + '***') + '@' + d;
};
// Khóa chỉ để ĐẾM giới hạn (không dùng để gửi hay tìm tài khoản): bỏ phần +tag; với gmail.com / googlemail.com bỏ cả dấu chấm.
// Nhờ vậy a+1@gmail.com, a+2@gmail.com, a.b@gmail.com và ab@gmail.com đếm chung một hộp thư.
const limitKey = (s) => {
  const e = normEmail(s), i = e.lastIndexOf('@');
  if (i < 1) return e;
  let u = e.slice(0, i), d = e.slice(i + 1);
  u = u.split('+')[0];
  if (d === 'gmail.com' || d === 'googlemail.com') { u = u.replace(/\./g, ''); d = 'gmail.com'; }
  return u + '@' + d;
};
const clean = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
const oneLine = (s) => clean(s).replace(/[\r\n]+/g, ' ').trim();

// Mẫu thư. Không ghi thông tin sức khỏe (chẩn đoán, kết quả, tên thuốc) vào thư.
const TEMPLATES = {
  otp_login: { kind: 'otp', label: 'Mã đăng nhập app người bệnh', subject: 'Mã đăng nhập Bonedoc: {code}',
    text: 'Mã đăng nhập app Bonedoc của bạn là {code}.\nMã hết hạn sau {minutes} phút. Không chia sẻ mã này cho bất kỳ ai.\n\nNếu bạn không yêu cầu mã, hãy bỏ qua thư này.' },
  otp_verify: { kind: 'otp', label: 'Mã xác minh email', subject: 'Mã xác minh email Bonedoc: {code}',
    text: 'Mã xác minh email cho tài khoản Bonedoc của bạn là {code}.\nMã hết hạn sau {minutes} phút.\n\nNếu bạn không yêu cầu, hãy bỏ qua thư này.' },
  otp_reset: { kind: 'otp', label: 'Mã đặt lại mật khẩu', subject: 'Mã đặt lại mật khẩu Bonedoc: {code}',
    text: 'Mã đặt lại mật khẩu app Bonedoc của bạn là {code}.\nMã hết hạn sau {minutes} phút. Không chia sẻ mã này cho bất kỳ ai.\n\nNếu bạn không yêu cầu, hãy bỏ qua thư này: mật khẩu của bạn không đổi.' },
  otp_elevate: { kind: 'otp', label: 'Mã xác nhận thao tác quan trọng', subject: 'Mã xác nhận Bonedoc: {code}',
    text: 'Mã xác nhận thao tác trong app Bonedoc của bạn là {code}.\nMã hết hạn sau {minutes} phút. Không chia sẻ mã này cho bất kỳ ai.' },
  // Thư báo (không có mã). Không chứa SĐT / email mới, không chứa dữ liệu sức khỏe.
  security_notice: { kind: 'notice', label: 'Báo thay đổi bảo mật tài khoản app người bệnh', subject: 'Tài khoản app người bệnh vừa thay đổi',
    text: 'Tài khoản app Bonedoc của bạn vừa thay đổi: {change}, lúc {time} (giờ Việt Nam).\n\nNếu không phải bạn, hãy đăng nhập và đổi mật khẩu, hoặc liên hệ phòng khám.' },
  report_ready: { kind: 'notice', label: 'Có báo cáo mới (gửi nhân viên)', subject: 'Báo cáo "{report}" đã sẵn sàng',
    text: 'Báo cáo "{report}" của {clinic} đã sẵn sàng.\nMở phần mềm để xem: {link}\n\nThư này chỉ báo có việc, không kèm số liệu.' },
  payslip_ready: { kind: 'notice', label: 'Có phiếu lương mới (gửi nhân viên)', subject: 'Phiếu lương kỳ {period} đã sẵn sàng',
    text: 'Phiếu lương kỳ {period} của bạn tại {clinic} đã sẵn sàng.\nĐăng nhập phần mềm để xem: {link}\n\nThư này không kèm số tiền.' },
  backup_alert: { kind: 'notice', label: 'Cảnh báo sao lưu (gửi quản trị)', subject: 'Cảnh báo sao lưu: {problem}',
    text: '{clinic}: {problem} (lúc {time}).\nĐăng nhập phần mềm, vào mục sao lưu để kiểm tra.' },
  // Cảnh báo đăng nhập từ thiết bị mới (nhân viên và quản trị nền tảng). Chỉ nêu giờ, loại thiết bị, mạng đã che bớt; không có mật khẩu hay mã.
  login_alert: { kind: 'notice', label: 'Cảnh báo đăng nhập từ thiết bị mới (gửi nhân viên, quản trị)', subject: 'Đăng nhập mới vào tài khoản {clinic}',
    text: 'Tài khoản của bạn tại {clinic} vừa đăng nhập từ một thiết bị mới.\n\nLúc: {time} (giờ Việt Nam)\nThiết bị: {device}\nMạng: {network}\n\nXem và đăng xuất các thiết bị đang đăng nhập: {link}\n\nNếu không phải bạn, hãy đổi mật khẩu ngay và báo quản trị phòng khám.' },
  test: { kind: 'notice', label: 'Thư thử của admin hệ thống', subject: 'Bonedoc: thư thử nghiệm',
    text: 'Đây là thư thử nghiệm của hệ thống Bonedoc, gửi lúc {time}.' },
};
const SECURITY_CHANGES = ['đặt mật khẩu', 'đổi mật khẩu', 'bỏ mật khẩu', 'thêm số điện thoại', 'đổi số điện thoại', 'bỏ số điện thoại', 'thêm email', 'đổi email', 'bỏ email'];
const BACKUP_PROBLEMS = ['sao lưu lỗi', 'quá hạn sao lưu', 'kiểm tra bản sao lưu lỗi', 'diễn tập phục hồi lỗi', 'chưa diễn tập phục hồi'];
// Đường dẫn trong thư: https hoặc bắt đầu bằng '/' (không '//'), không khoảng trắng / dấu ngoặc / nháy / ký tự điều khiển.
const SAFE_LINK = /^(https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~!$&'()*+,;=:@%\/?#-]*)?|\/(?!\/)[A-Za-z0-9._~!$&'()*+,;=:@%\/?#-]*)$/;
// B-19: {report} chỉ giữ chữ, số, khoảng trắng, - _ ( ): tên báo cáo do quản lý đặt không đưa được đường dẫn / địa chỉ vào thân thư.
// pick: chỉ nhận đúng một giá trị trong danh sách; ok: kiểm toàn bộ chuỗi (không lọc bớt ký tự).
const VAR_RULES = { code: { keep: /[^0-9]/g, max: 8 }, minutes: { keep: /[^0-9]/g, max: 4 }, time: { keep: /[^0-9:/ .-]/g, max: 20 },
  change: { pick: SECURITY_CHANGES }, problem: { pick: BACKUP_PROBLEMS },
  period: { ok: /^(0[1-9]|1[0-2])\/\d{4}$/ }, link: { ok: SAFE_LINK, max: 300 }, report: { keep: /[^\p{L}\p{N} _\-()]/gu, max: 80 }, clinic: { keep: /[<>\r\n]/g, max: 80 } };
function render(key, vars = {}) {
  const t = Object.prototype.hasOwnProperty.call(TEMPLATES, key) ? TEMPLATES[key] : null;
  if (!t) throw new Error(`Mẫu thư không có: ${key}`);
  const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => {
    if (!Object.prototype.hasOwnProperty.call(vars, k) || vars[k] == null || vars[k] === '') throw new Error(`Mẫu ${key} thiếu giá trị {${k}}`);
    const rule = VAR_RULES[k] || { keep: /[<>\r\n]/g, max: 120 };
    const raw = oneLine(vars[k]);
    if (rule.pick) { if (!rule.pick.includes(raw)) throw new Error(`Mẫu ${key}: giá trị {${k}} không nằm trong danh sách cho phép`); return raw; }
    if (rule.ok) { if (raw.length > (rule.max || 100) || !rule.ok.test(raw)) throw new Error(`Mẫu ${key}: giá trị {${k}} không hợp lệ`); return raw; }
    const v = raw.replace(rule.keep, '').slice(0, rule.max);
    if (!v) throw new Error(`Mẫu ${key}: giá trị {${k}} không hợp lệ`);
    return v;
  });
  return { kind: t.kind, subject: oneLine(fill(t.subject)), text: fill(t.text) };
}

// ---------- Dựng thư MIME ----------
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const wrap76 = (s) => s.replace(/(.{76})/g, '$1\r\n');
// Tiêu đề có dấu: RFC 2047 encoded-word (UTF-8, base64), chia nhỏ để mỗi dòng không quá dài
function encodeHeader(v) {
  const s = oneLine(v);
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const chunks = []; let cur = '';
  for (const ch of s) { if (Buffer.byteLength(cur + ch, 'utf8') > 45) { chunks.push(cur); cur = ''; } cur += ch; }
  if (cur) chunks.push(cur);
  return chunks.map((c) => `=?UTF-8?B?${b64(c)}?=`).join('\r\n ');
}
// Tên người gửi (phần chữ của From / Reply-To): một dòng, bỏ ký tự dễ dùng để giả địa chỉ hoặc phá tiêu đề (< > " \ @), tối đa 78 ký tự.
const displayName = (s) => oneLine(s).replace(/[<>"\\@]/g, '').replace(/\s+/g, ' ').trim().slice(0, 78);
// Tên có dấu: encoded-word. Tên không dấu có dấu phẩy, chấm, ngoặc...: đặt trong ngoặc kép (RFC 5322), nếu không "A, B <x@y>" bị hiểu thành hai địa chỉ.
const phrase = (name) => {
  const n = displayName(name);
  if (!n) return '';
  if (!/^[\x20-\x7e]*$/.test(n)) return encodeHeader(n);
  return /[()<>[\]:;@\\,."]/.test(n) ? `"${n}"` : n;
};
const addr = (e, name) => { const p = name ? phrase(name) : ''; return p ? `${p} <${e}>` : `<${e}>`; };
// Thư của phòng khám: cùng địa chỉ gửi của hệ thống, tên người gửi theo phòng khám. format có {clinic} (vd. '{clinic}', '{clinic} qua Bonedoc').
const CLINIC_FROM_DEFAULT = '{clinic}';
function senderName(format, clinic) {
  const f = String(format || '').includes('{clinic}') ? String(format) : CLINIC_FROM_DEFAULT;
  return displayName(f.split('{clinic}').join(displayName(clinic)));
}
// Ngày theo RFC 5322
const rfcDate = (d = new Date()) => d.toUTCString().replace('GMT', '+0000');
// replyTo: thư trả lời của người nhận đi về đây (vd. email của phòng khám), không về hộp thư gửi chung của hệ thống.
function buildMessage({ from, fromName, to, replyTo = null, replyName = null, subject, text, messageId, date = new Date() }) {
  if (!isEmail(from) || !isEmail(to)) throw new Error('Địa chỉ email không hợp lệ');
  const domain = from.split('@')[1];
  const id = messageId || `${crypto.randomBytes(12).toString('hex')}@${domain}`;
  const body = clean(text).replace(/\r?\n/g, '\r\n');
  const head = [
    `From: ${addr(normEmail(from), fromName)}`, `To: ${addr(normEmail(to))}`,
    ...(replyTo && isEmail(replyTo) ? [`Reply-To: ${addr(normEmail(replyTo), replyName)}`] : []),
    `Subject: ${encodeHeader(subject)}`, `Date: ${rfcDate(date)}`,
    `Message-ID: <${id}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', 'Auto-Submitted: auto-generated',
  ];
  return { id, data: head.join('\r\n') + '\r\n\r\n' + wrap76(b64(body)) + '\r\n' };
}

// ---------- Cấu hình (biến môi trường, đọc mỗi lần) ----------
const PROVIDERS = {
  mock: { label: 'Mô phỏng (không gửi thật)', env: [] },
  smtp: { label: 'Máy chủ thư SMTP', env: ['SMTP_HOST', 'EMAIL_FROM'] },
  // Cổng riêng: POST JSON { id, to, subject, text } ký HMAC-SHA256 như cổng SMS riêng (header X-Bonedoc-Timestamp, X-Bonedoc-Signature)
  http: { label: 'Cổng HTTP riêng', env: ['EMAIL_HTTP_URL', 'EMAIL_HTTP_SECRET', 'EMAIL_FROM'] },
};
function config(env = process.env) {
  const provider = String(env.EMAIL_PROVIDER || 'mock').trim().toLowerCase();
  const p = Object.prototype.hasOwnProperty.call(PROVIDERS, provider) ? provider : 'mock';
  const missing = PROVIDERS[p].env.filter((k) => !String(env[k] || '').trim());
  const num = (k, d, min = 1) => { const n = Number(env[k]); return Number.isInteger(n) && n >= min ? n : d; };
  const from = normEmail(env.EMAIL_FROM);
  if (p !== 'mock' && from && !isEmail(from)) missing.push('EMAIL_FROM (không hợp lệ)');
  const port = num('SMTP_PORT', 465);
  const secure = ['tls', 'starttls', 'none'].includes(String(env.SMTP_SECURE || '').toLowerCase()) ? String(env.SMTP_SECURE).toLowerCase() : (port === 465 ? 'tls' : 'starttls');
  return {
    provider: p, unknown: p !== provider ? provider : null, missing, live: p !== 'mock' && missing.length === 0,
    from, from_name: oneLine(env.EMAIL_FROM_NAME || 'Bonedoc').slice(0, 60),
    // tên người gửi cho thư của từng phòng khám (cùng địa chỉ gửi): {clinic} = tên phòng khám
    clinic_from: String(env.EMAIL_CLINIC_FROM_NAME || '').includes('{clinic}') ? oneLine(env.EMAIL_CLINIC_FROM_NAME).slice(0, 60) : CLINIC_FROM_DEFAULT,
    smtp: { host: String(env.SMTP_HOST || '').trim(), port, secure, user: env.SMTP_USER || '', pass: env.SMTP_PASS || '' },
    http_url: String(env.EMAIL_HTTP_URL || '').trim(), http_secret: env.EMAIL_HTTP_SECRET || '',
    daily_max: num('EMAIL_DAILY_MAX', 2000), otp_daily_max: num('EMAIL_OTP_DAILY_MAX', 1000), tenant_daily_max: num('EMAIL_TENANT_DAILY_MAX', 500),
    addr_10min_max: num('EMAIL_ADDR_10MIN_MAX', 5), addr_day_max: num('EMAIL_ADDR_DAY_MAX', 20),
    allow_local: env.EMAIL_ALLOW_LOCAL === '1', mock_ok: env.EMAIL_MOCK_OK === '1',
    timeout_ms: Math.max(100, Math.min(num('EMAIL_TIMEOUT_MS', 15000), 60000)),
  };
}
// SMTP không mã hóa (secure 'none') hoặc cổng http:// chỉ khi kiểm thử với máy cục bộ (EMAIL_ALLOW_LOCAL=1, không chạy thật)
const localOk = (host, { allowLocal, prod }) => allowLocal && !prod && ['127.0.0.1', 'localhost'].includes(String(host));
function httpUrlOk(u, opts) {
  let x; try { x = new URL(u); } catch { return false; }
  if (x.username || x.password) return false;
  return x.protocol === 'https:' || (x.protocol === 'http:' && localOk(x.hostname, opts));
}
function smtpOk(s, opts) {
  if (!s.host || !/^[A-Za-z0-9.-]+$/.test(s.host)) return false;
  return s.secure !== 'none' || localOk(s.host, opts);
}

module.exports = { EMAIL_RE, normEmail, limitKey, isEmail, SECURITY_CHANGES, BACKUP_PROBLEMS, maskEmail, oneLine, TEMPLATES, render, encodeHeader, buildMessage, PROVIDERS, config, httpUrlOk, smtpOk,
  displayName, senderName, CLINIC_FROM_DEFAULT };
