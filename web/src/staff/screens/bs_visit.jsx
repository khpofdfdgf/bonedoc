// Bác sĩ: xem nhanh một lượt khám (nhận diện người bệnh, dị ứng, sinh hiệu, chỉ định, đơn thuốc) và mời vào khám.
// Không kê đơn, không kết thúc khám trên điện thoại: có nút mở bản đầy đủ.
import { useState } from 'react';
import { api, useApi, href, ApiError, toast } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Badge, Empty, ask, ErrorView } from '../ui.js';
import { PatientHead, AllergyBanner, VitalsGrid, FullLink, useLive, hm } from '../bs/common.jsx';

export const roles = ['doctor'];
export const tab = 'bs_queue';

const ORDER_STATE = { ordered: ['Chờ làm', 'muted'], done: ['Đã có kết quả', 'ok'], cancelled: ['Đã hủy', 'muted'] };

export default function BsVisit({ params }) {
  const id = Number(params.id);
  const queue = useApi('/api/clinical/queue?all=1');
  const enc = useApi(id ? `/api/clinical/visits/${id}/encounter` : null);
  const row = (queue.data || []).find((x) => x.id === id) || null;
  // Lượt chờ chưa có bệnh án: lấy mã bệnh nhân + dị ứng từ hồ sơ (chỉ đọc)
  const needRec = enc.error && !enc.data && row;
  const rec = useApi(needRec ? `/api/clinical/records/${row.patient_id}` : null);
  const [busy, setBusy] = useState(false);
  const reloadAll = () => { queue.reload(); enc.reload(); };
  useLive(reloadAll, 20000);

  const e = enc.data;
  const p = e ? e.patient : rec.data ? rec.data.patient : null;
  const status = e ? e.visit?.status : row?.status;
  const head = e || row || rec.data;

  if (!id) return <Screen title="Lượt khám" back="bs_queue"><Empty icon="info" title="Thiếu mã lượt khám" action={<a className="pa-btn k-secondary" href="#bs_queue">Về hàng chờ</a>} /></Screen>;
  if (!head && (queue.loading || enc.loading)) return <Screen title="Lượt khám" back="bs_queue"><Load s={{ data: undefined, error: null }}>{() => null}</Load></Screen>;
  if (!head) {
    return (
      <Screen title="Lượt khám" back="bs_queue">
        {enc.error && enc.error.status !== 404 ? <ErrorView error={enc.error} retry={reloadAll} />
          : <Empty icon="check" title="Lượt khám không còn trong hàng chờ" text="Lượt này đã kết thúc hoặc thuộc bác sĩ khác." action={<a className="pa-btn k-secondary" href="#bs_queue">Về hàng chờ</a>} />}
      </Screen>
    );
  }

  const name = p?.full_name || row?.full_name;
  const dob = p?.dob || row?.dob;
  const start = async () => {
    const ok = await ask(`Mời ${name} (sinh ${String(dob || '').slice(0, 4) || '—'}) vào khám?`, { title: 'Mời vào khám', ok: 'Mời vào khám', cancel: 'Chưa' });
    if (!ok) return;
    setBusy(true);
    try {
      await api(`/api/clinical/visits/${id}/start`, 'POST', {});
      toast('Đã mời vào khám');
      reloadAll();
    } catch (err) { if (!(err instanceof ApiError)) toast('Chưa gửi được: ' + (err?.message || 'mất mạng'), true); } finally { setBusy(false); }
  };

  const orders = e?.orders || [];
  const rxs = e?.prescriptions || [];
  return (
    <Screen title="Lượt khám" back="bs_queue">
      <div className="pa-stack" data-role="bs-visit">
        <PatientHead name={name} dob={dob} gender={p?.gender || row?.gender} code={p?.code} stt={row?.queue_no} room={row?.room || e?.visit?.room}>
          <div className="pa-row">
            {status === 'examining' ? <Badge tone="brand">Đang khám</Badge> : status === 'waiting' ? <Badge tone="muted">Đang chờ</Badge> : status ? <Badge tone="info">{status}</Badge> : null}
            {row?.priority ? <Badge tone="bad">Ưu tiên</Badge> : null}
            {row?.registered_at ? <span className="pa-muted">đăng ký {hm(row.registered_at)}</span> : null}
          </div>
        </PatientHead>
        <AllergyBanner text={p?.allergy || e?.encounter?.extra_allergy} />
        <Section title="Lý do khám"><p className="bs-text">{e?.encounter?.reason || e?.visit?.reason || row?.reason || 'Chưa ghi lý do'}</p></Section>
        <Section title="Sinh hiệu (điều dưỡng đo)"><VitalsGrid vitals={e?.encounter?.vitals} /></Section>
        <Section title="Chỉ định và kết quả">
          {orders.length ? (
            <div className="pa-list">
              {orders.map((o) => {
                const [label, tone] = ORDER_STATE[o.status] || [o.status, 'muted'];
                const open = o.status === 'done' && ['lab', 'imaging'].includes(o.category);
                return <Item key={o.id} title={o.service_name} sub={o.category === 'imaging' ? 'Chẩn đoán hình ảnh' : o.category === 'lab' ? 'Xét nghiệm' : 'Dịch vụ'}
                  right={<Badge tone={tone}>{label}</Badge>} href={open ? href('bs_result', { id: o.id }) : undefined} />;
              })}
            </div>
          ) : <p className="pa-muted">Chưa có chỉ định.</p>}
        </Section>
        <Section title="Đơn thuốc hiện tại">
          {rxs.some((r) => r.items?.length) ? rxs.map((r) => (
            <div className="pa-list" key={r.id}>
              {r.items.map((i) => (
                <Item key={i.id} title={`${i.drug_name}${i.strength ? ' ' + i.strength : ''}`}
                  sub={[i.dose, i.frequency, i.days ? `${i.days} ngày` : '', i.quantity != null ? `SL ${i.quantity}${i.unit ? ' ' + i.unit : ''}` : '', i.instructions].filter(Boolean).join(' · ')} />
              ))}
            </div>
          )) : <p className="pa-muted">Chưa kê đơn trong lượt này.</p>}
        </Section>
        {head.patient_id || p?.id ? <div className="pa-list"><Item icon="file-medical" title="Hồ sơ bệnh nhân" sub="Lượt khám gần đây, bệnh mạn tính, thuốc đang dùng" href={href('bs_patient', { id: p?.id || head.patient_id })} /></div> : null}
        <p className="bs-foot-note">Kê đơn, chẩn đoán và kết thúc khám làm trên bản đầy đủ (máy tính).</p>
        <div className="pa-sticky-foot">
          {status === 'waiting' ? <Btn busy={busy} icon="stethoscope" onClick={start}>Mời vào khám</Btn> : status === 'examining' ? <Btn kind="secondary" disabled icon="stethoscope">Đang khám</Btn> : null}
          <FullLink page="clin_exam">Khám trên máy tính</FullLink>
        </div>
      </div>
    </Screen>
  );
}
