// Thành phần dùng chung trong cổng nền tảng.
import { Tag } from '../ui/index.js';
import { usePlatform } from './ctx.js';

const TONE = { active: 'ok', trial: 'warn', grace: 'warn', restricted: 'bad', read_only: 'bad', suspended: 'bad', closed: undefined };

export function StatusTag({ status }) {
  const { meta } = usePlatform();
  return <Tag tone={TONE[status]}>{meta.statuses[status] || status}</Tag>;
}

export const INVOICE_KIND = { new: 'Kỳ đầu', renewal: 'Gia hạn', upgrade: 'Nâng gói/mua thêm' };

export function InvoiceTag({ inv }) {
  if (inv.status === 'paid') return <Tag tone="ok">Đã thu</Tag>;
  if (inv.status === 'void') return <Tag>Đã hủy</Tag>;
  return inv.overdue ? <Tag tone="bad">Quá hạn</Tag> : <Tag tone="warn">Chưa thu</Tag>;
}

// Viết hoa mã phòng khám khi lọc
export const upperCode = (s) => String(s || '').trim().toUpperCase();
