// Chi tiết một đơn thuốc của phòng khám: #med_rx?clinic=MÃ&id=SỐ. Mỗi thuốc có nút đặt/sửa nhắc uống.
import { useState } from 'react';
import { usePapi, dmy, today } from '../lib.js';
import { Screen, Section, Load, Btn, Badge } from '../ui.jsx';
import { SafetyNote, ReminderSheet, suggestTimes, drugName } from '../th/parts.jsx';

export const tab = 'meds';
const dispense = { none: ['Chưa nhận thuốc', 'muted'], partial: ['Nhận một phần', 'warn'], full: ['Đã nhận thuốc', 'ok'] };

export default function MedRx({ params, profile }) {
  const st = usePapi(profile && params.clinic && params.id ? `/meds/rx/${encodeURIComponent(params.clinic || '')}/${encodeURIComponent(params.id || '')}?profile_id=${profile.id}` : null);
  const reminders = usePapi(profile ? `/meds?profile_id=${profile.id}` : null);
  const [sheet, setSheet] = useState(null);
  const reload = async () => { st.reload(); reminders.reload(); };
  const remOf = (id) => reminders.data?.reminders.find((r) => r.id === id);
  const open = (rx, i) => {
    const r = i.reminder_id ? remOf(i.reminder_id) : null;
    const from = i.start_date > today() ? i.start_date : today();
    setSheet(r ? { id: r.id, name: i.name, times: r.times, start_date: r.start_date, end_date: r.end_date, minStart: i.start_date, maxEnd: i.end_date }
      : { source: 'rx', ref: i.ref, name: drugName(i), times: i.suggested_times || suggestTimes(i.times_per_day || 1), start_date: from, end_date: i.end_date, minStart: i.start_date, maxEnd: i.end_date });
  };
  return (
    <Screen title="Đơn thuốc" back="meds">
      <Load s={st}>{(rx) => (
        <>
          <SafetyNote />
          <div className="th-card pa-stack">
            <div className="pa-row-between"><b>Đơn {rx.code}</b>{rx.active ? <Badge tone="ok">Còn hạn</Badge> : <Badge>Hết hạn</Badge>}</div>
            <dl className="pa-kv">
              <dt>Phòng khám</dt><dd>{rx.tenant_name}</dd>
              <dt>Ngày kê</dt><dd>{dmy(rx.issued_at)}</dd>
              {rx.doctor_name ? <><dt>Bác sĩ</dt><dd>{rx.doctor_name}</dd></> : null}
              {rx.national_rx_code ? <><dt>Mã đơn quốc gia</dt><dd>{rx.national_rx_code}</dd></> : null}
              {rx.advice ? <><dt>Dặn dò</dt><dd>{rx.advice}</dd></> : null}
              {rx.followup_date ? <><dt>Tái khám</dt><dd>{dmy(rx.followup_date)}</dd></> : null}
            </dl>
          </div>
          <Section title="Thuốc trong đơn">
            {rx.items.map((i) => (
              <div className="th-card th-med" key={i.id}>
                <div className="pa-row-between"><h3>{drugName(i)}</h3>{i.active ? <Badge tone="ok">Còn {i.days_left} ngày</Badge> : <Badge>Hết hạn</Badge>}</div>
                <p className="th-sub">{i.active_ingredient}{i.dosage_form ? ` · ${i.dosage_form}` : ''}</p>
                <dl className="pa-kv">
                  <dt>Liều</dt><dd>{i.dose || '—'}</dd>
                  <dt>Số lần</dt><dd>{i.frequency || '—'}</dd>
                  <dt>Đường dùng</dt><dd>{i.route || '—'}</dd>
                  <dt>Thời gian</dt><dd>{i.days} ngày ({dmy(i.start_date)} đến {dmy(i.end_date)})</dd>
                  <dt>Số lượng</dt><dd>{i.quantity} {i.unit || ''}</dd>
                  {i.instructions ? <><dt>Cách dùng</dt><dd>{i.instructions}</dd></> : null}
                  <dt>Nhận thuốc</dt><dd><Badge tone={dispense[i.dispense_status][1]}>{dispense[i.dispense_status][0]}</Badge></dd>
                </dl>
                {i.active ? <Btn kind={i.reminder_id ? 'secondary' : 'primary'} icon="bell" block onClick={() => open(rx, i)}>{i.reminder_id ? 'Sửa giờ nhắc' : 'Đặt nhắc uống thuốc'}</Btn> : null}
              </div>
            ))}
          </Section>
          <a className="pa-btn k-secondary block" href="#med_reminders">Xem tất cả lời nhắc</a>
        </>
      )}</Load>
      {sheet ? <ReminderSheet init={sheet} profileId={profile?.id} onClose={() => setSheet(null)} onSaved={reload} /> : null}
    </Screen>
  );
}
