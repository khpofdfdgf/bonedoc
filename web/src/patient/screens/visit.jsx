// Chi tiết một lượt khám: chẩn đoán, lời dặn, đơn thuốc, dịch vụ và kết quả, giấy tờ, phiếu thu, ngày tái khám.
import { money, usePapi, qs } from '../lib.js';
import { Badge, Card, Empty, Item, Load, Screen, Section } from '../ui.jsx';
import { KIND_ICON, STATUS_VI, dateOf } from '../hs/parts.jsx';

export const tab = 'records';

const SVC = { ready: ['ok', 'Đã có kết quả'], processing: ['warn', 'Đang xử lý'], waiting: ['muted', 'Chưa thực hiện'] };

export default function Visit({ params, profile }) {
  const st = usePapi(profile && params.clinic && params.id ? `/records/${encodeURIComponent(params.clinic)}/visits/${encodeURIComponent(params.id)}` + qs({ profile_id: profile.id }) : null);
  return (
    <Screen title="Chi tiết lượt khám" back="records">
      <Load s={st}>
        {(v) => (
          <>
            <Card>
              <div className="hs-hero">
                <span className="hs-sub">{v.tenant_name || v.tenant_code} · {dateOf(v.date)}</span>
                <h2>{v.diagnosis?.primary_text || v.reason || 'Khám bệnh'}</h2>
                <span className="hs-sub">Mã lượt khám {v.code}{v.doctor_name ? ' · ' + v.doctor_name : ''}</span>
                <div className="hs-tags"><Badge tone={v.status === 'done' ? 'ok' : 'muted'}>{STATUS_VI[v.status] || v.status}</Badge>
                  {v.followup_date ? <Badge tone="info">Tái khám: {dateOf(v.followup_date)}</Badge> : null}</div>
              </div>
            </Card>

            {v.diagnosis ? (
              <Section title="Chẩn đoán">
                <Card>
                  <p className="hs-dx">{v.diagnosis.primary_text || 'Chưa ghi chẩn đoán'}{v.diagnosis.primary_icd ? ` (${v.diagnosis.primary_icd})` : ''}</p>
                  {v.diagnosis.secondary?.length ? <p className="hs-note">Kèm theo: {v.diagnosis.secondary.map((d) => d.text).filter(Boolean).join('; ')}</p> : null}
                  {v.diagnosis.conclusion ? <p className="hs-note">{v.diagnosis.conclusion}</p> : null}
                </Card>
              </Section>
            ) : null}

            {v.advice?.length ? <Section title="Lời dặn của bác sĩ"><Card>{v.advice.map((a, i) => <p key={i} className="hs-note">{a}</p>)}</Card></Section> : null}

            {v.prescriptions?.length ? (
              <Section title="Đơn thuốc">
                {v.prescriptions.map((rx) => (
                  <Card key={rx.id}>
                    <div className="pa-row-between"><b>Đơn {rx.code}</b><span className="hs-sub">{dateOf(rx.issued_at)}</span></div>
                    {rx.items.map((it, i) => (
                      <div key={i} className="hs-rx">
                        <b>{it.drug_name}{it.strength ? ' ' + it.strength : ''}</b>
                        <span>{[it.dose, it.frequency, it.days ? `${it.days} ngày` : null, it.quantity ? `SL ${it.quantity} ${it.unit || ''}`.trim() : null].filter(Boolean).join(' · ')}</span>
                        {it.instructions ? <span>{it.instructions}</span> : null}
                      </div>
                    ))}
                  </Card>
                ))}
                <a className="pa-muted" href="#meds">Xem thuốc đang dùng</a>
              </Section>
            ) : null}

            {v.services?.length ? (
              <Section title="Dịch vụ đã chỉ định">
                <div className="pa-list">
                  {v.services.map((s) => {
                    const [tone, text] = s.result_status ? SVC[s.result_status] : (s.status === 'done' ? ['ok', 'Đã thực hiện'] : ['muted', 'Chưa thực hiện']);
                    return <Item key={s.id} icon={KIND_ICON[s.result?.kind] || (s.category === 'imaging' ? 'scan' : s.category === 'lab' ? 'flask' : 'stethoscope')}
                      title={s.name} right={<Badge tone={tone}>{text}</Badge>}
                      href={s.result ? `#result?clinic=${v.tenant_code}&kind=${s.result.kind}&id=${s.result.id}` : undefined} />;
                  })}
                </div>
              </Section>
            ) : null}

            {v.results?.some((r) => r.kind.startsWith('ext_')) ? (
              <Section title="Kết quả từ đơn vị phối hợp">
                <div className="pa-list">
                  {v.results.filter((r) => r.kind.startsWith('ext_')).map((r) => <Item key={r.kind + r.id} icon={KIND_ICON[r.kind]} title={r.title} sub={dateOf(r.approved_at)}
                    href={`#result?clinic=${v.tenant_code}&kind=${r.kind}&id=${r.id}`} />)}
                </div>
              </Section>
            ) : null}

            {v.documents?.length ? (
              <Section title="Giấy tờ đã cấp">
                <div className="pa-list">{v.documents.map((d) => <Item key={d.code} icon="file-medical" title={d.label} sub={`${d.code} · ${dateOf(d.issued_at)}`} />)}</div>
                <p className="hs-fine">Để nhận bản chính của giấy tờ, vui lòng liên hệ phòng khám.</p>
              </Section>
            ) : null}

            {v.receipts?.length ? (
              <Section title="Phiếu thu">
                {v.receipts.map((r) => (
                  <Card key={r.code}>
                    <div className="pa-row-between"><b>{r.code}</b><Badge tone={r.state === 'paid' ? 'ok' : 'warn'}>{r.state === 'paid' ? 'Đã thanh toán' : r.state === 'partial' ? 'Thanh toán một phần' : r.state === 'refunded' ? 'Đã hoàn' : 'Chưa thanh toán'}</Badge></div>
                    {r.items.map((it, i) => <div key={i} className="hs-rec"><span>{it.name}{it.qty > 1 ? ` × ${it.qty}` : ''}</span><span>{money(it.amount)}</span></div>)}
                    {r.discount ? <div className="hs-rec"><span>Giảm giá</span><span>-{money(r.discount)}</span></div> : null}
                    <div className="hs-rec"><b>Bệnh nhân trả</b><b>{money(r.patient_due)}</b></div>
                  </Card>
                ))}
              </Section>
            ) : null}
            {!v.diagnosis && !v.prescriptions?.length && !v.services?.length && !v.receipts?.length ? <Empty icon="file-medical" title="Chưa có thông tin" text="Thông tin sẽ hiện khi lượt khám hoàn tất." /> : null}
          </>
        )}
      </Load>
    </Screen>
  );
}
