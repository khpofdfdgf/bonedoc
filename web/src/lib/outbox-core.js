// Phần THUẦN của hộp thư đi khi mất mạng (không IndexedDB, không fetch): phân loại kết quả, giãn cách gửi lại, chống trùng theo key,
// lọc đúng người + phòng khám, hết hạn. outbox.js dùng; kiểm thử bằng node (tests/wp-outbox.test.js).
//
// Một việc (item): { id, userId, clinic, method, url, label, key, createdAt, attempts, nextAt, status: 'pending' | 'failed', error?, body: <đã mã hóa, outbox.js lo> }

export const EXPIRE_MS = 24 * 3600e3;      // quá 24 giờ chưa gửi được: không gửi nữa, báo "Quá hạn"
export const BASE_DELAY_MS = 30e3;         // giãn cách gửi lại cơ bản
export const MAX_DELAY_MS = 10 * 60e3;
export const MAX_ITEMS = 200;
export const DP_EXPIRE_MS = 8 * 3600e3;    // nháp báo cáo CĐHA (key 'dp:'): dữ liệu y khoa, giữ trên máy tối đa 8 giờ

// Việc thuộc nháp báo cáo CĐHA của bác sĩ đọc phim (key 'dp:...')
export const isDraft = (it) => typeof it?.key === 'string' && it.key.startsWith('dp:');
// Hạn giữ trên máy của một việc (ms): nháp dp 8 giờ, việc khác 24 giờ
export const ttlOf = (it) => (isDraft(it) ? DP_EXPIRE_MS : EXPIRE_MS);
// Thân yêu cầu đem xếp hàng: bỏ take_over (tiếp quản nháp chỉ khi bác sĩ bấm trực tiếp lúc có mạng, không bao giờ gửi lại tự động)
export function queueBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('take_over' in body)) return body;
  const { take_over: _t, ...rest } = body;
  return rest;
}

// Kết quả một lần gửi -> 'ok' | 'duplicate' | 'auth' | 'retry' | 'fail'
//   { status } (mã HTTP) hoặc { network: true } (mất mạng/lỗi kết nối).
//   2xx ok; 409 máy chủ từ chối bản trùng = coi như đã có; 401 phiên hết hạn (dừng, chờ đăng nhập lại);
//   mất mạng, 408, 429, 5xx: gửi lại sau; 4xx khác: không gửi lại được (vào danh sách "không gửi được").
// item (không bắt buộc): việc nháp dp ('dp:') gặp 409 là XUNG ĐỘT thật (ca đã nộp/ký hoặc nháp của người khác), không phải bản trùng.
export function classify(r, item) {
  if (!r || r.network) return 'retry';
  const s = Number(r.status);
  if (s >= 200 && s < 300) return 'ok';
  if (s === 409) return isDraft(item) ? 'conflict' : 'duplicate';
  if (s === 401) return 'auth';
  if (s === 0 || s === 408 || s === 429 || s >= 500) return 'retry';
  return 'fail';
}
// Lỗi nên xếp hàng ngay khi gọi send(): mất mạng hoặc 502/503/504 (cổng/ máy chủ chưa sẵn sàng). Lỗi 4xx thì ném lỗi cho màn hình.
export const shouldQueue = (r) => !r || !!r.network || [502, 503, 504].includes(Number(r.status));

// Chờ bao lâu trước lần thử tiếp theo (ms): 30 giây, 60, 120, ... tối đa 10 phút. jitter 0..1 (kiểm thử truyền cố định)
export const backoff = (attempts, jitter = 0) => Math.round(Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1)) * (1 + 0.2 * jitter));

export const isMine = (it, userId, clinic) => it.userId === userId && (it.clinic || '') === (clinic || '');
export const expired = (it, now) => now - it.createdAt > ttlOf(it);

// Thêm việc mới. Cùng key (cùng người + phòng khám) đang CHỜ thì bị thay bằng bản mới. Trả mảng mới (không sửa mảng cũ).
export function enqueue(items, item) {
  const rest = item.key ? items.filter((x) => !(x.status === 'pending' && x.key === item.key && isMine(x, item.userId, item.clinic))) : items.slice();
  rest.push(item);
  return rest;
}
// Số việc mới nhất vượt MAX_ITEMS của người này thì không nhận thêm: trả true nếu còn chỗ.
export const hasRoom = (items, userId, clinic) => items.filter((x) => isMine(x, userId, clinic)).length < MAX_ITEMS;

// Các việc tới lượt gửi của đúng người + phòng khám, theo thứ tự tạo. force: bỏ qua giãn cách (bấm "Gửi lại").
export const due = (items, { userId, clinic, now, force = false }) =>
  items.filter((x) => x.status === 'pending' && isMine(x, userId, clinic) && (force || (x.nextAt ?? 0) <= now)).sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);

// Áp kết quả lên một việc -> { remove: true } | { stop: true } | { patch: {...} }
//   ok / duplicate: bỏ khỏi hàng; auth: giữ nguyên, dừng cả lượt gửi; retry: tăng số lần, đặt giờ thử lại; fail: chuyển sang "không gửi được" kèm lỗi.
export function applyOutcome(item, outcome, now, { error = '', jitter = 0 } = {}) {
  switch (outcome) {
    case 'ok': case 'duplicate': return { remove: true };
    case 'auth': return { stop: true };
    case 'retry': { const attempts = (item.attempts || 0) + 1; return { patch: { attempts, nextAt: now + backoff(attempts, jitter) } }; }
    // không gửi được nữa: bỏ luôn thân yêu cầu (dữ liệu sức khỏe) khỏi máy, chỉ giữ nhãn + lỗi để người dùng biết mà nhập lại
    case 'conflict': return { patch: { status: 'failed', error: 'Nháp chưa lưu: ca đã có người khác sửa hoặc đã ký. Mở ca để xem.', body: null } };
    default: return { patch: { status: 'failed', error: String(error || 'Máy chủ từ chối').slice(0, 200), body: null } };
  }
}
// Việc quá hạn -> patch chuyển sang failed, bỏ thân yêu cầu
export const expirePatch = (it) => ({ status: 'failed', error: `Quá hạn (hơn ${ttlOf(it) / 3600e3} giờ chưa gửi được)`, body: null });
// Đăng xuất: mọi việc (chờ + không gửi được) của người này trên máy (mọi phòng khám)
export const ofUser = (items, userId) => items.filter((x) => x.userId === userId);
// Việc quá hạn của MỌI người trên máy (máy dùng chung: người đó có thể không quay lại) -> danh sách cần expirePatch
export const expiredAll = (items, now) => items.filter((x) => x.status === 'pending' && expired(x, now));
// Chỉ xếp hàng được thao tác gửi lại an toàn: PUT/DELETE (ghi đè), hoặc có key (máy chủ từ chối bản trùng bằng 409).
// POST không key gửi lại có thể tạo bản trùng khi lần đầu máy chủ đã nhận mà mất phản hồi.
export const replaySafe = (method, key) => !!key || method === 'PUT' || method === 'DELETE';

export const summary = (items, userId, clinic) => {
  const mine = items.filter((x) => isMine(x, userId, clinic));
  return { pending: mine.filter((x) => x.status === 'pending').length, failed: mine.filter((x) => x.status === 'failed').map((x) => ({ id: x.id, label: x.label, error: x.error || '' })) };
};
