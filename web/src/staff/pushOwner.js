// Máy dùng chung: nhớ ai đã bật thông báo đẩy trên máy này (chỉ mã phòng khám + mã người dùng, không dữ liệu khác).
//   Đăng xuất: ngừng tin cho người đó (pausePush). Đúng người đăng nhập lại: tự bật lại. Người khác đăng nhập: hủy đăng ký cũ
//   (trình duyệt hủy endpoint, máy chủ đẩy trả 410 nên máy chủ phòng khám tự xóa đăng ký của người trước).
import { disablePush, enablePush, pauseBeforeLogout as pauseRealm, pushState, pushSupported } from '../lib/push.js';

const KEY = 'staff.push.owner';
export const ownerOf = (me) => `${me?.tenant?.code || ''}:${me?.user?.id ?? ''}`;
export const getOwner = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export const setOwner = (v) => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* chế độ riêng tư */ } };

// Gọi sau khi đăng nhập (khung app). Lỗi bỏ qua: thông báo đẩy không được làm hỏng việc chính.
export async function syncPushOwner(me) {
  if (!pushSupported()) return;
  const mine = ownerOf(me), owner = getOwner();
  if (owner && owner !== mine) { await disablePush('staff'); setOwner(''); return; }
  if (owner === mine && typeof Notification !== 'undefined' && Notification.permission === 'granted' && (await pushState('staff')) === 'off') {
    if (!(await enablePush('staff'))) setOwner('');
  }
}

// Gọi trước khi đăng xuất (còn phiên để máy chủ xóa đăng ký). Tối đa 2 giây: mạng chậm/mất mạng vẫn đăng xuất được.
export async function pauseBeforeLogout() {
  if (!pushSupported() || !getOwner()) return;
  await pauseRealm('staff');
}
