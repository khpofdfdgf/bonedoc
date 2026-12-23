// Cài app lên màn hình chính (PWA): service worker /app-sw.js (phạm vi /app, KHÔNG lưu đệm /api), manifest /app.webmanifest, lời mời cài app.
// Hợp đồng (giữ nguyên):
//   registerPwa()      gọi một lần ở main.jsx
//   canInstall()       true khi trình duyệt cho cài (đã có sự kiện beforeinstallprompt) và app chưa cài
//   promptInstall()    hiện hộp cài của trình duyệt -> Promise<boolean>
//   isStandalone()     đang chạy như app đã cài
//   installHelp()      chuỗi hướng dẫn cài thủ công (iPhone: Chia sẻ > Thêm vào MH chính)
// Thêm: onInstallChange(fn) -> hàm hủy đăng ký; gọi fn khi canInstall() đổi (để thẻ "Cài app" tự hiện).

let deferred = null;
const subs = new Set();
const fire = () => subs.forEach((f) => { try { f(); } catch { /* người nghe lỗi không làm hỏng người khác */ } });

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; fire(); });
  window.addEventListener('appinstalled', () => { deferred = null; fire(); });
}

// Chỉ đăng ký khi trang chạy ở /app của máy chủ thật (bản dựng). Không đăng ký khi chạy vite dev hay mở bằng đường dẫn khác.
// App Bonedoc cho Windows / Android tự thêm "BonedocApp/<phiên bản>" vào User-Agent (packaging/windows, packaging/android).
export const inNativeApp = () => typeof navigator !== 'undefined' && /\bBonedocApp\//.test(navigator.userAgent || '');

export function registerPwa() {
  if (import.meta.env.DEV || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (inNativeApp()) return;   // giao diện đã nằm trong app: không cần service worker (tránh giữ bản cũ sau khi cập nhật app)
  if (!/^\/app(\/|$)/.test(location.pathname)) return;
  const reg = () => navigator.serviceWorker.register('/app-sw.js', { scope: '/app' }).catch(() => { /* không có mạng/không hỗ trợ: app vẫn chạy bình thường */ });
  if (document.readyState === 'complete') reg(); else window.addEventListener('load', reg, { once: true });
}

export const isStandalone = () => inNativeApp() || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || (typeof navigator !== 'undefined' && navigator.standalone === true);
export const canInstall = () => !!deferred && !isStandalone();
export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  try {
    await e.prompt();
    const r = await e.userChoice;
    fire();
    return r?.outcome === 'accepted';
  } catch { fire(); return false; }
}
const isIos = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
export const installHelp = () => (isIos() && !isStandalone() ? 'Trên iPhone/iPad: mở bằng Safari, bấm nút Chia sẻ rồi chọn "Thêm vào MH chính".' : '');
export const onInstallChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };
