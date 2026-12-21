// Lịch hẹn của hồ sơ đang chọn: sắp tới và đã qua (từ mọi phòng khám đã liên kết hoặc đã đặt qua app).
import { usePapi, useProfile, go } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Empty, Icon } from '../ui.jsx';
import { StatusBadge, dayTime } from '../dk/common.jsx';

export const tab = 'book';

export default function Appointments() {
  const profile = useProfile();
  const st = usePapi(profile ? `/appointments?profile_id=${profile.id}` : null);
  const row = (a) => (
    <Item key={a.tenant_code + a.code} icon="calendar" title={`${dayTime(a.start_at)} · ${a.doctor_name || 'Bác sĩ'}`} sub={`${a.tenant_name}${a.branch_name ? ' · ' + a.branch_name : ''}`}
      right={<StatusBadge status={a.status} />} href={`#appointment?tenant=${encodeURIComponent(a.tenant_code)}&code=${encodeURIComponent(a.code)}`} />
  );
  return (
    <Screen title="Lịch hẹn của tôi" back="book" actions={<a className="pa-btn k-ghost" href="#book" aria-label="Đặt lịch mới"><Icon name="plus" size={20} /></a>}>
      <Load s={st}>
        {(d) => {
          const up = d.items.filter((a) => a.upcoming), past = d.items.filter((a) => !a.upcoming).reverse();
          return (
            <>
              {d.errors?.length ? <p className="pa-muted" role="status">Chưa lấy được lịch từ: {d.errors.map((e) => e.tenant_name).join(', ')}.</p> : null}
              <Section title="Sắp tới">
                {up.length ? <div className="pa-list">{up.map(row)}</div>
                  : <Empty icon="calendar" title="Chưa có lịch hẹn sắp tới" action={<Btn onClick={() => go('book')}>Đặt khám ngay</Btn>} />}
              </Section>
              {past.length ? <Section title="Đã qua và đã hủy"><div className="pa-list">{past.map(row)}</div></Section> : null}
            </>
          );
        }}
      </Load>
    </Screen>
  );
}
