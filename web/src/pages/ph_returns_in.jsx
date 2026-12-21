// Nhận hàng hoàn về kho: đơn giao ở trạng thái "returned", nhập lại đúng lô khi còn nguyên bao bì.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { date } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Select, Table, Tag, Toolbar } from '../ui/index.js';
import { useMulti } from './pharmacy-stock/common.jsx';

const SRC = { prescription: 'Đơn thuốc bệnh nhân', partner_order: 'Đơn đối tác' };
const COND = { intact: 'Còn nguyên', opened: 'Đã mở', damaged: 'Hư hỏng' };

export default function PhReturnsIn() {
  const { hasRole } = useSession();
  const canRcv = hasRole('pharmacist');
  const canDestroy = hasRole('manager');
  const st = useMulti(['/api/ph/delivery-returns/pending', '/api/ph/delivery-returns']);
  const [destroy] = useAction(async (id) => api(`/api/ph/delivery-returns/items/${id}/destroy`, 'POST', { note: 'Hủy hàng hoàn' }), { after: st.reload });
  return (
    <div data-page="ph_returns_in">
      <Toolbar>
        <span className="muted grow">Hàng chỉ nhập lại đúng lô gốc khi còn nguyên bao bì, lô không khóa/hết hạn; hàng lạnh cần xác nhận chuỗi lạnh. Còn lại chờ hủy.</span>
        <Button icon="refresh" onClick={st.reload}>Làm mới</Button>
      </Toolbar>
      <Async state={st}>
        {([pend, done]) => (
          <>
            {pend.length ? pend.map((d) => <PendingCard key={d.id} d={d} canRcv={canRcv} onDone={st.reload} />) : <Card><Empty text="Không có hàng hoàn chờ nhận" icon="refresh" /></Card>}
            <Card title="Đã nhận gần đây">
              <Table rows={done.slice(0, 20)} empty="Chưa có" emptyIcon="inbox" columns={[
                { key: 'delivery_code', label: 'Đơn giao' },
                { key: 'at', label: 'Thời điểm', render: (x) => date(x.at) },
                { key: 'received_by_name', label: 'Người nhận' },
                { key: 'items', label: 'Dòng', render: (x) => x.items.map((i) => (
                  <div key={i.id}>
                    {i.drug_name} · lô {i.batch_no} × {i.qty}{' '}
                    {i.disposition === 'restock' ? <Tag tone="ok">Nhập lại</Tag> : i.destroyed ? <Tag>Đã hủy</Tag> : (
                      <>
                        <Tag tone="warn">Chờ hủy</Tag>
                        {canDestroy && <> <Button variant="ghost" onClick={() => destroy(i.id)}>Xác nhận hủy</Button></>}
                      </>
                    )}
                  </div>
                )) },
              ]} />
            </Card>
          </>
        )}
      </Async>
    </div>
  );
}

function PendingCard({ d, canRcv, onDone }) {
  const [cond, setCond] = useState(() => Object.fromEntries(d.lines.map((l) => [l.batch_id, 'intact'])));
  const [cold, setCold] = useState(false);
  const [receive, busy] = useAction(async () => api(`/api/ph/delivery-returns/${d.id}/receive`, 'POST', {
    items: d.lines.map((l) => ({ batch_id: l.batch_id, condition: cond[l.batch_id] })), cold_ok: cold,
  }), { ok: (r) => `Đã nhận: ${r.restocked} dòng nhập lại, ${r.pending_destroy} dòng chờ hủy`, after: onDone });
  return (
    <Card>
      <Toolbar>
        <h3 style={{ margin: 0 }}>{d.code}</h3>
        <Tag>{SRC[d.source_type] || d.source_type}</Tag>
        {d.requires_cold ? <Tag tone="warn">Hàng lạnh</Tag> : null}
      </Toolbar>
      <Table rows={d.lines} rowKey={(l, i) => `${l.batch_id}-${i}`} columns={[
        { key: 'drug_name', label: 'Thuốc' },
        { key: 'batch_no', label: 'Số lô' },
        { key: 'expiry_date', label: 'Hạn dùng' },
        { key: 'qty', label: 'SL hoàn', num: true },
        { key: 'cond', label: 'Tình trạng', render: (l) => canRcv && <Select aria-label={`Tình trạng ${l.drug_name}`} value={cond[l.batch_id]} options={COND} onChange={(e) => setCond((m) => ({ ...m, [l.batch_id]: e.target.value }))} /> },
      ]} />
      {canRcv && (
        <Toolbar style={{ margin: '10px 0 0' }}>
          {d.requires_cold ? <label><input type="checkbox" checked={cold} onChange={(e) => setCold(e.target.checked)} /> Chuỗi lạnh được bảo đảm</label> : null}
          <Button variant="pri" icon="check" busy={busy} onClick={receive}>Nhận về kho</Button>
        </Toolbar>
      )}
    </Card>
  );
}
