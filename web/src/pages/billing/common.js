// Mã dùng chung cho nhóm F1 (thu ngân, bảng giá, sổ quỹ, thu hộ COD, bảng điều khiển).
import { api } from '../../lib/api.js';

// Gọi API tài chính: fin('/receipts/5') = api('/api/finance/receipts/5')
export const fin = (u, m, b, o) => api('/api/finance' + u, m, b, o);

export const METHODS = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', qr: 'QR', card: 'Thẻ (POS)', advance: 'Trừ tạm ứng' };
export const RECEIPT_STATE = { unpaid: ['warn', 'Chưa thu'], partial: ['warn', 'Thu một phần'], paid: ['ok', 'Đã thu đủ'], cancelled: ['bad', 'Đã hủy'], refunded: ['bad', 'Đã hoàn'] };
export const PAYER = { bhyt: 'BHYT', self: 'Viện phí' };

// Tag của trạng thái theo bảng { khóa: [tone, nhãn] }
export const stateOf = (map, k) => map[k] || ['warn', k];

// Số nhập tay (chuỗi) -> số, rỗng -> undefined
export const numOrU = (v) => (v === '' || v == null ? undefined : Number(v));
