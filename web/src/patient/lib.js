// Thư viện dùng chung của app bệnh nhân (/app). Màn hình nhập từ đây:
//   import { papi, usePapi, useAct, useProfile, go, href, dmy, date, money } from '../lib.js';
// QUY ƯỚC API: mọi đường dẫn tương đối nối sau /api/patient (papi('/profiles') -> /api/patient/profiles).
//   Đường dẫn bắt đầu bằng /api/ thì giữ nguyên. Không gửi X-Clinic (main.jsx gọi configureApi({ clinicHeader: false })).
// Lỗi: 401 -> màn hình đăng nhập; 403 need_onboarding -> màn hình hoàn tất đăng ký;
//   403 need_elevation -> tự mở hộp nhập mã OTP xác nhận lại, đúng mã thì tự gọi lại yêu cầu một lần.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, ApiError, emitAuth } from '../lib/api.js';
import { toast } from '../ui/toast.js';

export { go, href, useRoute, setParams } from '../lib/router.js';
export { money, num, date, day, dmy, today, addDays, qs, cx, esc } from '../lib/format.js';
export { useInterval, useDebounced, useStored } from '../lib/hooks.js';
export { toast } from '../ui/toast.js';
export { ApiError } from '../lib/api.js';

export const P = '/api/patient';
const full = (path) => (String(path).startsWith('/api/') ? path : P + path);

// ---- Xác nhận lại bằng OTP (App.jsx đăng ký bộ xử lý) ----
let elevateHandler = null;
export const setElevateHandler = (fn) => { elevateHandler = fn; };
// Mở hộp xác nhận lại; trả true nếu đã xác nhận.
export const requestElevation = () => (elevateHandler ? elevateHandler() : Promise.resolve(false));

// Gọi API bệnh nhân. opts: { quiet: true } = không hiện toast lỗi; { elevate: false } = không tự hỏi OTP xác nhận lại; { signal }.
export async function papi(path, method = 'GET', body, opts = {}) {
  try {
    return await api(full(path), method, body, { ...opts, quiet: true });
  } catch (e) {
    if (e instanceof ApiError && e.status === 403 && e.data?.need_elevation && opts.elevate !== false) {
      if (await requestElevation()) return papi(path, method, body, { ...opts, elevate: false });
      throw e;
    }
    if (e instanceof ApiError && e.status === 403 && e.data?.need_onboarding) emitAuth('onboard', e.data);
    if (!opts.quiet && !(e instanceof ApiError && e.status === 401) && e.name !== 'AbortError') toast(e.message, true);
    throw e;
  }
}

// Tải dữ liệu GET: const { data, error, loading, reload, setData } = usePapi('/appointments?profile_id=3');  path = null: chưa tải.
export function usePapi(path, { initial } = {}) {
  const [state, setState] = useState({ data: initial, error: null, loading: !!path });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) { setState((s) => ({ ...s, loading: false })); return undefined; }
    const ac = new AbortController();
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    papi(path, 'GET', undefined, { signal: ac.signal, quiet: true }).then(
      (data) => { if (live) setState({ data, error: null, loading: false }); },
      (error) => { if (live && error.name !== 'AbortError') setState((s) => ({ ...s, error, loading: false })); },
    );
    return () => { live = false; ac.abort(); };
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback((v) => setState((s) => ({ ...s, data: typeof v === 'function' ? v(s.data) : v })), []);
  return { ...state, reload, setData };
}

// Thao tác có trạng thái bận: const [save, saving] = useAct((b) => papi('/x', 'POST', b), { ok: 'Đã lưu', after: reload });
// Lỗi đã có toast (papi); trả undefined khi lỗi.
export function useAct(fn, { ok, after } = {}) {
  const [busy, setBusy] = useState(false);
  const ref = useRef({ fn, ok, after });
  ref.current = { fn, ok, after };
  const run = useCallback(async (...args) => {
    setBusy(true);
    try {
      const r = await ref.current.fn(...args);
      const m = ref.current.ok;
      if (m) toast(typeof m === 'function' ? m(r) : m);
      if (ref.current.after) await ref.current.after(r);
      return r;
    } catch (e) {
      if (!(e instanceof ApiError)) { console.error(e); toast(e.message || String(e), true); }
      return undefined;
    } finally { setBusy(false); }
  }, []);
  return [run, busy];
}

// ---- Tài khoản và hồ sơ đang chọn (bản thân hoặc người nhà) ----
// App.jsx cung cấp: { me, reloadMe, profile, profiles, setProfileId }
export const PatientCtx = createContext({ me: null, reloadMe: () => {}, profile: null, profiles: [], setProfileId: () => {} });
export const usePatient = () => useContext(PatientCtx);
export const useProfile = () => useContext(PatientCtx).profile;

// Tuổi theo ngày sinh 'YYYY-MM-DD' hoặc 'YYYY'
export const ageOf = (dob) => {
  if (!dob) return null;
  const s = String(dob), y = +s.slice(0, 4);
  if (s.length === 4) return new Date().getFullYear() - y;
  const d = new Date(s + 'T00:00:00'), n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
  return a;
};
// 'YYYY-MM-DDTHH:mm' -> 'Thứ Hai, 21/12/2026 lúc 09:30'
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export const whenText = (s) => {
  if (!s) return '';
  const v = String(s), d = new Date(v.slice(0, 10) + 'T00:00:00');
  const dm = v.slice(0, 10).split('-').reverse().join('/');
  const t = v.length > 10 ? ' lúc ' + v.slice(11, 16) : '';
  return isNaN(d) ? v : `${WD[d.getDay()]}, ${dm}${t}`;
};
// Số ngày từ hôm nay đến ngày d (âm: đã qua)
export const daysUntil = (d) => { const a = new Date(new Date().toLocaleDateString('sv-SE') + 'T00:00:00'), b = new Date(String(d).slice(0, 10) + 'T00:00:00'); return Math.round((b - a) / 864e5); };

// Tải tệp từ API (PDF, ảnh, lịch .ics) có cookie phiên rồi mở/lưu. filename: tên gợi ý khi lưu.
export async function openFile(path, filename) {
  const r = await fetch(full(path), { credentials: 'same-origin', headers: { 'X-Requested-With': 'clinic' } });
  if (!r.ok) { let m = 'Không tải được tệp'; try { m = (await r.json()).error || m; } catch { /* không phải JSON */ } toast(m, true); return false; }
  const blob = await r.blob(), url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename || ''; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
  return true;
}
