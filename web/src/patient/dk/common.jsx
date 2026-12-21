// Dùng chung cho các màn hình và thẻ của nhóm DK.
import './dk.css';
import { useEffect, useState } from 'react';
import { useInterval } from '../lib.js';
import { Badge, Card } from '../ui.jsx';

export const STATUS = {
  pending: ['Chờ xác nhận', 'warn'], confirmed: ['Đã xác nhận', 'ok'], arrived: ['Đã đến', 'info'], in_progress: ['Đang khám', 'info'],
  done: ['Đã khám', 'muted'], cancelled: ['Đã hủy', 'bad'], no_show: ['Vắng mặt', 'bad'],
};
export const StatusBadge = ({ status }) => { const [t, tone] = STATUS[status] || [status, 'muted']; return <Badge tone={tone}>{t}</Badge>; };

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const wdShort = (d) => WD[new Date(String(d).slice(0, 10) + 'T00:00:00').getDay()];
export const dm = (d) => String(d).slice(0, 10).split('-').reverse().slice(0, 2).join('/');
export const hm = (s) => String(s).slice(11, 16);
export const dayTime = (s) => `${hm(s)} ${dm(s)}`;
export const isoDay = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
// Đang khám (còn hiệu lực trong ngày) hay đã xong
export const QUEUE_LIVE = new Set(['waiting', 'called', 'examining', 'lab_wait']);

export const REFRESH_MS = 15000;
const TEXT = {
  waiting: ['Đang chờ đến lượt', 'info'], called: ['Đến lượt bạn, mời vào phòng khám', 'ok'], examining: ['Đang khám', 'ok'],
  lab_wait: ['Đang chờ kết quả cận lâm sàng', 'warn'], done: ['Đã khám xong', 'muted'], left: ['Đã rời hàng chờ', 'muted'],
};

// Tự gọi lại khi trang đang hiện; dừng khi ẩn (tiết kiệm pin, mạng)
export function useLive(reload) {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const f = () => { setVisible(document.visibilityState !== 'hidden'); if (document.visibilityState !== 'hidden') reload(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [reload]);
  useInterval(reload, visible ? REFRESH_MS : null);
}

export function Ticket({ v }) {
  const [label, tone] = TEXT[v.state] || [v.state, 'muted'];
  const live = QUEUE_LIVE.has(v.state);
  return (
    <Card tone={v.state === 'called' ? 'ok' : undefined} className="dk-queue-no" aria-live="polite">
      <div className="pa-muted">{v.tenant_name}{v.room ? ` · Phòng ${v.room}` : ''}</div>
      <div className="pa-muted">Số của bạn</div>
      <div className={'pa-big' + (v.state === 'called' ? ' dk-pulse' : '')}>{v.display_no}</div>
      <div className="dk-queue-state"><Badge tone={tone}>{label}</Badge></div>
      {v.state === 'waiting' ? (
        <div className="dk-meter">
          <div><b>{v.ahead}</b><span>người trước bạn</span></div>
          {v.est_wait_minutes != null ? <div><b>~{v.est_wait_minutes}</b><span>phút dự kiến</span></div> : null}
        </div>
      ) : null}
      {live && v.current_no ? <p className="pa-muted" style={{ marginTop: 10 }}>Đang gọi số: <b>{v.current_no}</b></p> : null}
      {v.doctor_name ? <p className="pa-muted">Bác sĩ: {v.doctor_name}</p> : null}
    </Card>
  );
}

export const dueBadge = (f) => (f.status === 'booked' ? <Badge tone="ok">Đã đặt lịch</Badge>
  : f.overdue ? <Badge tone="bad">Quá hạn {-f.days_left} ngày</Badge>
    : f.days_left <= 7 ? <Badge tone="warn">Còn {f.days_left} ngày</Badge> : <Badge tone="info">Còn {f.days_left} ngày</Badge>);