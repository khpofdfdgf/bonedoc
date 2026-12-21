// Cổng đối tác: theo dõi đơn hàng và giao hàng.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date, money } from '../lib/format.js';
import { Async, Button, Card, Empty, Icon, Table, Tag, Toolbar, confirmBox } from '../ui/index.js';

const ST = {
  pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt, đang chuẩn bị'], packed: ['ok', 'Đã xuất kho'], returned: ['bad', 'Hàng hoàn'],
  cancelled: ['bad', 'Đã hủy'], rejected: ['bad', 'Bị từ chối'],
};
const DL = {
  packed: 'Đã đóng gói', assigned: 'Đã gán người giao', in_transit: 'Đang giao', delivered: 'Đã giao', failed: 'Giao thất bại',
  returned: 'Hoàn về kho', cancelled: 'Hủy giao', pending: 'Chờ',
};

export default function PhPtlOrders() {
  const list = useApi('/api/ph/portal/orders');
  const [det, setDet] = useState(null);   // { kind: 'items' | 'note', data }
  const show = async (kind, url) => { try { setDet({ kind, data: await api(url) }); } catch { /* đã báo */ } };
  const [cancel] = useAction(async (o) => {
    if (!(await confirmBox('Hủy đơn này?', { danger: true, okText: 'Hủy đơn' }))) return undefined;
    return api(`/api/ph/portal/orders/${o.id}/cancel`, 'POST', { reason: 'Đối tác hủy' });
  }, { after: list.reload });
  return (
    <div data-page="ph_ptl_orders">
      <Async state={list}>
        {(rows) => (
          <Card title="Đơn hàng của tôi">
            {rows.length ? rows.map((o) => (
              <div className="card" style={{ boxShadow: 'none' }} key={o.id}>
                <Toolbar style={{ margin: 0 }}>
                  <b>{o.code}</b><Tag tone={ST[o.status]?.[0]}>{ST[o.status]?.[1] || o.status}</Tag><span className="grow" /><b>{money(o.total)}</b>
                </Toolbar>
                <div className="muted">
                  {date(o.created_at)} · {o.payment_method === 'cod' ? 'Thu hộ khi nhận' : 'Ghi nợ, hạn ' + (o.due_date || 'sẽ tính khi xuất kho')}
                </div>
                {o.delivery && (
                  <div>
                    <Icon name="truck" size={16} /> Giao hàng: <Tag tone={o.delivery.status === 'delivered' ? 'ok' : 'warn'}>{DL[o.delivery.status] || o.delivery.status}</Tag>{' '}
                    {o.delivery.delivered_at ? date(o.delivery.delivered_at) : ''}
                  </div>
                )}
                {o.reject_reason && <div className="muted">Lý do từ chối: {o.reject_reason}</div>}
                <Toolbar style={{ margin: '6px 0 0' }}>
                  <Button variant="ghost" icon="eye" onClick={() => show('items', '/api/ph/portal/orders/' + o.id)}>Chi tiết</Button>
                  {['packed', 'returned'].includes(o.status) && (
                    <Button variant="ghost" icon="list-ordered" onClick={() => show('note', `/api/ph/portal/orders/${o.id}/delivery-note`)}>Phiếu xuất theo lô</Button>
                  )}
                  {o.status === 'pending' && <Button variant="danger" onClick={() => cancel(o)}>Hủy đơn</Button>}
                </Toolbar>
              </div>
            )) : <Empty text="Chưa có đơn hàng" icon="shopping-cart" />}
          </Card>
        )}
      </Async>
      {det?.kind === 'items' && (
        <Card title={det.data.code}>
          <Table rows={det.data.items} rowKey={(i, k) => k} columns={[
            { key: 'drug_name', label: 'Thuốc' },
            { key: 'qty', label: 'SL', num: true, render: (i) => `${i.qty} ${i.unit}` },
            { key: 'unit_price', label: 'Đơn giá', num: true, render: (i) => money(i.unit_price) },
            { key: 'line_total', label: 'Thành tiền', num: true, render: (i) => money(i.line_total) },
          ]} />
        </Card>
      )}
      {det?.kind === 'note' && (
        <Card title={`Phiếu xuất ${det.data.order_code}`}>
          <p className="muted">Giao đến: {det.data.deliver_to} · Niêm phong {det.data.seal_code}</p>
          <Table rows={det.data.lines} rowKey={(l, k) => k} columns={[
            { key: 'drug_name', label: 'Thuốc' }, { key: 'batch_no', label: 'Số lô' }, { key: 'expiry_date', label: 'Hạn dùng' },
            { key: 'qty', label: 'SL', num: true, render: (l) => `${l.qty} ${l.unit}` },
            { key: 'amount', label: 'Thành tiền', num: true, render: (l) => money(l.amount) },
          ]} />
        </Card>
      )}
    </div>
  );
}
