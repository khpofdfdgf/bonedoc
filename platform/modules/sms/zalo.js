// Phần thuần của kênh Zalo ZNS (Zalo Notification Service) trong cổng gửi tin: không gọi mạng, không CSDL.
// ZNS gửi tin THEO MẪU đã được Zalo duyệt tới tài khoản Zalo của một số điện thoại. Không phải SMS, không có nội dung tự soạn.
//   Gửi:  POST https://business.openapi.zalo.me/message/template   header access_token: <OA access token>
//         body { phone: '84xxxxxxxxx', template_id, template_data: { tham_so: 'giá trị' }, tracking_id }
//         trả { error: 0, message, data: { msg_id, ... } } ; error khác 0 là lỗi (-124: access token hết hạn / sai)
//   Token: POST https://oauth.zaloapp.com/v4/oa/access_token (OAuth v4), header secret_key, form refresh_token + app_id + grant_type=refresh_token
//         trả { access_token (25 giờ), refresh_token (MỚI; mỗi refresh token chỉ dùng được 1 lần, sống 3 tháng), expires_in }
// Tham số của mẫu ZNS phải trùng tên chỗ điền trong mẫu tin của Bonedoc (./lib.js TEMPLATES), vd. otp_login: {code}, {minutes}.
// Chỉ gửi đúng các tham số mẫu cần (không gửi thêm dữ liệu). Không đặt thông tin sức khỏe vào tin.
'use strict';

const ZNS_URL = 'https://business.openapi.zalo.me/message/template';
const OAUTH_URL = 'https://oauth.zaloapp.com/v4/oa/access_token';
const TOKEN_ERRORS = new Set([-124, -216]);   // access token hết hạn hoặc không hợp lệ: làm mới token rồi gửi lại một lần

const json = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };

// "otp_login=231234, appt_remind=231235" (phẩy, chấm phẩy hoặc khoảng trắng ngăn cách) -> { map: { otp_login: '231234', ... }, bad: [...] }
function parseTemplates(s, known) {
  const map = {}, bad = [];
  for (const part of String(s || '').split(/[\s,;]+/).filter(Boolean)) {
    const m = /^([a-z_]{2,30})=(\d{1,15})$/.exec(part);
    if (!m || (known && !Object.prototype.hasOwnProperty.call(known, m[1]))) { bad.push(part.slice(0, 40)); continue; }
    map[m[1]] = m[2];
  }
  return { map, bad };
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const DOMAIN_RE = /\b[\w-]+(?:\.[\w-]+)*\.(?:vn|com|net|org|info|biz|io|me|ly|co|xyz|top|site|online|link|app|shop|store)\b\S*/gi;
const NUMERIC = new Set(['code', 'minutes', 'n', 'days', 'no', 'phone', 'date', 'time', 'link']);

// Giá trị một tham số. Số, giờ, ngày, đường dẫn: cùng luật với SMS (smsVar). Chữ (vd. tên phòng khám): GIỮ dấu tiếng Việt,
// bỏ đường dẫn / tên miền và ký tự lạ, một dòng, tối đa 60 ký tự.
function varValue(key, k, v, smsVar) {
  if (NUMERIC.has(k)) return smsVar(key, k, v);
  const s = String(v ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(URL_RE, ' ').replace(DOMAIN_RE, ' ');
  const out = s.replace(/[^\p{L}\p{M}\p{N} .,&()'/+-]/gu, '').replace(/\s{2,}/g, ' ').trim().slice(0, 60);
  if (!out) throw new Error(`Mẫu ${key}: giá trị {${k}} không hợp lệ`);
  return out;
}

// template_data cho một mẫu: đúng các chỗ {tên} có trong mẫu tin Bonedoc, thiếu thì lỗi.
function templateData(key, vars, templates, smsVar) {
  const t = templates[key];
  if (!t || !Object.prototype.hasOwnProperty.call(templates, key)) throw new Error(`Mẫu tin không có: ${key}`);
  const data = {};
  for (const [, k] of t.text.matchAll(/\{(\w+)\}/g)) {
    if (Object.prototype.hasOwnProperty.call(data, k)) continue;
    if (!vars || !Object.prototype.hasOwnProperty.call(vars, k) || vars[k] == null || vars[k] === '') throw new Error(`Mẫu ${key} thiếu giá trị {${k}}`);
    data[k] = varValue(key, k, vars[k], smsVar);
  }
  return data;
}

// msg = { to: '0xxxxxxxxx', template_id, data, ref }
function sendRequest(cfg, msg, token) {
  const body = { phone: '84' + String(msg.to).slice(1), template_id: String(msg.template_id), template_data: msg.data || {}, tracking_id: String(msg.ref || '') };
  if (cfg.zalo_dev) body.mode = 'development';   // chế độ thử của Zalo: chỉ gửi tới số của quản trị viên ứng dụng Zalo
  return { url: cfg.zalo_api_url || ZNS_URL, init: { method: 'POST', headers: { 'Content-Type': 'application/json', access_token: token }, body: JSON.stringify(body) } };
}

function sendParse(status, raw) {
  if (status >= 500 || status === 429) return { ok: false, retry: true, error: `Zalo HTTP ${status}` };
  const b = json(raw) || {};
  const code = Number(b.error);
  if (status >= 200 && status < 300 && code === 0) return { ok: true, id: b.data?.msg_id != null ? String(b.data.msg_id) : null };
  if (TOKEN_ERRORS.has(code)) return { ok: false, retry: true, token: true, error: `Zalo ${code}: access token hết hạn hoặc không hợp lệ` };
  return { ok: false, retry: false, error: `Zalo ${Number.isFinite(code) ? code : 'HTTP ' + status}: ${String(b.message || 'bị từ chối').slice(0, 160)}` };
}

function tokenRequest(cfg, refreshToken) {
  const body = new URLSearchParams({ refresh_token: refreshToken, app_id: cfg.zalo_app_id, grant_type: 'refresh_token' }).toString();
  return { url: cfg.zalo_oauth_url || OAUTH_URL, init: { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', secret_key: cfg.zalo_app_secret }, body } };
}

function tokenParse(status, raw) {
  const b = json(raw) || {};
  if (status >= 200 && status < 300 && typeof b.access_token === 'string' && b.access_token && typeof b.refresh_token === 'string' && b.refresh_token) {
    const s = Number(b.expires_in);
    return { ok: true, access: b.access_token, refresh: b.refresh_token, expiresIn: Number.isFinite(s) && s >= 60 ? s : 90000 };
  }
  const why = b.error_description || b.error_name || b.message || (status >= 500 ? 'máy chủ Zalo lỗi' : 'refresh token sai hoặc đã hết hạn');
  return { ok: false, retry: status >= 500 || status === 429 || status === 0, error: `Zalo OAuth ${b.error ?? status}: ${String(why).slice(0, 160)}` };
}

module.exports = { ZNS_URL, OAUTH_URL, parseTemplates, templateData, sendRequest, sendParse, tokenRequest, tokenParse };
