// Lịch tái khám bác sĩ dặn: đặt lịch tái khám (mở book_clinic cùng bác sĩ) hoặc xem lịch đã đặt.
import { usePapi, useProfile, go, dmy } from '../lib.js';
import { Screen, Load, Card, Btn, Empty } from '../ui.jsx';
import { dueBadge } from '../dk/common.jsx';

export const tab = 'book';

export default function Followups() {
  const profile = useProfile();
  const st = usePapi(profile ? `/followups?profile_id=${profile.id}` : null);
  return (
    <Screen title="Lịch tái khám" back="book">
      <Load s={st} empty={(d) => !d.items.length && !d.errors?.length} emptyView={<Empty icon="repeat" title="Chưa có lịch tái khám" text="Khi bác sĩ dặn tái khám, lịch sẽ hiện ở đây (cần hồ sơ đã liên kết với phòng khám)." />}>
        {(d) => (
          <>
            {d.errors?.length ? <p className="pa-muted" role="status">Chưa lấy được lịch tái khám từ: {d.errors.map((e) => e.tenant_name).join(', ')}.</p> : null}
            {d.items.map((f) => (
              <Card key={f.tenant_code + f.id}>
                <div className="pa-row-between"><b>Tái khám tại {f.tenant_name}</b>{dueBadge(f)}</div>
                <p className="pa-muted" style={{ marginTop: 4 }}>Hạn tái khám: {dmy(f.due_date)}{f.doctor_name ? ` · ${f.doctor_name}` : ''}</p>
                {f.status === 'pending' ? (
                  <Btn block icon="calendar-plus" disabled={!f.can_book} style={{ marginTop: 10 }} onClick={() => go('book_clinic', { code: f.tenant_code, doctor_id: f.doctor_id || undefined, followup: f.id })}>Đặt lịch tái khám</Btn>
                ) : f.appointment ? (
                  <Btn block kind="secondary" style={{ marginTop: 10 }} onClick={() => go('appointment', { tenant: f.tenant_code, code: f.appointment.code })}>Xem lịch hẹn ({String(f.appointment.start_at).slice(11, 16)} {dmy(f.appointment.start_at)})</Btn>
                ) : null}
              </Card>
            ))}
          </>
        )}
      </Load>
    </Screen>
  );
}
