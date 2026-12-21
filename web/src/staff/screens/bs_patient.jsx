// Bác sĩ: tóm tắt hồ sơ bệnh nhân, CHỈ ĐỌC (lượt khám gần đây, bệnh mạn tính, thuốc đang dùng).
// Hồ sơ ngoài phạm vi của bác sĩ: không có "phá kính" trên điện thoại, chỉ có nút mở bản đầy đủ.
import { useApi, dmy } from '../lib.js';
import { Screen, Section, Load, Item, Badge, Empty } from '../ui.js';
import { PatientHead, AllergyBanner, FullLink } from '../bs/common.jsx';

export const roles = ['doctor'];
export const tab = 'bs_queue';

export default function BsPatient({ params }) {
  const id = Number(params.id);
  const rec = useApi(id ? `/api/clinical/records/${id}` : null);
  const chronic = useApi(id ? `/api/clinical/patients/${id}/chronic` : null);
  const latest = (rec.data?.encounters || []).find((x) => x.prescriptions?.length);
  const meds = useApi(latest ? `/api/clinical/encounters/${latest.id}` : null);

  if (rec.error && rec.error.status === 403) {
    return (
      <Screen title="Hồ sơ" back="bs_queue">
        <Empty icon="lock" title="Ngoài phạm vi của bạn" text="Bạn chưa có quyền xem hồ sơ này. Truy cập khẩn cấp chỉ làm được trên bản đầy đủ (máy tính)." action={<FullLink page="clin_records">Mở bản đầy đủ</FullLink>} />
      </Screen>
    );
  }
  return (
    <Screen title="Hồ sơ bệnh nhân" back="bs_queue">
      <Load s={rec}>
        {({ patient: p, encounters }) => {
          const act = (chronic.data || []).filter((c) => c.status === 'active');
          const items = (meds.data?.prescriptions || []).flatMap((r) => r.items || []);
          return (
            <div className="pa-stack" data-role="bs-patient-record">
              <PatientHead name={p.full_name} dob={p.dob} gender={p.gender} code={p.code} />
              <AllergyBanner text={p.allergy} />
              <Section title="Bệnh mạn tính">
                {act.length ? <div className="pa-list">{act.map((c) => <Item key={c.id} title={c.name || c.icd} sub={`ICD-10 ${c.icd}${c.started_at ? ' · từ ' + dmy(c.started_at) : ''}`} />)}</div>
                  : p.medical_history ? <p className="bs-text">{p.medical_history}</p> : <p className="pa-muted">Chưa ghi nhận.</p>}
                {act.length && p.medical_history ? <p className="bs-text pa-muted">{p.medical_history}</p> : null}
              </Section>
              <Section title={`Thuốc đang dùng${latest ? ` (đơn ${dmy(latest.registered_at)})` : ''}`}>
                {items.length ? <div className="pa-list">{items.map((i) => (
                  <Item key={i.id} title={`${i.drug_name}${i.strength ? ' ' + i.strength : ''}`} sub={[i.dose, i.frequency, i.days ? `${i.days} ngày` : ''].filter(Boolean).join(' · ')} />
                ))}</div> : <p className="pa-muted">Chưa có đơn thuốc gần đây.</p>}
              </Section>
              <Section title="Lượt khám gần đây">
                {encounters.length ? (
                  <div className="pa-list">
                    {encounters.slice(0, 8).map((e) => (
                      <Item key={e.id} title={e.dx_primary_text || e.reason || 'Lượt khám'} sub={`${dmy(e.registered_at)} · ${e.doctor_name || ''}${e.conclusion ? ' · ' + e.conclusion : ''}`}
                        right={e.orders?.length ? <Badge tone="info">{e.orders.length} CLS</Badge> : null} />
                    ))}
                  </div>
                ) : <p className="pa-muted">Chưa có lượt khám.</p>}
              </Section>
              <p className="bs-foot-note">Chỉ xem. Sửa hồ sơ làm trên bản đầy đủ.</p>
              <FullLink page="clin_records">Mở hồ sơ trên máy tính</FullLink>
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}
