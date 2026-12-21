// Tiếp tân: lịch hẹn hôm nay / ngày mai; lọc "chờ xác nhận" (lịch tự đặt: online, app, Zalo). Tự làm mới 25 giây.
// API: GET /api/reception/appointments?date=
import { useMemo, useState } from 'react';
import { addDays, go, qs, today, useApi, useInterval } from '../lib.js';
import { Badge, Card, Chips, Empty, Item, Load, Screen } from '../ui.js';
import { APPT_ST, SELF_SOURCES, SRC, hhmm } from '../tt/util.js';
import '../tt/tt.css';

export const roles = ['receptionist'];

const FILTERS = [['all', 'Tất cả'], ['wait', 'Chờ xác nhận'], ['todo', 'Chưa đến'], ['in', 'Đã đến']];
const match = { all: () => true, wait: (a) => a.status === 'pending', todo: (a) => ['pending', 'confirmed'].includes(a.status), in: (a) => ['arrived', 'in_progress', 'done'].includes(a.status) };

export default function TtAppts() {
  const [day, setDay] = useState(today());
  const [flt, setFlt] = useState('all');
  const st = useApi('/api/reception/appointments' + qs({ date: day }));
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 25000);
  const rows = st.data;
  const counts = useMemo(() => Object.fromEntries(Object.keys(match).map((k) => [k, (rows || []).filter(match[k]).length])), [rows]);
  const waitSelf = (rows || []).filter((a) => a.status === 'pending' && SELF_SOURCES.includes(a.source)).length;

  return (
    <Screen title="Lịch hẹn">
      <Chips label="Ngày" value={day} onChange={setDay} options={[{ value: today(), label: 'Hôm nay' }, { value: addDays(today(), 1), label: 'Ngày mai' }]} />
      <Chips label="Lọc" value={flt} onChange={setFlt} options={FILTERS.map(([value, label]) => ({ value, label, sub: rows ? String(counts[value]) : undefined }))} />
      {waitSelf ? <Card tone="warn" onClick={() => setFlt('wait')}><span data-wait-self={waitSelf}><b>{waitSelf}</b> lịch tự đặt (online/app/Zalo) đang chờ xác nhận</span></Card> : null}
      <Load s={st}>{(all) => {
        const list = all.filter(match[flt]);
        if (!list.length) return <Empty icon="calendar" title="Không có lịch hẹn" text={flt === 'all' ? 'Chưa có lịch hẹn nào trong ngày này.' : 'Không có lịch hẹn nào khớp bộ lọc.'} />;
        return (
          <div className="pa-list" data-appts={list.length}>
            {list.map((a) => {
              const [tone, label] = APPT_ST[a.status] || ['muted', a.status];
              return (
                <Item key={a.id} icon="calendar-clock" className="tt-qrow" title={`${hhmm(a.start_at)} · ${a.patient_name || a.guest_name || 'Khách đặt lịch'}`}
                  sub={`${a.doctor_name || '—'} · ${a.code}${SRC[a.source] ? ' · ' + SRC[a.source] : ''}`} right={<Badge tone={tone}>{label}</Badge>} onClick={() => go('tt_appt', { id: a.id })} />
              );
            })}
          </div>
        );
      }}</Load>
    </Screen>
  );
}
