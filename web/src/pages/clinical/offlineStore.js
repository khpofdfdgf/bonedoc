// Kho cục bộ cho chế độ ngoại tuyến (KB-30) - giữ đúng cách lưu và mã hóa của trang cũ:
//   - dữ liệu mã hóa AES-GCM (IV 12 byte ngẫu nhiên mỗi lần lưu), lưu localStorage khóa 'clin_off_data:<id người dùng>' dạng { iv, ct } base64
//   - khóa AES 256 bit ngẫu nhiên chỉ nằm trong sessionStorage ('clin_off_key') của tab: đóng tab/đăng xuất thì không đọc lại được
//   - đọc lỗi (khóa của phiên khác) thì xóa; đồng bộ xong hoặc đăng xuất thì xóa
const KEY = 'clin_off_key';
export const storeName = (userId) => 'clin_off_data:' + (userId ?? '0');
export const emptyState = () => ({ pack: [], ops: [], conflicts: [] });

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function key() {
  let raw = sessionStorage.getItem(KEY);
  if (!raw) { raw = b64(crypto.getRandomValues(new Uint8Array(32))); sessionStorage.setItem(KEY, raw); }
  return crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function saveState(userId, state) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(JSON.stringify(state))));
  localStorage.setItem(storeName(userId), JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
}

export async function loadState(userId) {
  const s = localStorage.getItem(storeName(userId));
  if (!s) return emptyState();
  try {
    const o = JSON.parse(s);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await key(), unb64(o.ct))));
  } catch {
    localStorage.removeItem(storeName(userId));   // khóa phiên khác (đã đăng xuất/đóng tab): không đọc được thì xóa
    return emptyState();
  }
}

export const wipe = (userId) => { localStorage.removeItem(storeName(userId)); sessionStorage.removeItem(KEY); };

export const newOpId = () => 'op-' + Date.now().toString(36) + '-' + b64(crypto.getRandomValues(new Uint8Array(6))).replace(/[^A-Za-z0-9]/g, 'x');

// Đăng xuất: xóa mọi dữ liệu cục bộ (bắt sự kiện bấm nút đăng xuất của khung: #lo trong khung React; thêm các chọn lọc cũ cho chắc).
// Cài một lần cho cả tab, ngay khi mô-đun này được nạp.
if (typeof window !== 'undefined' && !window.__clinOffLogoutHook) {
  window.__clinOffLogoutHook = true;
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-logout], #logout, #lo, .logout')) {
      Object.keys(localStorage).filter((k) => k.startsWith('clin_off_data:')).forEach((k) => localStorage.removeItem(k));
      sessionStorage.removeItem(KEY);
    }
  }, true);
}
