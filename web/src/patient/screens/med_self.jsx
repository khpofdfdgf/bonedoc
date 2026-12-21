// Thuốc tự khai: #med_self (thêm mới) hoặc #med_self?id=SỐ (xem, sửa, xóa, đặt nhắc). Chỉ mình người dùng thấy, phòng khám không thấy.
import { useEffect, useState } from 'react';
import { papi, usePapi, useAct, go, today, addDays } from '../lib.js';
import { Screen, Load, Field, Input, Textarea, Btn, Toggle, ask } from '../ui.jsx';
import { ReminderSheet, SAFETY, suggestTimes } from '../th/parts.jsx';

export const tab = 'meds';

function Form({ profile, med, reminder, reload }) {
  const [f, setF] = useState({ name: med?.name || '', dose: med?.dose || '', note: med?.note || '' });
  const [err, setErr] = useState({});
  const [sheet, setSheet] = useState(null);
  useEffect(() => { setF({ name: med?.name || '', dose: med?.dose || '', note: med?.note || '' }); }, [med?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [save, saving] = useAct(async () => {
    setErr({});
    try {
      if (med) await papi(`/meds/self/${med.id}`, 'PUT', f); else await papi('/meds/self', 'POST', { ...f, profile_id: profile.id });
    } catch (e) { setErr({ [e.data?.field || 'name']: e.message }); throw e; }
  }, { ok: 'Đã lưu thuốc', after: () => go('meds') });
  const [stop] = useAct((active) => papi(`/meds/self/${med.id}`, 'PUT', { active }), { ok: (r) => (r.active ? 'Đã bật lại thuốc' : 'Đã đánh dấu ngừng thuốc'), after: reload });
  const [del, deleting] = useAct(() => papi(`/meds/self/${med.id}/delete`, 'POST', {}), { ok: 'Đã xóa thuốc', after: () => go('meds') });
  const remove = async () => { if (await ask('Xóa thuốc này và lời nhắc của nó?', { ok: 'Xóa', danger: true })) del(); };
  const remind = () => setSheet(reminder
    ? { id: reminder.id, name: med.name, times: reminder.times, start_date: reminder.start_date, end_date: reminder.end_date }
    : { source: 'self', ref: String(med.id), name: med.name, times: suggestTimes(1), start_date: today(), end_date: addDays(today(), 29) });
  return (
    <form className="pa-stack pa-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <p className="pa-muted">Ghi lại thuốc hoặc thực phẩm chức năng bạn tự dùng. Thông tin được mã hóa và chỉ mình bạn thấy; phòng khám không thấy mục này.</p>
      <Field label="Tên thuốc" error={err.name}><Input value={f.name} onChange={set('name')} maxLength={120} required placeholder="Ví dụ: Vitamin D3" autoComplete="off" /></Field>
      <Field label="Liều dùng (không bắt buộc)" error={err.dose}><Input value={f.dose} onChange={set('dose')} maxLength={80} placeholder="Ví dụ: 1 viên mỗi sáng" autoComplete="off" /></Field>
      <Field label="Ghi chú (không bắt buộc)" error={err.note}><Textarea value={f.note} onChange={set('note')} maxLength={500} /></Field>
      <p className="th-sub">{SAFETY}</p>
      <Btn type="submit" busy={saving} block>{med ? 'Lưu thay đổi' : 'Thêm thuốc'}</Btn>
      {med ? (
        <>
          <Btn kind="secondary" icon="bell" block onClick={remind}>{reminder ? 'Sửa giờ nhắc' : 'Đặt nhắc uống thuốc'}</Btn>
          <Toggle label="Đang dùng" sub="Tắt khi đã ngừng thuốc (lời nhắc cũng tắt)" checked={med.active} onChange={(v) => stop(v)} />
          <Btn kind="danger" icon="trash" block busy={deleting} onClick={remove}>Xóa thuốc</Btn>
        </>
      ) : null}
      {sheet ? <ReminderSheet init={sheet} profileId={profile.id} onClose={() => setSheet(null)} onSaved={reload} /> : null}
    </form>
  );
}

export default function MedSelf({ params, profile }) {
  const st = usePapi(params.id && profile ? `/meds?profile_id=${profile.id}` : null);
  if (!params.id) return <Screen title="Thêm thuốc tự khai" back="meds"><Form profile={profile} /></Screen>;
  return (
    <Screen title="Thuốc tự khai" back="meds">
      <Load s={st}>{(d) => {
        const med = d.self.find((m) => String(m.id) === String(params.id));
        if (!med) return <p className="pa-muted">Không thấy thuốc này.</p>;
        return <Form profile={profile} med={med} reminder={d.reminders.find((r) => r.id === med.reminder_id)} reload={st.reload} />;
      }}</Load>
    </Screen>
  );
}
