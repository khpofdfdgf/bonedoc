// Đơn giao tận nơi chờ đóng gói: đóng gói (trừ kho FEFO, cần mạng) -> mã niêm phong to để dán.
import { useMemo, useState } from 'react';
import { api, useApi, useInterval, useAction, dmy, toast, money } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Empty, Field, Input, Icon, ask } from '../ui.js';
import { PatientHead, needNet } from '../ds/parts.jsx';

export const roles = ['pharmacist', 'manager'];

export default function DsShip() {
  const st = useApi('/api/ph/rx-delivery/pending');
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 25000);
  const ids = useMemo(() => (st.data?.items || []).map((x) => x.patient_id).filter(Boolean).join(','), [st.data]);
  const idt = useApi(ids ? `/api/m/ds/ident?ids=${ids}` : null);
  const [sealed, setSealed] = useState(null);   // kết quả đóng gói gần nhất
  return (
    <Screen title="Đóng gói đơn giao" actions={<Btn kind="ghost" icon="refresh" onClick={st.reload} aria-label="Làm mới" />}>
      <Load s={st}>
        {(d) => (!d.available ? <Empty icon="truck" title="Chưa dùng được giao thuốc" text="Module khám bệnh chưa cung cấp danh sách đơn giao." /> : (
          <>
            {sealed ? <Seal r={sealed} onClose={() => setSealed(null)} /> : null}
            {d.items.length ? (
              <Section title={`${d.items.length} đơn chờ đóng gói`}>
                {d.items.map((x) => <Pack key={x.prescription_id} x={x} who={idt.data?.[x.patient_id]} done={(r) => { setSealed(r); st.reload(); }} />)}
              </Section>
            ) : <Empty icon="package" title="Không có đơn giao chờ đóng gói" text="Đơn bác sĩ đánh dấu giao tận nơi sẽ hiện ở đây." />}
            {d.packs.length ? (
              <Section title="Đã đóng gói gần đây">
                <div className="pa-list">
                  {d.packs.slice(0, 10).map((k) => (
                    <div key={k.id} className="pa-item">
                      <span className="pa-item-tx"><span className="pa-item-t">{k.patient_name}</span><span className="pa-item-s">{k.rx_code} · niêm phong {k.seal_code} · {dmy(k.packed_at)}</span></span>
                      <span className="pa-item-r"><Badge tone={k.delivery_status === 'delivered' ? 'ok' : 'info'}>{k.delivery_status}</Badge></span>
                    </div>
                  ))}
                </div>
              </Section>
            ) : null}
          </>
        ))}
      </Load>
    </Screen>
  );
}

function Seal({ r, onClose }) {
  return (
    <div className="ds-result ok ds-seal" data-seal role="status">
      <div>Mã niêm phong (dán lên túi thuốc)</div>
      <div className="pa-big" data-seal-code>{r.seal_code}</div>
      <div className="pa-muted">Gói {r.pack_code} · phiếu phát {r.dispense_code}{r.requires_cold ? ' · BẢO QUẢN LẠNH' : ''}{r.cod_amount ? ` · thu hộ ${money(r.cod_amount)}` : ''}</div>
      <Btn kind="secondary" onClick={onClose}>Đã dán xong</Btn>
    </div>
  );
}

function Pack({ x, who, done }) {
  const [cod, setCod] = useState('');
  const [cnote, setCnote] = useState('');
  const why = x.has_controlled ? 'Có thuốc kiểm soát đặc biệt: không đóng gói giao tận nơi (phát tại quầy)'
    : !x.signed ? 'Bác sĩ chưa ký đơn' : x.expired ? 'Đơn thuốc đã quá hạn' : x.short ? 'Thiếu tồn bán được cho đơn này' : null;
  const [pack, busy] = useAction(async () => {
    if (!needNet('Đóng gói')) return undefined;
    const n = cod.trim() === '' ? 0 : Number(cod.replace(/[.,\s]/g, ''));
    if (!Number.isInteger(n) || n < 0) { toast('Tiền thu hộ phải là số nguyên không âm', true); return undefined; }
    const yob = String(who?.dob || '').slice(0, 4);
    if (!(await ask(`Đóng gói đơn ${x.code} cho ${x.patient_name}${yob ? ` (sinh ${yob})` : ''}? Thuốc sẽ được trừ kho theo FEFO.`, { title: 'Xác nhận đóng gói', ok: 'Đóng gói' }))) return undefined;
    return api(`/api/ph/rx-delivery/${x.prescription_id}/pack`, 'POST', { cod_amount: n, courier_note: cnote.trim() || undefined });
  }, { after: (r) => { if (r) done(r); } });
  return (
    <div className="ds-line" data-pack={x.prescription_id}>
      <PatientHead p={{ name: x.patient_name, ...(who || {}), code: who?.code }}>
        {x.has_cold ? <Badge tone="info">Bảo quản lạnh</Badge> : null}
        {x.has_controlled ? <Badge tone="bad">Thuốc kiểm soát</Badge> : null}
      </PatientHead>
      <div className="pa-muted">Đơn {x.code} · BS {x.doctor_name} · kê {dmy(x.issued_at)}</div>
      {x.request ? <div><Icon name="map-pin" size={16} /> {x.request.recipient_name ? `${x.request.recipient_name} · ` : ''}{x.request.address}{x.request.phone ? ` · ${x.request.phone}` : ''}</div> : null}
      <div>{x.items.map((i) => <div key={i.id} className="ds-lot"><span>{i.drug_name}</span><span>{i.remaining} {i.unit}{i.in_stock < i.remaining ? ' · thiếu tồn' : ''}</span></div>)}</div>
      {why ? <div className="ds-note bad"><Icon name="alert-triangle" size={18} /><span>{why}</span></div> : (
        <>
          <Field label="Tiền thu hộ (đồng, để trống nếu không thu)"><Input inputMode="numeric" value={cod} onChange={(e) => setCod(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" /></Field>
          <Field label="Ghi chú cho người giao (không bắt buộc)"><Input value={cnote} maxLength={200} onChange={(e) => setCnote(e.target.value)} placeholder="Ghi chú cho người giao. Không ghi bệnh, tên thuốc." /></Field>
          <Btn icon="package" busy={busy} onClick={pack}>Đóng gói</Btn>
        </>
      )}
    </div>
  );
}
