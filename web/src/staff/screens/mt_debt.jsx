// Công nợ: số dư, quá hạn, hạn mức, tuổi nợ, đơn còn nợ, thanh toán, hóa đơn.
import { useApi, useInterval, money, date, dmy } from '../lib.js';
import { Screen, Section, Item, Badge, Empty, Btn } from '../ui.js';
import { MtLoad, Note, Stat, INV } from '../mt/parts.jsx';

export default function MtDebt() {
  const debt = useApi('/api/ph/portal/debt');
  const inv = useApi('/api/ph/portal/invoices');
  const refresh = () => { debt.reload(); inv.reload(); };
  useInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
  return (
    <Screen title="Công nợ" actions={<Btn kind="ghost" icon="refresh" onClick={refresh} aria-label="Làm mới" />}>
      <MtLoad s={debt}>
        {(d) => (
          <div className="pa-stack" data-role="mt-debt">
            {d.overdue ? <Note tone="bad" data-overdue>Có công nợ quá hạn {money(d.overdue)}: chưa đặt được đơn mới cho đến khi thanh toán.</Note> : null}
            <div className="mt-stats">
              <Stat label="Công nợ" value={money(d.outstanding)} />
              <Stat label="Quá hạn" value={money(d.overdue)} tone={d.overdue ? 'bad' : ''} />
              <Stat label="Hạn mức" value={money(d.credit_limit)} />
              <Stat label="Kỳ hạn" value={`${d.payment_days} ngày`} />
            </div>
            {d.open_orders ? <p className="pa-muted">Đơn đang xử lý (chưa xuất kho) tính vào hạn mức: {money(d.open_orders)}</p> : null}
            <Section title="Tuổi nợ">
              <div className="pa-list">
                {[['current', 'Trong hạn'], ['d1_30', 'Quá hạn 1-30 ngày'], ['d31_60', 'Quá hạn 31-60 ngày'], ['d61_plus', 'Quá hạn trên 60 ngày']].map(([k, l]) => (
                  <div key={k} className="pa-item"><span className="pa-item-tx"><span className="pa-item-t">{l}</span></span><span className="pa-item-r"><b>{money(d.aging[k])}</b></span></div>
                ))}
              </div>
            </Section>
            <Section title="Đơn còn nợ">
              {d.orders.length ? (
                <div className="pa-list">
                  {d.orders.map((o) => (
                    <div key={o.code} className="pa-item" data-debt-order={o.code}>
                      <span className="pa-item-tx"><span className="pa-item-t">{o.code}</span><span className="pa-item-s">Hạn {dmy(o.due_date)} · tổng {money(o.total)}</span></span>
                      <span className="pa-item-r"><span className="pa-stack" style={{ gap: 2, justifyItems: 'end' }}><b>{money(o.unpaid)}</b>
                        {o.overdue_days ? <Badge tone="bad">Quá hạn {o.overdue_days} ngày</Badge> : <Badge tone="ok">Trong hạn</Badge>}</span></span>
                    </div>
                  ))}
                </div>
              ) : <Empty icon="circle-check" title="Không có công nợ" />}
            </Section>
            <Section title="Đã thanh toán">
              {d.payments.length ? (
                <div className="pa-list">
                  {d.payments.map((p) => (
                    <div key={p.code} className="pa-item"><span className="pa-item-tx"><span className="pa-item-t">{p.code}</span><span className="pa-item-s">{date(p.paid_at)}{p.method ? ` · ${p.method}` : ''}</span></span><span className="pa-item-r"><b>{money(p.amount)}</b></span></div>
                  ))}
                </div>
              ) : <p className="pa-muted">Chưa có thanh toán.</p>}
            </Section>
          </div>
        )}
      </MtLoad>
      <MtLoad s={inv}>
        {(rows) => (
          <Section title={`Hóa đơn (${rows.length})`}>
            {rows.length ? (
              <div className="pa-list" data-invoices>
                {rows.map((o) => (
                  <div key={o.code} className="pa-item">
                    <span className="pa-item-tx"><span className="pa-item-t">{o.code} · {money(o.total)}</span>
                      <span className="pa-item-s">Xuất kho {dmy(o.packed_at)} · {INV[o.invoice_status] || ''}{o.invoice_no ? ` ${o.invoice_no}` : ''}</span></span>
                    {o.has_file ? <a className="mt-file" data-invoice-file={o.code} href={`/api/ph/portal/invoices/${encodeURIComponent(o.code)}/file`} download>Tải hóa đơn (XML)</a> : null}
                  </div>
                ))}
              </div>
            ) : <p className="pa-muted">Chưa có hóa đơn.</p>}
            <p className="pa-muted">Hóa đơn đã xuất có nút "Tải hóa đơn (XML)" để lưu tệp về máy. Chỉ tải được hóa đơn của chính đơn vị bạn.</p>
            <Item icon="external" title="Mở bản đầy đủ" href="/quan-ly#ph_ptl_debt" />
          </Section>
        )}
      </MtLoad>
    </Screen>
  );
}
