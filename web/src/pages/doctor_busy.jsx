// Bảng lịch bác sĩ: tuần (7 ngày) x bác sĩ. Ô: ca làm việc, nghỉ, giờ bận (bác sĩ tự xếp, xóa được), số lịch hẹn.
// Bác sĩ thêm giờ bận của mình; quản lý thêm giúp bác sĩ trong phạm vi; lễ tân, điều dưỡng chỉ xem.
// Giờ bận không nhận lịch hẹn (nhân viên đặt, app, web, Zalo). Lịch hẹn đã có trong giờ bận không tự hủy: báo để dời.
// API: GET /api/reception/busy?from=&days=7, POST /api/reception/busy, DELETE /api/reception/busy/:id
import { useState } from 'react';
import { api } from '../lib/api.js';
import { addDays, dmy, qs, today } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Muted, Select, Table, Tag, Toolbar, confirmBox, toast } from '../ui/index.js';

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const mondayOf = (d) => addDays(d, -((new Date(d + 'T00:00:00').getDay() + 6) % 7));
const hm = (s) => s.slice(11, 16);
// Phần giờ bận nằm trong một ngày (giờ bận kéo qua nhiều ngày)
const spanIn = (b, day) => {
  const s = b.start_at.slice(0, 10) < day ? '00:00' : hm(b.start_at), e = b.end_at.slice(0, 10) > day ? '24:00' : hm(b.end_at);
  return s === '00:00' && e === '24:00' ? 'cả ngày' : `${s}–${e}`;
};

function AddBusy({ board, onDone }) {
  const editable = board.doctors.filter((d) => d.can_edit);
  const self = board.doctors.find((d) => d.id === board.me && d.can_edit);
  const [f, setF] = useState({ doctor_id: self ? String(self.id) : '', date: today(), from: '08:00', to: '09:00', allDay: false, note: '' });
  const [err, setErr] = useState({});
  const set = (k, v) => { setF((o) => ({ ...o, [k]: v })); setErr({}); };
  const [save, busy] = useAction(async () => {
    const body = { doctor_id: Number(f.doctor_id) || undefined, start_at: `${f.date}T${f.allDay ? '00:00' : f.from}`,
      end_at: f.allDay ? `${addDays(f.date, 1)}T00:00` : `${f.date}T${f.to}`, note: f.note.trim() };
    try { return await api('/api/reception/busy', 'POST', body); } catch (x) { setErr({ [x.field || 'end_at']: x.message }); throw x; }
  }, {
    ok: (r) => (r.affected_appointments?.length ? `Đã thêm giờ bận. Có ${r.affected_appointments.length} lịch hẹn trùng giờ này: cần dời lịch hoặc báo bệnh nhân.` : 'Đã thêm giờ bận'),
    after: () => { set('note', ''); onDone(); },
  });
  if (!editable.length) return <Muted>Chỉ bác sĩ (giờ bận của mình) và quản lý xếp được giờ bận.</Muted>;
  return (
    <Card title="Thêm giờ bận" icon="calendar-clock" id="busy-add">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate data-form="busy-add">
        <FormGrid>
          {board.manage_all ? (
            <Field label="Bác sĩ" error={err.doctor_id}>
              <Select name="doctor_id" placeholder="Chọn bác sĩ" value={f.doctor_id} onChange={(e) => set('doctor_id', e.target.value)}
                options={editable.map((d) => [String(d.id), d.full_name + (d.id === board.me ? ' (bạn)' : '')])} />
            </Field>
          ) : <Field label="Bác sĩ"><input value={self?.full_name || ''} readOnly /></Field>}
          <Field label="Ngày" error={err.start_at}><input type="date" name="date" min={today()} value={f.date} onChange={(e) => set('date', e.target.value)} required /></Field>
          <Field label="Từ giờ"><input type="time" name="from" step="300" value={f.from} disabled={f.allDay} onChange={(e) => set('from', e.target.value)} /></Field>
          <Field label="Đến giờ" error={err.end_at}><input type="time" name="to" step="300" value={f.to} disabled={f.allDay} onChange={(e) => set('to', e.target.value)} /></Field>
          <Field label="Ghi chú (không bắt buộc)" hint="Ví dụ: họp chuyên môn, phẫu thuật. Bệnh nhân không thấy ghi chú."><input name="note" maxLength={200} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
        </FormGrid>
        <p><label><input type="checkbox" name="all_day" checked={f.allDay} onChange={(e) => set('allDay', e.target.checked)} /> Bận cả ngày</label></p>
        <Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm giờ bận</Button>
      </form>
    </Card>
  );
}

function Cell({ d, x, onDel }) {
  return (
    <div className="busy-cell" data-doctor={d.id} data-day={x.date} style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start', minWidth: 112 }}>
      {x.leave ? <Tag tone="warn">Nghỉ</Tag>
        : x.shifts.length ? <small className="muted">{x.shifts.map((s) => `${s.s}–${s.e}`).join(', ')}</small>
          : <small className="muted">Không có ca</small>}
      {x.busy.map((b) => (
        <Tag key={b.id} tone="bad" data-busy={b.id} title={b.note || undefined}>
          Bận {spanIn(b, x.date)}{b.note ? ` · ${b.note}` : ''}
          {d.can_edit ? <button type="button" className="link" aria-label={`Xóa giờ bận ${spanIn(b, x.date)}`} onClick={() => onDel(b, x.date)} style={{ marginLeft: 6, border: 0, background: 'none', cursor: 'pointer', padding: 0 }}>×</button> : null}
        </Tag>
      ))}
      {x.appts ? <small>{x.appts} lịch hẹn</small> : null}
    </div>
  );
}

export default function DoctorBusy() {
  const [from, setFrom] = useState(() => mondayOf(today()));
  const st = useApi('/api/reception/busy' + qs({ from, days: 7 }));
  const del = async (b, day) => {
    if (!(await confirmBox(`Xóa giờ bận ${spanIn(b, day)} ngày ${dmy(day)}?`, { danger: true, okText: 'Xóa', title: 'Xóa giờ bận' }))) return;
    try { await api(`/api/reception/busy/${b.id}`, 'DELETE'); toast('Đã xóa giờ bận'); st.reload(); } catch (x) { toast(x.message, true); }
  };
  return (
    <Async state={st}>{(board) => (
      <>
        <AddBusy board={board} onDone={st.reload} />
        <Card title="Bảng lịch tuần" icon="calendar" id="busy-board">
          <Toolbar>
            <Button variant="ghost" icon="arrow-left" id="busy-prev" onClick={() => setFrom(addDays(from, -7))}>Tuần trước</Button>
            <Button variant="ghost" id="busy-now" onClick={() => setFrom(mondayOf(today()))}>Tuần này</Button>
            <Button variant="ghost" icon="chevron-right" id="busy-next" onClick={() => setFrom(addDays(from, 7))}>Tuần sau</Button>
            <span className="muted">{dmy(board.days[0])} – {dmy(board.days[board.days.length - 1])}</span>
          </Toolbar>
          <Table rows={board.doctors} empty="Chưa có bác sĩ trong phạm vi của bạn" columns={[
            { key: 'name', label: 'Bác sĩ', render: (d) => <b style={{ whiteSpace: 'nowrap' }}>{d.full_name}{d.id === board.me ? ' (bạn)' : ''}</b> },
            ...board.days.map((day, i) => ({ key: day, label: `${WD[new Date(day + 'T00:00:00').getDay()]} ${dmy(day).slice(0, 5)}`, render: (d) => <Cell d={d} x={d.days[i]} onDel={del} /> })),
          ]} />
          <Muted>Giờ bận không nhận lịch hẹn mới. Ô trống giờ bận là còn nhận lịch theo ca làm việc.{board.manage_all ? ' Cho bệnh nhân chọn bác sĩ khi đặt lịch: bật ở mục Cài đặt app bệnh nhân (mặc định tắt).' : ''}</Muted>
        </Card>
      </>
    )}</Async>
  );
}
