// Chi tiết đơn: trạng thái, dòng thời gian, hàng, giao hàng, phiếu xuất theo lô (xem + tải CSV), hủy khi còn chờ duyệt.
import { useState } from 'react';
import { api, useApi, useAction, useInterval, money, num, date, toast } from '../lib.js';
import { Screen, Section, Btn, Badge, Sheet, Icon, ask } from '../ui.js';
import { MtLoad, Note, ST, DL, INV, PAY, needNet } from '../mt/parts.jsx';

export const tab = 'mt_orders';

export default function MtOrder({ params }) {
  const id = Number(params.id);
  const st = useApi(id > 0 ? `/api/ph/portal/orders/${id}` : null);
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 30000);
  const [note, setNote] = useState(null);   // phiếu xuất theo lô đang xem
  const [cancel, cancelling] = useAction(async () => {
    if (!needNet('Hủy đơn')) return undefined;
    if (!(await ask('Hủy đơn này? Chỉ hủy được khi phòng khám chưa duyệt.', { title: 'Hủy đơn hàng', ok: 'Hủy đơn', cancel: 'Giữ đơn', danger: true }))) return undefined;
    return api(`/api/ph/portal/orders/${id}/cancel`, 'POST', { reason: 'Đối tác hủy' });
  }, { after: (r) => { if (r) { toast('Đã hủy đơn'); st.reload(); } } });
  const [openNote, opening] = useAction(() => api(`/api/ph/portal/orders/${id}/delivery-note`), { after: (r) => { if (r) setNote(r); } });
  return (
    <Screen title="Đơn hàng" back="mt_orders" actions={<Btn kind="ghost" icon="refresh" onClick={st.reload} aria-label="Làm mới" />}>
      <MtLoad s={id > 0 ? st : { data: undefined, error: { message: 'Thiếu mã đơn' }, reload: () => {} }}>
        {(o) => (
          <div className="pa-stack" data-role="mt-order" data-status={o.status}>
            <div className="mt-order-head">
              <span className="mt-code" data-code>{o.code}</span>
              <Badge tone={ST[o.status]?.[0]}>{ST[o.status]?.[1] || o.status}</Badge>
            </div>
            <div className="pa-kv"><span>Tổng tiền</span><b>{money(o.total)}</b></div>
            {o.discount ? <div className="pa-kv"><span>Chiết khấu</span><b>{money(o.discount)}</b></div> : null}
            <div className="pa-kv"><span>Thanh toán</span><b>{PAY[o.payment_method] || o.payment_method}</b></div>
            {o.due_date ? <div className="pa-kv"><span>Hạn thanh toán</span><b>{o.due_date}</b></div> : null}
            {o.invoice_status && o.invoice_status !== 'none' ? <div className="pa-kv"><span>Hóa đơn</span><b>{INV[o.invoice_status] || o.invoice_status}{o.invoice_no ? ` · ${o.invoice_no}` : ''}</b></div> : null}
            {o.reject_reason ? <Note tone="bad">Phòng khám từ chối: {o.reject_reason}</Note> : null}
            {o.cancel_reason ? <Note tone="warn">Lý do hủy: {o.cancel_reason}</Note> : null}
            {o.note ? <p className="pa-muted">Ghi chú: {o.note}</p> : null}

            <Section title="Tiến trình"><Timeline o={o} /></Section>

            {o.delivery ? (
              <Section title="Giao hàng">
                <div className="pa-kv"><span>Tình trạng</span><b data-delivery>{DL[o.delivery.status] || o.delivery.status}</b></div>
                {o.delivery.scheduled_at ? <div className="pa-kv"><span>Hẹn giao</span><b>{date(o.delivery.scheduled_at)}</b></div> : null}
                {o.delivery.delivered_at ? <div className="pa-kv"><span>Đã giao lúc</span><b>{date(o.delivery.delivered_at)}</b></div> : null}
                {o.delivery.attempts ? <div className="pa-kv"><span>Số lần giao</span><b>{o.delivery.attempts}</b></div> : null}
              </Section>
            ) : null}

            <Section title={`Hàng trong đơn (${o.items.length})`}>
              <div className="pa-list">
                {o.items.map((i) => (
                  <div key={i.drug_id} className="pa-item">
                    <span className="pa-item-tx"><span className="pa-item-t">{i.drug_name}</span><span className="pa-item-s">{num(i.qty, 3)} {i.unit} × {money(i.unit_price)}{i.discount_pct ? ` (-${i.discount_pct}%)` : ''}</span></span>
                    <span className="pa-item-r"><b>{money(i.line_total)}</b></span>
                  </div>
                ))}
              </div>
            </Section>

            {['packed', 'returned'].includes(o.status) ? <Btn kind="secondary" icon="list-ordered" busy={opening} data-note onClick={openNote}>Phiếu xuất theo lô</Btn> : null}
            {o.status === 'pending' ? <Btn kind="danger" icon="x" busy={cancelling} data-cancel onClick={cancel}>Hủy đơn</Btn> : null}
          </div>
        )}
      </MtLoad>
      <Sheet open={!!note} title={note ? `Phiếu xuất ${note.order_code}` : ''} onClose={() => setNote(null)}
        footer={note ? <Btn kind="secondary" icon="download" onClick={() => download(note)}>Tải về (CSV)</Btn> : null}>
        {note ? <NoteBody n={note} /> : null}
      </Sheet>
    </Screen>
  );
}

function Timeline({ o }) {
  const d = o.delivery;
  const rows = [
    { t: 'Đã gửi đơn', at: o.created_at, done: true },
    o.status === 'rejected' ? { t: 'Phòng khám từ chối', at: o.approved_at, done: true, bad: true }
      : o.status === 'cancelled' ? { t: 'Đơn đã hủy', at: null, done: true, bad: true }
        : { t: 'Phòng khám duyệt', at: o.approved_at, done: !!o.approved_at || !!o.packed_at },
    ...(['rejected', 'cancelled'].includes(o.status) ? [] : [
      { t: 'Xuất kho, đóng gói', at: o.packed_at, done: !!o.packed_at },
      { t: 'Đang giao', at: d?.picked_at, done: !!d?.picked_at },
      { t: 'Đã giao', at: d?.delivered_at, done: d?.status === 'delivered' || !!d?.delivered_at },
    ]),
  ];
  if (d && ['failed', 'returned'].includes(d.status)) rows.push({ t: DL[d.status], at: null, done: true, bad: true });
  return (
    <ol className="mt-tl" data-timeline>
      {rows.map((r, k) => (
        <li key={k} className={(r.done ? 'done ' : '') + (r.bad ? 'bad' : '')}><b>{r.t}</b>{r.at ? date(r.at) : r.done ? '' : 'Chưa đến'}</li>
      ))}
    </ol>
  );
}

function NoteBody({ n }) {
  return (
    <div className="pa-stack" data-delivery-note>
      <p className="pa-muted"><Icon name="map-pin" size={16} /> Giao đến: {n.deliver_to || '—'} · Niêm phong {n.seal_code}</p>
      {n.lines.map((l, k) => (
        <div key={k} className="mt-lot">
          <span><b>{l.drug_name}</b><br />Lô {l.batch_no} · HSD {l.expiry_date}</span>
          <span>{num(l.qty, 3)} {l.unit}<br />{money(l.amount)}</span>
        </div>
      ))}
    </div>
  );
}

// Tải phiếu xuất theo lô về máy (CSV có BOM để Excel đọc tiếng Việt). Không gửi gì lên mạng.
function download(n) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Thuốc', 'Số lô', 'Hạn dùng', 'Số lượng', 'Đơn vị', 'Thành tiền'], ...n.lines.map((l) => [l.drug_name, l.batch_no, l.expiry_date, l.qty, l.unit, l.amount])];
  const blob = new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `phieu-xuat-${n.order_code}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
