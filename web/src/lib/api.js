// Gọi API máy chủ. Cùng quy ước với giao diện cũ (public/core.js):
//   - header X-Requested-With: clinic (máy chủ chặn CSRF nếu thiếu), X-Clinic: mã phòng khám đang dùng
//   - 401 -> về màn hình đăng nhập; 403 must_change_password / must_setup_2fa -> màn hình tương ứng
//   - lỗi khác: hiện toast (trừ khi { quiet: true }) và ném ApiError(message, status, data)
// Dùng: const rows = await api('/api/reception/patients?q=an');  await api('/api/x', 'POST', { a: 1 });
import { toast } from '../ui/toast.js';

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.name = 'ApiError'; this.status = status; this.data = data; }
}

// ---- Sự kiện xác thực cho khung (shell/App.jsx nghe) ----
const bus = new EventTarget();
export function onAuthEvent(fn) {
  const h = (e) => fn(e.detail);
  bus.addEventListener('auth', h);
  return () => bus.removeEventListener('auth', h);
}
export const emitAuth = (type, data) => bus.dispatchEvent(new CustomEvent('auth', { detail: { type, data } }));

// ---- Mã phòng khám (nhiều phòng khám) ----
export const clinic = () => { try { return localStorage.getItem('clinic') || ''; } catch { return ''; } };
export const setClinic = (code) => { try { if (code) localStorage.setItem('clinic', code); else localStorage.removeItem('clinic'); } catch { /* chế độ riêng tư */ } };

const cfg = { clinicHeader: true };
// Cổng nền tảng (/platform) không gửi X-Clinic: configureApi({ clinicHeader: false })
export const configureApi = (o) => Object.assign(cfg, o);

function headers(extra) {
  const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' };
  const c = cfg.clinicHeader ? clinic() : '';
  if (c) h['X-Clinic'] = c;
  return { ...h, ...extra };
}

// Gọi API, không tự xử lý lỗi: trả { status, ok, data }. data là JSON hoặc chuỗi (CSV, HTML...).
export async function raw(url, method = 'GET', body, opts = {}) {
  const r = await fetch(url, {
    method,
    headers: headers(opts.headers),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: opts.signal,
    credentials: 'same-origin',
  });
  const type = r.headers.get('content-type') || '';
  const data = type.includes('json') ? await r.json().catch(() => ({})) : await r.text();
  return { status: r.status, ok: r.ok, data, headers: r.headers };
}

// Gọi API có xử lý lỗi chung. opts: { quiet: true } = không hiện toast khi lỗi; { signal } = hủy.
export async function api(url, method = 'GET', body, opts = {}) {
  const { status, ok, data } = await raw(url, method, body, opts);
  const d = data && typeof data === 'object' ? data : {};
  if (status === 401) { emitAuth('login', d); throw new ApiError(d.error || 'Chưa đăng nhập', 401, data); }
  if (status === 403 && d.must_change_password) { emitAuth('password', d); throw new ApiError(d.error || 'Cần đổi mật khẩu', 403, data); }
  if (status === 403 && d.must_setup_2fa) { emitAuth('2fa', d); throw new ApiError(d.error || 'Cần bật xác thực 2 lớp', 403, data); }
  if (!ok) {
    const msg = d.error || (typeof data === 'string' && data.length < 200 ? data : '') || `Lỗi máy chủ (${status})`;
    if (!opts.quiet) toast(msg, true);
    throw new ApiError(msg, status, data);
  }
  return data;
}

// Danh sách người dùng để chọn (bác sĩ, dược sĩ...): lookupUsers('doctor')
export const lookupUsers = (role) => api('/api/users/lookup' + (role ? '?role=' + encodeURIComponent(role) : ''));
