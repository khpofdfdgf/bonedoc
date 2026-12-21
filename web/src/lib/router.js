// Điều hướng bằng hash: #<khóa menu>?thamso=... (vd. #patients, #hr_offboard?id=5).
// go(key, params) đổi trang; gọi go() đúng trang đang mở sẽ dựng lại trang (giống App.go cũ).
import { useEffect, useState } from 'react';
import { qs } from './format.js';

export function parseHash(h = location.hash) {
  const s = String(h || '').replace(/^#/, '');
  const i = s.indexOf('?');
  let key = i < 0 ? s : s.slice(0, i);
  try { key = decodeURIComponent(key); } catch { /* giữ nguyên */ }
  const params = Object.fromEntries(new URLSearchParams(i < 0 ? '' : s.slice(i + 1)));
  return { key, params };
}

export const href = (key, params) => '#' + encodeURIComponent(key) + qs(params);

const REFRESH = 'clinic:route-refresh';
export function go(key, params) {
  const h = href(key, params);
  if (location.hash === h) window.dispatchEvent(new Event(REFRESH));
  else location.hash = h;
}

// Đổi tham số của trang hiện tại mà không dựng lại trang (vd. lưu bộ lọc vào địa chỉ).
export function setParams(params) {
  const { key } = parseHash();
  history.replaceState(null, '', href(key, params));
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

// { key, params, nonce }: nonce tăng khi go() vào chính trang đang mở.
export function useRoute() {
  const [r, set] = useState(() => ({ ...parseHash(), nonce: 0 }));
  useEffect(() => {
    const onHash = () => set((o) => ({ ...parseHash(), nonce: o.nonce }));
    const onRefresh = () => set((o) => ({ ...parseHash(), nonce: o.nonce + 1 }));
    window.addEventListener('hashchange', onHash);
    window.addEventListener(REFRESH, onRefresh);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener(REFRESH, onRefresh); };
  }, []);
  return r;
}
