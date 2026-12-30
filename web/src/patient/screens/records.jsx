// Tab Hồ sơ: các lượt khám ở mọi phòng khám đã liên kết (mới nhất trước), lọc theo phòng khám.
import { useState } from 'react';
import { usePapi, qs } from '../lib.js';
import { Badge, Card, Chips, Empty, Item, Load, Screen, Section } from '../ui.jsx';
import { ErrorsNote, NoProfile, STATUS_VI, dateOf } from '../hs/parts.jsx';

export const tab = 'records';

export default function Records({ profile }) {
  const st = usePapi(profile ? '/records' + qs({ profile_id: profile.id }) : null);
  const [clinic, setClinic] = useState('');
  if (!profile) return <Screen title="Hồ sơ khám"><NoProfile /></Screen>;
  return (
    <Screen title="Hồ sơ khám">
      <Item icon="flask" title="Kết quả xét nghiệm, chẩn đoán hình ảnh" sub="Xem kết quả đã có" href="#results" className="hs-results-link" />
      <div className="pa-list">
        <Item icon="route" title="Lộ trình bệnh nhân" sub="Các mốc khám, xét nghiệm, đơn thuốc và lịch hẹn" href="#journey" />
      </div>
      <Load s={st}>
        {({ items, errors }) => {
          const clinics = [...new Map(items.map((v) => [v.tenant_code, v.tenant_name])).entries()];
          const shown = items.filter((v) => !clinic || v.tenant_code === clinic);
          return (
            <>
              <ErrorsNote errors={errors} />
              {clinics.length > 1 ? (
                <div className="hs-chips">
                  <Chips wrap={false} label="Lọc theo phòng khám" value={clinic} onChange={setClinic}
                    options={[{ value: '', label: 'Tất cả' }, ...clinics.map(([c, n]) => ({ value: c, label: n || c }))]} />
                </div>
              ) : null}
              {!items.length ? (
                <Empty icon="file-medical" title="Chưa có lượt khám" text={errors?.length ? 'Chưa lấy được dữ liệu từ phòng khám.' : 'Các lượt khám tại phòng khám đã liên kết sẽ hiện ở đây. Nếu bạn vừa khám xong, hãy liên kết hồ sơ ở mục Tài khoản.'} />
              ) : (
                <Section title="Lượt khám">
                  <div className="pa-list">
                    {shown.map((v) => (
                      <Item key={v.tenant_code + ':' + v.id} icon="stethoscope" href={`#visit?clinic=${v.tenant_code}&id=${v.id}`}
                        title={v.diagnosis || v.reason || 'Khám bệnh'}
                        sub={`${dateOf(v.date)} · ${v.tenant_name || v.tenant_code}${v.doctor_name ? ' · ' + v.doctor_name : ''}`}
                        right={v.results_count ? <Badge tone="info">{v.results_count} kết quả</Badge> : v.status !== 'done' ? <Badge tone="muted">{STATUS_VI[v.status] || v.status}</Badge> : null} />
                    ))}
                  </div>
                </Section>
              )}
            </>
          );
        }}
      </Load>
      <Card><span className="pa-muted">Chỉ hiển thị những gì phòng khám cho phép xem trên app.</span></Card>
    </Screen>
  );
}
