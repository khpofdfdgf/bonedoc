// Phần THUẦN của app Giao hàng (không React, không DOM): kiểm thử bằng node (tests/m-gh.test.js).
//   fitUnder / compressSteps   nén ảnh dưới giới hạn của máy chủ (PHOTO_MAX, SIGNATURE_MAX ở modules/delivery/lib.js)
//   normalizeOrder / sortOrders / splitOrders   chuẩn hóa dữ liệu đơn: CHỈ trường người giao cần (không tên thuốc, không chẩn đoán)
//   buildDeliverBody / buildFailBody   kiểm tra như máy chủ rồi dựng thân yêu cầu
//   codByDay   gom tiền thu hộ theo ngày
// Giới hạn ảnh phải khớp modules/delivery/lib.js: PHOTO_MAX = 1 MB, SIGNATURE_MAX = 300 KB (sau khi giải mã base64).

export const PHOTO_MAX = 1 << 20;
export const SIGNATURE_MAX = 300 * 1024;
// Đích nén thấp hơn giới hạn một chút (chừa chỗ cho khác biệt cách đếm byte).
export const PHOTO_TARGET = 900 * 1024;
export const SIGNATURE_TARGET = 250 * 1024;

// Số byte sau khi giải mã base64 của một data URL (0 nếu không đúng dạng).
export function dataUrlBytes(url) {
  const m = /^data:[a-z/+.-]+;base64,([A-Za-z0-9+/]*={0,2})$/.exec(String(url || ''));
  if (!m) return 0;
  const b = m[1];
  return Math.floor((b.length * 3) / 4) - (b.endsWith('==') ? 2 : b.endsWith('=') ? 1 : 0);
}

// Kích thước mới khi thu nhỏ cho cạnh dài không quá maxSide (không phóng to).
export function fitSide(w, h, maxSide) {
  const k = Math.min(1, maxSide / Math.max(1, w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

// Các bước nén ảnh chụp: cạnh dài giảm dần, mỗi cạnh thử chất lượng JPEG giảm dần.
export function compressSteps(sides = [1280, 1024, 800, 640, 480], qualities = [0.8, 0.65, 0.5, 0.35]) {
  const out = [];
  for (const side of sides) for (const quality of qualities) out.push({ side, quality });
  return out;
}

// Thử lần lượt từng bước: encode(step) -> data URL. Trả data URL đầu tiên ≤ maxBytes. Không bước nào đủ nhỏ: ném lỗi.
// encode có thể là async. Dừng sớm ở bước đầu tiên đạt.
export async function fitUnder(encode, steps, maxBytes) {
  for (const step of steps) {
    const url = await encode(step);
    const n = dataUrlBytes(url);
    if (n > 0 && n <= maxBytes) return url;
  }
  throw new Error('Ảnh quá lớn, không thu nhỏ được dưới giới hạn. Hãy chụp lại gần hơn hoặc ít chi tiết hơn.');
}

// ---------- Đơn ----------
export const STATUS = {
  assigned: { tone: 'info', label: 'Chờ nhận hàng' },
  in_transit: { tone: 'warn', label: 'Đang giao' },
  delivered: { tone: 'ok', label: 'Đã giao' },
  failed: { tone: 'bad', label: 'Giao không thành công' },
  returned: { tone: 'muted', label: 'Đã hoàn kho' },
  cancelled: { tone: 'muted', label: 'Đã hủy' },
  packed: { tone: 'muted', label: 'Chờ gán' },
};
export const EVENT = {
  assign: 'Được gán giao', reassign: 'Đổi người giao', redeliver: 'Cho giao lại', pickup: 'Nhận hàng, bắt đầu giao', delivered: 'Đã giao',
  failed: 'Giao không thành công', return: 'Hoàn về kho', cancel: 'Hủy đơn', otp_wrong: 'Nhập sai mã nhận hàng', otp_locked: 'Mã nhận hàng bị khóa',
  cold_temp: 'Ghi nhiệt độ hàng lạnh', otp_resend: 'Gửi lại mã nhận hàng', otp_reset: 'Điều phối gửi mã mới', fee: 'Tính lại phí giao', cod_submitted: 'Nộp tiền thu hộ',
};

// Dữ liệu một đơn cho màn hình: chỉ lấy trường cần. Ghi chú của đơn thuốc (do bác sĩ/dược sĩ gõ tự do) bị bỏ để không lộ tên thuốc/chẩn đoán.
export function normalizeOrder(d) {
  const x = d || {};
  return {
    id: x.id, code: String(x.code || ''), status: x.status || '',
    recipient: String(x.recipient_name || '').trim(), phone: String(x.recipient_phone || '').trim(), address: String(x.address || '').trim(),
    note: String((x.source_type === 'prescription' ? x.courier_note : x.note) || '').trim(),   // đơn thuốc: chỉ ghi chú cho người giao (courier_note), không bao giờ note tự do
    cod: Math.max(0, Number(x.cod_amount) || 0), cold: !!x.requires_cold, hasSeal: !!x.has_seal, overdue: !!x.overdue,
    scheduled: x.scheduled_at || null, attempts: Number(x.attempts) || 0, maxAttempts: Number(x.max_attempts) || 0,
    pickedAt: x.picked_at || null, coldInfo: x.cold || null, deliveredAt: x.delivered_at || null, updatedAt: x.updated_at || null,
  };
}

// Đang giao lên đầu, rồi quá hạn, rồi theo giờ hẹn (không hẹn: cuối), rồi mã đơn.
export function sortOrders(rows) {
  const key = (o) => [o.status === 'in_transit' ? 0 : 1, o.overdue ? 0 : 1, o.scheduled || '9999', o.id];
  return rows.slice().sort((a, b) => { const ka = key(a), kb = key(b); for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1; return 0; });
}

// { todo: đơn cần làm (chờ nhận + đang giao), done: đã xong (đã giao, giao không thành công, hoàn kho) }
export function splitOrders(list) {
  const rows = (list || []).map(normalizeOrder);
  return {
    todo: sortOrders(rows.filter((o) => o.status === 'assigned' || o.status === 'in_transit')),
    done: rows.filter((o) => ['delivered', 'failed', 'returned'].includes(o.status)).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))),
  };
}

export const digits = (s) => String(s ?? '').replace(/\D/g, '');
export const telUrl = (p) => 'tel:' + String(p || '').replace(/[^\d+]/g, '');
export const mapUrl = (addr) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr || '');
export const sealOf = (text) => String(text ?? '').trim().toUpperCase();

// Giờ hẹn hiển thị: '2026-12-22T09:30' -> '09:30 22/12'
export function whenShort(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(s || ''));
  if (!m) return '';
  return (m[4] ? `${m[4]}:${m[5]} ` : '') + `${m[3]}/${m[2]}`;
}

// ---------- Chuỗi lạnh (GT-25): khớp modules/delivery/lib.js (COLD_MIN, COLD_MAX, parseTemp) ----------
export const COLD_MIN = 2;
export const COLD_MAX = 8;
// Nhiệt độ gõ vào ("5", "5.5", "5,5") -> { ok, value } hoặc { ok: false, message }. Tối đa một chữ số thập phân, -40..60 °C.
export function parseTemp(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!s) return { ok: false, message: 'Nhập nhiệt độ (°C)' };
  if (!/^-?\d{1,2}(\.\d)?$/.test(s)) return { ok: false, message: 'Nhiệt độ chỉ ghi tối đa một chữ số thập phân, ví dụ 5.5' };
  const value = Number(s);
  if (value < -40 || value > 60) return { ok: false, message: 'Nhiệt độ ngoài khoảng đo được (-40 đến 60 °C), kiểm tra lại số' };
  return { ok: true, value };
}
export const tempOut = (v) => v < COLD_MIN || v > COLD_MAX;
// Phần nhiệt độ của thân yêu cầu cho đơn lạnh: { ok, body } hoặc { ok: false, field, message }
export function coldFields(f) {
  const t = parseTemp(f.temp);
  if (!t.ok) return { ok: false, field: 'temp_c', message: t.message };
  const body = { temp_c: t.value };
  if (tempOut(t.value)) {
    const why = String(f.tempReason || '').trim();
    if (why.length < 3) return { ok: false, field: 'temp_reason', message: `Nhiệt độ ${t.value} °C ngoài ${COLD_MIN}-${COLD_MAX} °C: ghi lý do` };
    body.temp_reason = why.slice(0, 300);
  }
  return { ok: true, body };
}
// Mã chống bấm trùng cho một lần thao tác (8-64 ký tự chữ, số, gạch). Một form giữ một mã cho tới khi thành công.
export function newClientRef() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '');
  return Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10).padEnd(8, '0')).join('');
}

// ---------- Thân yêu cầu (kiểm tra như máy chủ để báo lỗi sớm; máy chủ vẫn kiểm lại) ----------
// f: { otp, name, relation, photo, refused, signature, ack, note, geo }  cfg: /api/delivery/config/public
export function buildDeliverBody(f, cfg = {}) {
  const bad = (field, message) => ({ ok: false, field, message });
  const name = String(f.name || '').trim();
  if (name.length < 2) return bad('recipient_name', 'Nhập tên người nhận');
  if (!String(f.relation || '').trim()) return bad('relation', 'Chọn quan hệ với người bệnh');
  if (!/^\d{6}$/.test(String(f.otp || '').trim())) return bad('otp', 'Nhập mã nhận hàng 6 số (hỏi người nhận)');
  const refused = !!f.refused;
  let cold = null;
  if (f.cold) { cold = coldFields(f); if (!cold.ok) return bad(cold.field, cold.message); }
  if (!refused && !f.photo) return bad('photo', 'Chụp ảnh gói hàng bằng camera, hoặc chọn người nhận từ chối chụp');
  if (!refused && !f.ack) return bad('notice_ack', 'Cần báo cho người nhận về việc chụp ảnh và xác nhận');
  if ((refused || cfg.require_signature) && !f.signature) return bad('signature', refused ? 'Người nhận từ chối chụp: cần chữ ký' : 'Cần chữ ký người nhận');
  if (f.photo && dataUrlBytes(f.photo) > PHOTO_MAX) return bad('photo', 'Ảnh quá lớn');
  if (f.signature && dataUrlBytes(f.signature) > SIGNATURE_MAX) return bad('signature', 'Chữ ký quá lớn');
  const body = { otp: String(f.otp).trim(), recipient_name: name, relation: String(f.relation), photo_refused: refused, notice_ack: !refused, signature: f.signature || null };
  if (!refused) body.photo = f.photo;
  if (f.note && String(f.note).trim()) body.note = String(f.note).trim().slice(0, 500);
  if (cold) Object.assign(body, cold.body);
  if (f.clientRef) body.client_ref = f.clientRef;
  if (f.geo && Number.isFinite(f.geo.lat) && Number.isFinite(f.geo.lng)) { body.lat = f.geo.lat; body.lng = f.geo.lng; }
  return { ok: true, body };
}

export function buildFailBody(f, cfg = {}) {
  const bad = (field, message) => ({ ok: false, field, message });
  if (!f.reason || !(cfg.fail_reasons || {})[f.reason]) return bad('reason', 'Chọn lý do giao không thành công');
  if (f.reason === 'other' && String(f.note || '').trim().length < 3) return bad('note', 'Ghi rõ lý do');
  if (!f.photo) return bad('photo', 'Cần chụp ảnh hiện trường');
  if (dataUrlBytes(f.photo) > PHOTO_MAX) return bad('photo', 'Ảnh quá lớn');
  const body = { reason: f.reason, photo: f.photo };
  if (f.clientRef) body.client_ref = f.clientRef;
  if (f.note && String(f.note).trim()) body.note = String(f.note).trim().slice(0, 500);
  if (f.geo && Number.isFinite(f.geo.lat) && Number.isFinite(f.geo.lng)) { body.lat = f.geo.lat; body.lng = f.geo.lng; }
  return { ok: true, body };
}

// ---------- Thu hộ ----------
// rows: [{ delivery_id, amount, collected_at, handed }] -> [{ day, total, pending, count, rows }] mới nhất trước
export function codByDay(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const day = String(r.collected_at || '').slice(0, 10);
    const g = by.get(day) || { day, total: 0, pending: 0, count: 0, rows: [] };
    g.total += r.amount; g.count++; if (!r.handed) g.pending += r.amount; g.rows.push(r);
    by.set(day, g);
  }
  return [...by.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
}

// Mất mạng: CHỈ "giao không thành công" xếp hàng được (máy chủ từ chối bản trùng bằng 409 và 409 chỉ có nghĩa đó).
// Nhận hàng, giao thành công, gửi lại mã, nộp tiền: cần mạng (xem docs/wave5/GH.md).
export const QUEUEABLE = ['fail'];
export const canQueue = (action) => QUEUEABLE.includes(action);
