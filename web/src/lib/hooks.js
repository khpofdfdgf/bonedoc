// Hook dùng chung cho các trang.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api.js';
import { toast } from '../ui/toast.js';

// Tải dữ liệu GET. url = null thì chưa tải. Lỗi không hiện toast (trang tự hiện bằng <Async> / <ErrorBox>).
//   const { data, error, loading, reload, setData } = useApi('/api/adm/audit' + qs(filter));
export function useApi(url, { initial, quiet = true } = {}) {
  const [state, setState] = useState({ data: initial, error: null, loading: !!url });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) { setState((s) => ({ ...s, loading: false })); return undefined; }
    const ac = new AbortController();
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api(url, 'GET', undefined, { signal: ac.signal, quiet }).then(
      (data) => { if (live) setState({ data, error: null, loading: false }); },
      (error) => { if (live && error.name !== 'AbortError') setState((s) => ({ ...s, error, loading: false })); },
    );
    return () => { live = false; ac.abort(); };
  }, [url, tick, quiet]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback((v) => setState((s) => ({ ...s, data: typeof v === 'function' ? v(s.data) : v })), []);
  return { ...state, reload, setData };
}

// Chạy một thao tác (POST/PUT/DELETE...) với trạng thái bận. Lỗi API đã có toast; lỗi khác hiện toast ở đây.
//   const [save, saving] = useAction(async (o) => api('/api/x', 'POST', o), { ok: 'Đã lưu', after: reload });
//   <Button busy={saving} onClick={() => save(o)}>Lưu</Button>
export function useAction(fn, { ok, after } = {}) {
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

// Gọi fn mỗi `ms` mili giây khi trang đang mở (tự dừng khi rời trang). ms = null để tạm dừng.
export function useInterval(fn, ms) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (ms == null) return undefined;
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}

// Giá trị trễ (ô tìm kiếm gõ tới đâu tìm tới đó)
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// Trạng thái lưu trong localStorage (nhớ lựa chọn của người dùng trên máy này). Không lưu dữ liệu bệnh nhân.
export function useStored(key, initial) {
  const [v, setV] = useState(() => { try { const s = localStorage.getItem(key); return s == null ? initial : JSON.parse(s); } catch { return initial; } });
  const set = useCallback((x) => setV((old) => {
    const nv = typeof x === 'function' ? x(old) : x;
    try { localStorage.setItem(key, JSON.stringify(nv)); } catch { /* chế độ riêng tư */ }
    return nv;
  }), [key]);
  return [v, set];
}
