// Bác sĩ: tái khám của tôi (quá hạn, sắp tới). Gọi điện (tel:), mở hồ sơ; đặt lịch chỉ khi vai trò được phép (máy chủ kiểm tra).
import { useState } from 'react';
import { api, useApi, href, dmy, today, addDays, daysUntil, ApiError, toast } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Card, Empty, Chips, ask } from '../ui.js';
import { useLive } from '../bs/common.jsx';

export const roles = ['doctor'];

const BOOK_ROLES = ['receptionist', 'nurse', 'manager'];   // như POST /api/reception/followups/:id/book

function Row({ f, canBook, onBooked }) {
  const [busy, setBusy] = useState(false);
  const d = daysUntil(f.due_date);
  const when = d < 0 ? `quá hạn ${-d} ngày` : d === 0 ? 'hôm nay' : `còn ${d} ngày`;
  const tel = String(f.phone || '').replace(/[^\d+]/g, '');
  const book = async () => {
    if (!(await ask(`Đặt lịch tái khám cho ${f.full_name} vào giờ trống gần ngày hẹn nhất?`, { title: 'Đặt lịch tái khám', ok: 'Đặt lịch', cancel: 'Chưa' }))) return;
    setBusy(true);
    try { await api(`/api/reception/followups/${f.id}/book`, 'POST', {}); toast('Đã đặt lịch tái khám'); onBooked(); }
    catch (e) { if (!(e instanceof ApiError)) toast('Cần có mạng: ' + (e?.message || ''), true); } finally { setBusy(false); }
  };
  return (
    <Card data-role="bs-followup">
      <div className="pa-row-between">
        <b>{f.full_name}</b>
        <Badge tone={f.overdue ? 'bad' : d <= 3 ? 'warn' : 'muted'}>{dmy(f.due_date)}</Badge>
      </div>
      <p className="pa-muted">Mã {f.patient_code} · {when}{f.severe ? ' · cần theo dõi sát' : ''}</p>
      {f.note ? <p className="bs-text">{f.note}</p> : null}
      <div className="bs-acts">
        {tel ? <a className="pa-btn k-primary" href={`tel:${tel}`}>Gọi {f.phone}</a> : <Badge tone="muted">Chưa có SĐT</Badge>}
        <a className="pa-btn k-secondary" href={href('bs_patient', { id: f.patient_id })}>Hồ sơ</a>
        {canBook ? <Btn kind="secondary" busy={busy} icon="calendar-check" onClick={book}>Đặt lịch</Btn> : null}
      </div>
    </Card>
  );
}

export default function BsFollowups({ me }) {
  const [mine, setMine] = useState(true);
  const t = today();
  const st = useApi(`/api/reception/followups?status=pending&from=${addDays(t, -180)}&to=${addDays(t, 45)}`);
  useLive(st.reload, 30000);
  const canBook = (me.user.roles || []).some((r) => BOOK_ROLES.includes(r));
  return (
    <Screen title="Tái khám">
      <div className="pa-stack">
        <Chips label="Phạm vi" value={mine} onChange={setMine} options={[{ value: true, label: 'Của tôi' }, { value: false, label: 'Tất cả bác sĩ' }]} />
        <Load s={st}>
          {(rows) => {
            const list = rows.filter((f) => !mine || f.doctor_id === me.user.id);
            if (!list.length) return <Empty icon="calendar-clock" title="Không có tái khám sắp tới" text={mine ? 'Chọn "Tất cả bác sĩ" để xem cả phòng khám.' : 'Chưa có lịch tái khám đang chờ.'} />;
            const late = list.filter((f) => f.overdue), soon = list.filter((f) => !f.overdue);
            return (
              <div className="pa-stack" data-role="bs-followups">
                {late.length ? <Section title={`Quá hạn (${late.length})`}><div className="pa-stack">{late.map((f) => <Row key={f.id} f={f} canBook={canBook} onBooked={st.reload} />)}</div></Section> : null}
                {soon.length ? <Section title={`Sắp tới (${soon.length})`}><div className="pa-stack">{soon.map((f) => <Row key={f.id} f={f} canBook={canBook} onBooked={st.reload} />)}</div></Section> : null}
              </div>
            );
          }}
        </Load>
      </div>
    </Screen>
  );
}
