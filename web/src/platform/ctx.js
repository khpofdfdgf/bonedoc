// Ngữ cảnh và điều hướng của cổng nền tảng. Địa chỉ: #<khóa> hoặc #tenant/<MÃ> (trang chi tiết).
import { createContext, useContext, useEffect, useState } from 'react';

// { admin, meta: { features, statuses }, reload }
export const PlatformContext = createContext(null);
export const usePlatform = () => useContext(PlatformContext);

export const NAV = [
  ['tenants', 'Phòng khám', 'building'], ['billing', 'Thuê bao & hóa đơn', 'receipt'], ['plans', 'Gói cước', 'package'],
  ['trials', 'Đăng ký dùng thử', 'inbox'],
  ['sms', 'Gửi Zalo / SMS', 'message'], ['email', 'Gửi email', 'message'],
  ['ai', 'AI & RAG', 'message'],
  ['posts', 'Bài viết', 'edit'], ['readiness', 'Cấu hình hệ thống', 'settings'],
  ['report', 'Báo cáo doanh thu', 'chart'], ['audit', 'Nhật ký nền tảng', 'log'],
  ['admins', 'Tài khoản quản trị', 'users', 'super'],   // phần tử thứ 4 'super': chỉ tài khoản toàn quyền thấy
  ['account', 'Tài khoản & 2FA', 'key'],
  ['guide', 'Hướng dẫn', 'info'],   // bài nội bộ cho admin hệ thống (rà soát Đợt 9, A-4); địa chỉ #guide/<nhóm>/<bài>
];
// Menu theo vai trò tài khoản quản trị (super: toàn quyền, manager: quản lý).
export const navFor = (admin) => NAV.filter((n) => n[3] !== 'super' || admin?.role === 'super');

// Bài đọc đầu tiên khi bấm nút "?".
export const GUIDE_HOME = 'quan-tri-he-thong/tong-quan-cong-platform';

const REFRESH = 'platform:route-refresh';

export function parseHash(h = location.hash) {
  const [k, ...rest] = (String(h).replace(/^#/, '') || 'tenants').split('/');
  let arg = null;
  if (rest.length) { try { arg = decodeURIComponent(rest.join('/')); } catch { arg = rest.join('/'); } }
  return { key: k || 'tenants', arg };
}

// go('tenant', 'PK002') -> #tenant/PK002. Vào đúng địa chỉ đang mở thì dựng lại trang.
export function go(key, arg) {
  const h = arg ? `${key}/${encodeURIComponent(arg).replace(/%2F/g, '/')}` : key;   // "/" giữ nguyên: #guide/<nhóm>/<bài> (parseHash ghép lại phần sau khóa)
  if (location.hash.slice(1) === h) window.dispatchEvent(new Event(REFRESH));
  else location.hash = h;
}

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
