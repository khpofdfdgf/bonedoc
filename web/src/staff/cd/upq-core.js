// Hàng chờ tải ảnh CĐHA khi mất mạng: phần THUẦN (không IndexedDB, không fetch), kiểm thử bằng node (tests/ct9.test.js).
// Một việc (item): { id, userId, clinic, orderId, orderCode, name, size, kind, clientKey, createdAt, attempts, nextAt, status: 'pending' | 'failed', error?, blob: <đã mã hóa, upq.js lo> }
// Giới hạn rõ ràng (ảnh nằm trên máy, mã hóa AES-GCM): mỗi tệp ≤ 25 MB, tối đa 40 tệp, tổng ≤ 120 MB mỗi người; quá 24 giờ chưa gửi được thì bỏ.
import { backoff } from '../../lib/outbox-core.js';

export const LIMIT = { fileBytes: 25 * 1048576, totalBytes: 120 * 1048576, files: 40, ttlMs: 24 * 3600e3 };
export const LIMIT_TEXT = 'Khi mất mạng, app giữ tối đa 40 tệp chờ gửi, mỗi tệp tối đa 25 MB, tổng tối đa 120 MB';

// Mã chống trùng (client_key) 8-64 ký tự [A-Za-z0-9_-]; máy chủ so theo (ca, mã). bytes: 16 byte ngẫu nhiên.
export const makeKey = (bytes) => 'u' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export const isMine = (it, userId, clinic) => it.userId === userId && (it.clinic || '') === (clinic || '');

// Còn chỗ cho một tệp size byte không? -> { ok: true } | { ok: false, reason }
export function roomFor(items, userId, clinic, size) {
  const mine = items.filter((x) => isMine(x, userId, clinic) && x.status === 'pending');
  if (!(size > 0)) return { ok: false, reason: 'Tệp rỗng' };
  if (size > LIMIT.fileBytes) return { ok: false, reason: `Tệp lớn hơn ${LIMIT.fileBytes / 1048576} MB, không giữ được khi mất mạng. Cần có mạng để tải lên` };
  if (mine.length >= LIMIT.files) return { ok: false, reason: `Đã có ${LIMIT.files} tệp chờ mạng, chưa nhận thêm. Hãy đợi có mạng để gửi bớt` };
  if (mine.reduce((a, x) => a + x.size, 0) + size > LIMIT.totalBytes) return { ok: false, reason: `Các tệp chờ mạng đã gần ${LIMIT.totalBytes / 1048576} MB, chưa nhận thêm. Hãy đợi có mạng để gửi bớt` };
  return { ok: true };
}

// Kết quả một lần gửi -> 'ok' | 'auth' | 'retry' | 'fail'.  { status } hoặc { network: true }.
export function classify(r) {
  if (!r || r.network) return 'retry';
  const s = Number(r.status);
  if (s >= 200 && s < 300) return 'ok';
  if (s === 401) return 'auth';
  if (s === 0 || s === 408 || s === 429 || s >= 500) return 'retry';
  return 'fail';
}

// B-13: KHÔNG xóa hàng chờ ngay khi phiên hết hạn (người chụp ở nơi mất sóng sẽ mất việc, đăng nhập lại là gửi tiếp được).
// Chỉ xóa khi đã thấy máy chủ báo hết phiên (401) VÀ lần cuối thấy phiên hợp lệ cách đây hơn 8 giờ (ảnh bệnh nhân không nằm lại trên máy bỏ quên).
export const SESSION_GRACE_MS = 8 * 3600e3;
export const sessionLapsed = (seenAt, now, loggedOut) => !!loggedOut && Number.isFinite(seenAt) && now - seenAt > SESSION_GRACE_MS;

export const expired = (it, now) => now - it.createdAt > LIMIT.ttlMs;
export const expiredAll = (items, now) => items.filter((x) => x.status === 'pending' && expired(x, now));
export const due = (items, { userId, clinic, now, force = false }) =>
  items.filter((x) => x.status === 'pending' && isMine(x, userId, clinic) && (force || (x.nextAt ?? 0) <= now)).sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);

// Áp kết quả lên một việc -> { remove: true } | { stop: true } | { patch }
export function applyOutcome(item, outcome, now, { error = '', jitter = 0 } = {}) {
  switch (outcome) {
    case 'ok': return { remove: true };
    case 'auth': return { stop: true };
    case 'retry': { const attempts = (item.attempts || 0) + 1; return { patch: { attempts, nextAt: now + backoff(attempts, jitter) } }; }
    default: return { patch: { status: 'failed', error: String(error || 'Máy chủ từ chối tệp này').slice(0, 200), blob: null } };
  }
}
export const expirePatch = () => ({ status: 'failed', error: `Quá hạn (hơn ${LIMIT.ttlMs / 3600e3} giờ chưa gửi được), hãy chọn lại tệp`, blob: null });

// Các phần còn phải gửi: máy chủ báo đã có `have` thì bỏ qua (tiếp tục dở dang, không gửi lại từ đầu).
export const missingParts = (parts, have = []) => { const h = new Set(have); return Array.from({ length: parts }, (_, n) => n).filter((n) => !h.has(n)); };

export const forOrder = (items, userId, clinic, orderId) => items.filter((x) => isMine(x, userId, clinic) && x.orderId === orderId);
export const summary = (items, userId, clinic) => {
  const mine = items.filter((x) => isMine(x, userId, clinic));
  return { pending: mine.filter((x) => x.status === 'pending').length, failed: mine.filter((x) => x.status === 'failed').length };
};
