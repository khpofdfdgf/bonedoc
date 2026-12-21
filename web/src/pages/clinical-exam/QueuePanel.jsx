// Hàng chờ khám bên trái: bấm một bệnh nhân = bắt đầu khám (POST visits/:id/start) rồi mở phiếu khám.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, Card, Empty, Icon, Tag } from '../../ui/index.js';
import { A, GENDER, ageText } from './common.js';
import s from './exam.module.css';

export default function QueuePanel({ rows, activeId, onOpen, onReload }) {
  const [busy, setBusy] = useState(false);
  const start = async (v) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api(`${A}/visits/${v.id}/start`, 'POST');
      await onOpen(r.encounter_id);
      onReload();
    } catch { /* api đã hiện toast */ } finally { setBusy(false); }
  };
  return (
    <Card title={<>Hàng chờ khám <Tag>{rows.length}</Tag></>} icon="list-ordered"
      actions={<Button variant="ghost" iconOnly icon="refresh" title="Làm mới hàng chờ" onClick={onReload} />}>
      {rows.length ? (
        <div className={s.qlist}>
          {rows.map((v) => (
            <button key={v.id} type="button" className={`ghost ${s.qitem} ${v.encounter_id && v.encounter_id === activeId ? s.on : ''}`} disabled={busy} onClick={() => start(v)}>
              <span>
                <b>#{v.queue_no} {v.full_name}</b><br />
                <span className="muted">{ageText(v.age_months ?? null) || v.dob || ''} {GENDER[v.gender] || ''} · {v.reason || 'Chưa ghi lý do'}</span>
              </span>
              <span className={s.qtags}>
                {v.status === 'examining' && <Tag tone="ok">đang khám</Tag>}
                {v.priority ? <Tag tone="warn">ưu tiên</Tag> : null}
                {v.has_allergy ? <Tag tone="bad">dị ứng</Tag> : null}
              </span>
            </button>
          ))}
        </div>
      ) : <Empty text="Không có bệnh nhân chờ khám" icon="users" />}
    </Card>
  );
}

export const EmptyWorkspace = () => (
  <Card><Empty text="Chọn bệnh nhân ở hàng chờ để bắt đầu khám" icon="stethoscope" /></Card>
);

// Biểu tượng nhỏ dùng lại ở nhiều thẻ
export const H3 = ({ icon, children }) => <h3 className="inline"><Icon name={icon} /> {children}</h3>;
