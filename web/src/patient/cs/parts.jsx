// Phần dùng chung của các màn hình chia sẻ (nhóm CS): thời gian địa phương, nhãn mục, hộp đọc và đồng ý văn bản.
import './cs.css';
import { toVn } from '../../lib/format.js';
import { Badge, Check, Field, Select } from '../ui.jsx';

// Giờ Việt Nam (+07), dạng 'dd/mm/yyyy HH:mm'; không đọc được thì trả nguyên chuỗi
export const localTime = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(toVn(iso)); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : String(iso ?? ''); };
export const localDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }); };

const ITEM = { allergy: 'dị ứng', history: 'tiền sử', chronic: 'bệnh mạn tính', meds: 'thuốc', vaccines: 'tiêm chủng', visits: 'lượt khám' };
export const itemsText = (items) => (items ? Object.entries(items).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${ITEM[k] || k}`).join(', ') : '');

export const STATUS = {
  pending: ['warn', 'Đang chờ bạn'], approved: ['ok', 'Đã cho phép'], denied: ['bad', 'Đã từ chối'], expired: ['muted', 'Đã hết hạn'], cancelled: ['muted', 'Đã hủy'],
};
export const StatusBadge = ({ status }) => { const [tone, label] = STATUS[status] || ['muted', status]; return <Badge tone={tone}>{label}</Badge>; };

// Văn bản đồng ý có phiên bản + nút "Tôi đã đọc và đồng ý".
export function ConsentText({ text, accepted, onAccept }) {
  return (
    <div className="pa-stack">
      <div className="pa-row-between"><b>{text.title}</b><Badge tone="info">Phiên bản {text.version}</Badge></div>
      {text.draft ? <Badge tone="warn">Bản nháp, đang chờ luật sư duyệt</Badge> : null}
      <div className="cs-text" tabIndex={0} aria-label="Nội dung văn bản đồng ý">{text.text}</div>
      <Check checked={accepted} onChange={onAccept}>Tôi đã đọc và đồng ý với văn bản trên</Check>
    </div>
  );
}

// Chọn các mục được chia sẻ.
export function ScopePick({ scopes, value, onChange }) {
  const set = new Set(value);
  return (
    <div className="cs-checks" role="group" aria-label="Mục được chia sẻ">
      {scopes.map((s) => (
        <Check key={s.key} checked={set.has(s.key)} onChange={(on) => onChange(scopes.map((x) => x.key).filter((k) => (k === s.key ? on : set.has(k))))}>{s.label}</Check>
      ))}
    </div>
  );
}

export { Field, Select };
