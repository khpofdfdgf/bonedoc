// Điều dưỡng: một thủ thuật được giao (dd_task?id=ID). Làm xong -> ghi kết quả (cần có mạng, không xếp hàng khi mất mạng).
import { useState } from 'react';
import { api, go, toast, useApi, useAction, date } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Item, Field, Textarea, ask } from '../ui.js';
import { Ident } from '../dd/common.jsx';

export const roles = ['nurse'];
export const tab = 'dd_tasks';

export default function DdTask({ params }) {
  const id = Number(params.id);
  const st = useApi(id ? `/api/m/dd/tasks/${id}` : null);
  return (
    <Screen title="Thủ thuật" back="dd_tasks">
      {!id ? <Item icon="alert-triangle" title="Thiếu thủ thuật" sub="Mở từ danh sách thủ thuật." href="#dd_tasks" /> : <Load s={st}>{(d) => <Body d={d} reload={st.reload} />}</Load>}
    </Screen>
  );
}

function Body({ d, reload }) {
  const [note, setNote] = useState('');
  const done = d.status === 'done';
  const [finish, busy] = useAction(async () => {
    if (navigator.onLine === false) { toast('Cần có mạng để ghi kết quả thủ thuật', true); return; }
    const yes = await ask(`Xác nhận đã làm xong "${d.service_name}" cho ${d.full_name} (sinh ${String(d.dob || '').slice(0, 4)}, mã ${d.patient_code})? Không hoàn tác được ở đây.`, { title: 'Làm xong thủ thuật', ok: 'Đã làm xong', cancel: 'Chưa' });
    if (!yes) return;
    await api(`/api/clinical/orders/${d.id}/result`, 'POST', { result: note.trim() || 'Đã thực hiện' });
    toast('Đã ghi kết quả thủ thuật');
    go('dd_tasks');
  });
  return (
    <>
      <Ident p={d} />
      <Section title="Thủ thuật">
        <div className="pa-list">
          <Item icon="clipboard-list" title={d.service_name} sub={d.quantity > 1 ? `Số lượng ${d.quantity}` : undefined} right={done ? <Badge tone="ok">Đã xong</Badge> : <Badge tone="warn">Chờ làm</Badge>} />
          {d.note ? <Item icon="info" title="Dặn của bác sĩ" sub={d.note} /> : null}
          {done ? <Item icon="check" title="Kết quả" sub={`${d.result || ''}${d.result_at ? ' · ' + date(d.result_at) : ''}`} /> : null}
        </div>
      </Section>
      {!done ? (
        <>
          <Section title="Ghi nhận">
            <Field label="Ghi chú sau khi làm (không bắt buộc)"><Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: đã tiêm bắp mông phải, bệnh nhân ổn" /></Field>
          </Section>
          <Section><Item icon="heart" title="Đo sinh hiệu" href={`#dd_vitals?visit=${d.visit_id}`} /></Section>
          <div className="pa-sticky-foot"><Btn busy={busy} icon="check" onClick={finish}>Làm xong</Btn></div>
        </>
      ) : <Btn kind="secondary" block onClick={reload}>Tải lại</Btn>}
    </>
  );
}
