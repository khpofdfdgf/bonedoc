// Đơn hàng của đối tác: lọc theo trạng thái, tự làm mới 30 giây.
import { useState } from 'react';
import { useApi, useInterval, href, money, date } from '../lib.js';
import { Screen, Item, Badge, Empty, Chips, Btn } from '../ui.js';
import { MtLoad, ST, DL } from '../mt/parts.jsx';

const FILTERS = [
  { value: '', label: 'Tất cả' }, { value: 'pending', label: 'Chờ duyệt' }, { value: 'approved', label: 'Đang chuẩn bị' },
  { value: 'packed', label: 'Đã xuất kho' }, { value: 'closed', label: 'Đã đóng' },
];
const CLOSED = ['cancelled', 'rejected', 'returned'];
const pass = (o, f) => !f || (f === 'closed' ? CLOSED.includes(o.status) : o.status === f);

export default function MtOrders() {
  const st = useApi('/api/ph/portal/orders');
  const [f, setF] = useState('');
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 30000);
  return (
    <Screen title="Đơn hàng" actions={<Btn kind="ghost" icon="refresh" onClick={st.reload} aria-label="Làm mới" />}>
      <MtLoad s={st} empty={(rows) => !rows.length} emptyView={<Empty icon="package" title="Chưa có đơn hàng" text="Đơn đã đặt sẽ hiện ở đây, cùng trạng thái duyệt và giao hàng." />}>
        {(rows) => {
          const shown = rows.filter((o) => pass(o, f));
          return (
            <div className="pa-stack" data-role="mt-orders">
              <Chips label="Lọc theo trạng thái" value={f} onChange={setF} options={FILTERS} />
              {shown.length ? (
                <div className="pa-list">
                  {shown.map((o) => (
                    <Item key={o.id} icon="package" href={href('mt_order', { id: o.id })} title={o.code}
                      sub={`${date(o.created_at)}${o.delivery ? ' · ' + (DL[o.delivery.status] || o.delivery.status) : ''}`}
                      right={<span className="pa-stack" style={{ gap: 2, justifyItems: 'end' }}><b>{money(o.total)}</b><Badge tone={ST[o.status]?.[0]}>{ST[o.status]?.[1] || o.status}</Badge></span>} />
                  ))}
                </div>
              ) : <Empty icon="inbox" title="Không có đơn ở trạng thái này" />}
            </div>
          );
        }}
      </MtLoad>
    </Screen>
  );
}
