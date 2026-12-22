// Thành phần dùng chung trong app Ca chụp (thư mục con: không tự đăng ký màn hình).
import { Badge, Icon } from '../ui.js';
import { ageGender, dmy } from '../lib.js';
import { STATUS, PRIORITY, modalityLabel, slotText } from './lib.js';
import './cd.css';

export const StatusBadge = ({ status }) => <Badge tone={STATUS[status]?.tone || 'muted'}>{STATUS[status]?.label || status}</Badge>;
export const PriorityBadge = ({ priority }) => (priority && priority !== 'routine' ? <Badge tone={PRIORITY[priority]?.tone || 'warn'}>{PRIORITY[priority]?.label || priority}</Badge> : null);

// Nhận diện người bệnh 2 yếu tố: họ tên + ngày sinh + mã ca, cỡ chữ lớn (WAVE5_BRIEF mục 2.3).
export function Who({ o }) {
  const p = o.patient || {};
  return (
    <div className="cd-who" data-cd="who">
      <div className="cd-who-name">{p.full_name}</div>
      <div className="cd-who-meta">
        <span>Sinh <b>{dmy(p.dob) || '—'}</b></span>
        {ageGender(p.dob, p.gender) ? <span>{ageGender(p.dob, p.gender)}</span> : null}
        <span>Mã ca <b>{o.code}</b></span>
      </div>
    </div>
  );
}

// Lưu ý an toàn nổi bật (dị ứng cản quang, thai kỳ...) + cản quang.
export function Safety({ o }) {
  if (!o.safety_note && !o.contrast) return null;
  return (
    <div className="cd-safety" role="alert" data-cd="safety">
      <Icon name="alert-triangle" size={22} />
      <span>{o.contrast ? 'CÓ cản quang. ' : ''}{o.safety_note ? `Lưu ý an toàn: ${o.safety_note}` : 'Hỏi dị ứng thuốc cản quang, thai kỳ trước khi chụp.'}</span>
    </div>
  );
}

export const typeText = (o) => [modalityLabel(o.modality), o.body_part].filter(Boolean).join(' · ');
export const apptText = (o) => (o.scheduled_at ? slotText(o.scheduled_at) : '');
