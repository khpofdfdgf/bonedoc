// Chi tiết một kết quả: bảng chỉ số có cờ cao/thấp, báo cáo chẩn đoán hình ảnh, ảnh (DICOM, JPG/PNG), tệp PDF.
import { usePapi, qs } from '../lib.js';
import { Badge, Card, Load, Screen, Section } from '../ui.jsx';
import { Docs, FINE, Imagery, Values, dateOf } from '../hs/parts.jsx';

export const tab = 'records';

export default function Result({ params, profile }) {
  const { clinic, kind, id } = params;
  const st = usePapi(profile && clinic && kind && id ? `/results/${encodeURIComponent(clinic)}/${encodeURIComponent(kind)}/${encodeURIComponent(id)}` + qs({ profile_id: profile.id }) : null);
  return (
    <Screen title="Kết quả" back="results">
      <Load s={st}>
        {(r) => {
          const abnormal = r.values?.some((v) => v.flag && v.flag !== 'N');
          return (
            <>
              <Card>
                <div className="hs-hero">
                  <span className="hs-sub">{r.tenant_name || r.tenant_code} · {dateOf(r.approved_at)}</span>
                  <h2>{r.title}</h2>
                  <div className="hs-tags">
                    {r.visit_code ? <Badge tone="muted">Lượt khám {r.visit_code}</Badge> : null}
                    {r.external ? <Badge tone="info">Đơn vị phối hợp</Badge> : null}
                    {abnormal ? <Badge tone="warn">Có chỉ số bất thường</Badge> : null}
                  </div>
                </div>
              </Card>
              {r.values?.length ? <Section title="Chỉ số"><Values values={r.values} /></Section> : null}
              {r.result_text ? <Section title="Kết quả"><Card><p className="hs-note">{r.result_text}</p></Card></Section> : null}
              {r.description ? <Section title="Mô tả"><Card><p className="hs-note">{r.description}</p></Card></Section> : null}
              {r.conclusion ? <Section title="Kết luận"><Card><p className="hs-note"><b>{r.conclusion}</b></p></Card></Section> : null}
              {r.report ? (
                <Section title="Báo cáo chẩn đoán hình ảnh">
                  <Card>
                    {r.report.description ? <p className="hs-note">{r.report.description}</p> : null}
                    {r.report.conclusion ? <p className="hs-note"><b>Kết luận: {r.report.conclusion}</b></p> : null}
                    <p className="hs-sub">{[r.report.doctor_name && `Bác sĩ: ${r.report.doctor_name}`, r.report.partner_name].filter(Boolean).join(' · ')}</p>
                  </Card>
                </Section>
              ) : null}
              <Imagery series={r.series} />
              <Docs documents={r.documents} />
              <p className="hs-fine">{FINE}</p>
            </>
          );
        }}
      </Load>
    </Screen>
  );
}
