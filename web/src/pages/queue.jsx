// Hàng chờ: theo phòng, gọi số (đọc giọng tiếng Việt), gọi lại, trạng thái. Tự làm mới mỗi 10 giây. Màn hình TV mở ở trang riêng.
import { useState } from 'react';
import { api, clinic } from '../lib/api.js';
import { useAction, useApi, useInterval } from '../lib/hooks.js';
import { qs } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Select, Table, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import KioskLinkPopup from './reception/KioskLinkPopup.jsx';

const ST = { waiting: 'Chờ khám', called: 'Đã gọi', examining: 'Đang khám', lab_wait: 'Chờ CLS', done: 'Hoàn tất', left: 'Bỏ về' };

const say = (t) => {
  try { const u = new SpeechSynthesisUtterance(t); u.lang = 'vi-VN'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* không hỗ trợ */ }
};

export default function Queue() {
  const { hasRole } = useSession();
  // technician: chỉ xem và gọi số
  const labOnly = hasRole('technician') && !['receptionist', 'nurse', 'doctor', 'manager'].some(hasRole);
  const [room, setRoom] = useState('');
  const [withName, setWithName] = useState(false);
  const rooms = useApi('/api/reception/rooms');
  const st = useApi('/api/reception/queue' + qs({ room }));
  useInterval(() => st.reload(), 10000);

  const [act] = useAction(async (a, x) => {
    const id = x.visit_id;
    if (a === 'recall') {
      const r = await api(`/api/reception/queue/${id}/recall`, 'POST', { with_name: withName });
      if (r.speech) say(r.speech); else toast('Vắng mặt tạm, đã đẩy lùi');
    } else if (a === 'restore') await api(`/api/reception/queue/${id}/restore`, 'POST');
    else if (a === 'left') {
      const reason = await promptBox('Lý do bệnh nhân bỏ về (bắt buộc):', { required: true });
      if (!reason) return;
      await api(`/api/reception/queue/${id}/state`, 'POST', { state: a, reason });
    } else await api(`/api/reception/queue/${id}/state`, 'POST', { state: a });
    st.reload();
  });
  const [next, calling] = useAction(async () => {
    if (!room) { toast('Chọn phòng trước', true); return; }
    const r = await api('/api/reception/queue/call-next', 'POST', { room, with_name: withName });
    if (r.empty) toast('Hết người chờ'); else say(r.speech);
    st.reload();
  });

  const actions = (x) => {
    const s = x.display_state;
    const b = (a, label) => <Button key={a} onClick={() => act(a, x)}>{label}</Button>;
    return (
      <span className="inline">
        {s === 'called' && b('recall', `Gọi lại (${x.calls})`)}
        {s === 'called' && !labOnly && b('examining', 'Vào khám')}
        {!labOnly && s === 'examining' && b('lab_wait', 'Đi CLS')}
        {!labOnly && s === 'examining' && hasRole('doctor') && b('done', 'Xong')}
        {!labOnly && s === 'lab_wait' && b('returned', 'Quay lại')}
        {!labOnly && ['waiting', 'called', 'lab_wait'].includes(s) && b('left', 'Bỏ về')}
        {!labOnly && s === 'waiting' && x.absent_count > 0 && b('restore', 'Có mặt')}
      </span>
    );
  };

  const columns = [
    { key: 'no', label: 'Số', render: (x) => <><b>{x.display_no}</b> {x.cls ? <Tag tone="warn">{x.cls === 2 ? 'cấp cứu' : 'ưu tiên'}</Tag> : null}</> },
    { key: 'room', label: 'Phòng' },
    { key: 'full_name', label: 'Bệnh nhân', render: (x) => <>{x.full_name}{x.absent_count ? <> <Tag tone="bad">vắng {x.absent_count}</Tag></> : null}</> },
    { key: 'state', label: 'Trạng thái', render: (x) => ST[x.display_state] || x.display_state },
    { key: 'wait', label: 'Chờ', num: true, className: '', render: (x) => <span className={x.wait_alert ? 'warn' : ''}>{x.wait_minutes}′{x.est_wait_minutes != null ? ` (ước ${x.est_wait_minutes}′)` : ''}</span> },
    { key: 'act', label: '', render: actions },
  ];

  return (
    <div data-page="queue">
      <Toolbar>
        <Field label="Phòng">
          <Select value={room} onChange={(e) => setRoom(e.target.value)} placeholder="Tất cả" options={(rooms.data || []).map((r) => [r.code, `${r.code} (${r.prefix})`])} />
        </Field>
        <label><input type="checkbox" checked={withName} onChange={(e) => setWithName(e.target.checked)} /> Đọc tên đầy đủ</label>
        <Button variant="pri" icon="bell" busy={calling} onClick={() => next()}>Gọi tiếp</Button>
        <Button variant="ghost" icon="eye" onClick={() => window.open('/modules/queue_tv.html' + (clinic() ? '?clinic=' + encodeURIComponent(clinic()) : ''), '_blank')}>Mở màn hình TV</Button>
      </Toolbar>
      <Async state={st}>
        {(d) => <Card><Table rows={d.items} rowKey="visit_id" columns={columns} empty={<Empty text="Hàng chờ trống" icon="list-ordered" />} /></Card>}
      </Async>
      <KioskLinkPopup onLinked={() => st.reload()} />
    </div>
  );
}
