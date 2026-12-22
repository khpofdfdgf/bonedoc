// Cổng đối tác: công nợ, kỳ hạn, hóa đơn.
import { useApi } from '../lib/hooks.js';
import { date, money } from '../lib/format.js';
import { Async, Card, Stat, Stats, Table, Tag } from '../ui/index.js';

const INV = { none: 'Chưa có', pending: 'Chờ xuất hóa đơn', issued: 'Đã xuất', adjust_needed: 'Cần điều chỉnh' };

export default function PhPtlDebt() {
  const debt = useApi('/api/ph/portal/debt');
  const inv = useApi('/api/ph/portal/invoices');
  return (
    <div data-page="ph_ptl_debt">
      <Async state={debt}>
        {(d) => (
          <>
            <Stats>
              <Stat label="Công nợ" value={money(d.outstanding)} />
              <Stat label="Quá hạn" value={d.overdue ? <Tag tone="bad">{money(d.overdue)}</Tag> : money(0)} />
              <Stat label="Hạn mức" value={money(d.credit_limit)} />
              <Stat label="Kỳ hạn" value={`${d.payment_days} ngày`} />
            </Stats>
            {d.overdue ? <Card><Tag tone="bad">Có công nợ quá hạn: chưa đặt được đơn mới cho đến khi thanh toán</Tag></Card> : null}
            <Card title="Đơn còn nợ">
              <Table rows={d.orders} empty="Không có công nợ" emptyIcon="wallet" columns={[
                { key: 'code', label: 'Đơn' }, { key: 'due_date', label: 'Hạn thanh toán' },
                { key: 'total', label: 'Tổng', num: true, render: (o) => money(o.total) },
                { key: 'unpaid', label: 'Còn nợ', num: true, render: (o) => money(o.unpaid) },
                { key: 'st', label: 'Tình trạng', render: (o) => (o.overdue_days ? <Tag tone="bad">Quá hạn {o.overdue_days} ngày</Tag> : <Tag tone="ok">Trong hạn</Tag>) },
              ]} />
            </Card>
            <Card title="Đã thanh toán">
              <Table rows={d.payments} empty="Chưa có thanh toán" emptyIcon="banknote" columns={[
                { key: 'code', label: 'Phiếu' }, { key: 'paid_at', label: 'Ngày', render: (p) => date(p.paid_at) },
                { key: 'amount', label: 'Số tiền', num: true, render: (p) => money(p.amount) },
              ]} />
            </Card>
          </>
        )}
      </Async>
      <Async state={inv}>
        {(rows) => (
          <Card title="Hóa đơn" icon="invoice">
            <Table rows={rows} empty="Chưa có hóa đơn" emptyIcon="invoice" columns={[
              { key: 'code', label: 'Đơn' }, { key: 'packed_at', label: 'Xuất kho', render: (o) => date(o.packed_at) },
              { key: 'total', label: 'Giá trị', num: true, render: (o) => money(o.total) },
              { key: 'inv', label: 'Hóa đơn điện tử', render: (o) => `${INV[o.invoice_status] || ''} ${o.invoice_no || ''}` },
              // Tệp hóa đơn của chính đối tác (máy chủ trả 404 cho đơn của đối tác khác)
              { key: 'file', label: 'Tệp', render: (o) => (o.has_file ? <a href={`/api/ph/portal/invoices/${encodeURIComponent(o.code)}/file`} download>Tải hóa đơn</a> : '') },
            ]} />
          </Card>
        )}
      </Async>
    </div>
  );
}
