// Gọi API công khai từ trang web. Không gửi cookie phiên (credentials: 'omit'): trang công khai không dùng phiên nhân viên/bệnh nhân.
//   API phòng khám công khai: /api/public/...?clinic=<MÃ>   (mô-đun phòng khám, role PUBLIC)
//   API nền tảng công khai:   /api/platform/public/...      (mô-đun nền tảng, role PUBLIC)
import { useCallback, useEffect, useState } from 'react';

async function call(method, url, body, signal) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-Requested-With'] = 'clinic';
  let r;
  try { r = await fetch(url, { method, credentials: 'omit', headers, body: body === undefined ? undefined : JSON.stringify(body), signal }); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw Object.assign(new Error('Không kết nối được. Kiểm tra mạng rồi thử lại.'), { status: 0 }); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Lỗi ${r.status}`), { status: r.status, data });
  return data;
}
export const getJSON = (url, { signal } = {}) => call('GET', url, undefined, signal);
export const postJSON = (url, body) => call('POST', url, body ?? {});

// Tải JSON theo url (null = chưa tải). -> { data, error, loading, reload }
export function useJSON(url) {
  const [st, set] = useState({ data: null, error: null, loading: !!url });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!url) { set({ data: null, error: null, loading: false }); return undefined; }
    const ac = new AbortController();
    set((s) => ({ ...s, loading: true, error: null }));
    getJSON(url, { signal: ac.signal })
      .then((data) => set({ data, error: null, loading: false }))
      .catch((error) => { if (error?.name !== 'AbortError') set({ data: null, error, loading: false }); });
    return () => ac.abort();
  }, [url, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...st, reload };
}
