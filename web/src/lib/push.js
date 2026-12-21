// Thông báo đẩy (Web Push) cho app nhân viên (/m) và app bệnh nhân (/app). Máy chủ: modules/push.js, platform/modules/patient_push.js.
// Tin đẩy chỉ có chữ trung tính; chi tiết xem sau khi đăng nhập. Mã hóa/gửi do máy chủ làm (VAPID + aes128gcm).
// Hợp đồng (giữ nguyên), realm: 'staff' | 'patient':
//   pushSupported() -> boolean                         trình duyệt có Service Worker + PushManager + Notification
//   pushState(realm) -> Promise<'unsupported' | 'denied' | 'off' | 'on'>   'on' = máy này đã đăng ký VÀ máy chủ nhận ra đúng người đang đăng nhập
//   enablePush(realm) -> Promise<boolean>              xin quyền, đăng ký với máy chủ
//   disablePush(realm) -> Promise<boolean>
//   testPush(realm) -> Promise<boolean>                máy chủ gửi thử một thông báo tới máy này
// Cần service worker đã đăng ký (bản dựng chạy ở /m/ hoặc /app; không chạy ở vite dev).
import { raw } from './api.js';

const REALMS = {
  staff: { api: '/api/push', scope: '/m/' },
  patient: { api: '/api/patient/push', scope: '/app' },
};

export const pushSupported = () => typeof navigator !== 'undefined' && typeof window !== 'undefined'
  && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const b64uToBytes = (s) => {
  const p = String(s).replace(/-/g, '+').replace(/_/g, '/'), bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const sameKey = (buf, bytes) => { if (!buf) return false; const a = new Uint8Array(buf); return a.length === bytes.length && a.every((v, i) => v === bytes[i]); };

// Đăng ký service worker của realm (nếu có); không có (vd. vite dev) thì null.
async function registration(realm) {
  try { return (await navigator.serviceWorker.getRegistration(REALMS[realm].scope)) || null; } catch { return null; }
}
const post = (realm, path, body) => raw(`${REALMS[realm].api}/${path}`, 'POST', body);

export async function pushState(realm) {
  if (!pushSupported() || !REALMS[realm]) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration(realm);
  if (!reg) return 'unsupported';
  const sub = await reg.pushManager.getSubscription().catch(() => null);
  if (!sub) return 'off';
  const r = await post(realm, 'check', { endpoint: sub.endpoint }).catch(() => null);
  return r?.ok && r.data?.known ? 'on' : 'off';
}

export async function enablePush(realm) {
  if (!pushSupported() || !REALMS[realm]) return false;
  const reg = await registration(realm);
  if (!reg) return false;
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') return false;
  const k = await raw(`${REALMS[realm].api}/key`, 'GET');
  if (!k.ok || !k.data?.publicKey) return false;
  const key = b64uToBytes(k.data.publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }   // khóa máy chủ đổi: đăng ký lại
  try {
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const j = sub.toJSON();
    const r = await post(realm, 'subscribe', { endpoint: j.endpoint, keys: j.keys });
    if (!r.ok) { await sub.unsubscribe().catch(() => {}); return false; }
    return true;
  } catch { return false; }
}

export async function disablePush(realm) {
  if (!pushSupported() || !REALMS[realm]) return false;
  const reg = await registration(realm);
  const sub = reg && await reg.pushManager.getSubscription().catch(() => null);
  if (!sub) return true;
  await post(realm, 'unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
  return sub.unsubscribe().then(() => true, () => false);
}

// Ngừng gửi tin cho người đang đăng nhập (gọi trước khi đăng xuất): máy chủ xóa đăng ký, trình duyệt vẫn giữ đăng ký
// để đúng người đó đăng nhập lại thì bật lại được ngay (không hỏi quyền lần nữa).
export async function pausePush(realm) {
  if (!pushSupported() || !REALMS[realm]) return false;
  const reg = await registration(realm);
  const sub = reg && await reg.pushManager.getSubscription().catch(() => null);
  if (!sub) return true;
  const r = await post(realm, 'unsubscribe', { endpoint: sub.endpoint }).catch(() => null);
  return !!r?.ok;
}

// Gọi trước khi đăng xuất: ngừng tin cho người này, tối đa ms (mạng chậm/mất mạng vẫn đăng xuất được). Không bao giờ ném lỗi.
export const pauseBeforeLogout = (realm, ms = 2000) => Promise.race([pausePush(realm).catch(() => false), new Promise((r) => setTimeout(r, ms))]);

export async function testPush(realm) {
  if (!pushSupported() || !REALMS[realm]) return false;
  const reg = await registration(realm);
  const sub = reg && await reg.pushManager.getSubscription().catch(() => null);
  if (!sub) return false;
  const r = await post(realm, 'test', { endpoint: sub.endpoint }).catch(() => null);
  return !!(r?.ok && r.data?.ok);
}
