// Cổng đối tác mua thuốc: danh mục, giá theo nhóm, tồn khả dụng, giỏ hàng, đặt hàng.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { money } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../ui/index.js';

export default function PhPtlShop() {
  const [q, setQ] = useState('');
  const [text, setText] = useState('');
  const ov = useApi('/api/ph/portal/overview');
  const cat = useApi(ov.data?.enabled ? '/api/ph/portal/catalog' + (q ? '?search=' + encodeURIComponent(q) : '') : null);
  const cart = useApi(ov.data?.enabled ? '/api/ph/portal/cart' : null);
  return (
    <div data-page="ph_ptl_shop">
      <Async state={ov}>
        {(o) => {
          if (!o.enabled) {
            return (
              <Card>
                <Tag tone="warn">{o.reason}</Tag>
                <p className="muted">Cổng bán buôn của nhà cung cấp chưa mở. Vui lòng liên hệ phòng khám.</p>
              </Card>
            );
          }
          const items = cart.data?.items || [];
          return (
            <>
              {o.blocked && <Card><Tag tone="bad">{o.blocked}</Tag> Chưa thể đặt đơn mới.</Card>}
              <Stats>
                <Stat label="Hạn mức còn lại" value={money(o.debt.available_credit)} />
                <Stat label="Công nợ" value={money(o.debt.outstanding)} />
              </Stats>
              <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setQ(text); }}>
                <input className="grow" type="search" placeholder="Tìm thuốc, hoạt chất, mã" value={text} onChange={(e) => setText(e.target.value)} />
                <Button type="submit" icon="search">Tìm</Button>
              </form>
              <Cart items={items} total={cart.data?.total || 0} ov={o} reload={() => { cart.reload(); ov.reload(); }} />
              <Async state={cat}>
                {(c) => (
                  <Card title="Danh mục thuốc">
                    {c.items.length
                      ? c.items.map((d) => <Drug key={d.drug_id} d={d} qty={items.find((i) => i.drug_id === d.drug_id)?.qty} onChanged={cart.reload} />)
                      : <Empty text="Không có thuốc phù hợp" icon="pill" />}
                  </Card>
                )}
              </Async>
            </>
          );
        }}
      </Async>
    </div>
  );
}

function Cart({ items, total, ov, reload }) {
  const [pm, setPm] = useState('credit');
  const [note, setNote] = useState('');
  const [remove] = useAction((i) => api('/api/ph/portal/cart', 'PUT', { drug_id: i.drug_id, qty: 0 }), { after: reload });
  const [order, ordering] = useAction(() => api('/api/ph/portal/orders', 'POST', { payment_method: pm, note }),
    { ok: (r) => `Đã gửi đơn ${r.code}, chờ phòng khám duyệt`, after: () => { setNote(''); reload(); } });
  return (
    <Card title="Giỏ hàng">
      {items.length ? (
        <>
          <Table rows={items} rowKey="drug_id" columns={[
            { key: 'name', label: 'Thuốc' },
            { key: 'qty', label: 'SL', num: true, render: (i) => `${i.qty} ${i.unit}` },
            { key: 'unit_price', label: 'Đơn giá', num: true, render: (i) => <>{money(i.unit_price)}{i.discount_pct ? <> <Tag tone="ok">-{i.discount_pct}%</Tag></> : null}</> },
            { key: 'line_total', label: 'Thành tiền', num: true, render: (i) => money(i.line_total) },
            { key: 'rm', label: '', render: (i) => <Button variant="ghost" iconOnly icon="x" title="Bỏ khỏi giỏ" onClick={() => remove(i)} /> },
          ]} foot={<tr><td colSpan={3}><b>Tổng</b></td><td className="num"><b>{money(total)}</b></td><td /></tr>} />
          <div className="form-grid">
            <Field label="Thanh toán">
              <Select value={pm} onChange={(e) => setPm(e.target.value)} options={[['credit', `Ghi công nợ (${ov.partner.payment_days} ngày)`], ['cod', 'Thu hộ khi nhận hàng']]} />
            </Field>
            <Field label="Ghi chú"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
          <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" icon="check" disabled={!!ov.blocked} busy={ordering} onClick={order}>Đặt hàng</Button></Toolbar>
        </>
      ) : <Empty text="Giỏ hàng trống" icon="shopping-cart" />}
    </Card>
  );
}

function Drug({ d, qty, onChanged }) {
  const [v, setV] = useState(qty ?? '');
  const [add, busy] = useAction(async () => {
    const n = Number(v);
    if (!(n > 0)) { toast('Nhập số lượng', true); return undefined; }
    return api('/api/ph/portal/cart', 'PUT', { drug_id: d.drug_id, qty: n });
  }, { after: onChanged });
  const ok = d.available > 0;
  return (
    <div style={{ padding: '10px 0', borderTop: '1px solid var(--border-soft)' }}>
      <div className="toolbar" style={{ margin: 0 }}><b className="grow">{d.name}</b><b>{money(d.price)}/{d.unit}</b></div>
      <div className="muted">
        {d.strength || ''} {d.dosage_form || ''}{d.cold ? <> <Tag tone="warn">Bảo quản lạnh</Tag></> : null} · Tồn: {ok ? d.available : <Tag tone="bad">Hết</Tag>}
      </div>
      {d.tiers.length > 0 && <div className="muted">Chiết khấu: {d.tiers.map((t) => `từ ${t.min_qty} → ${money(t.price)}`).join(' · ')}</div>}
      <div className="toolbar" style={{ margin: '6px 0 0' }}>
        <input type="number" min="1" step="any" max={d.available} value={v} onChange={(e) => setV(e.target.value)} style={{ maxWidth: 120 }} aria-label={`Số lượng ${d.name}`} disabled={!ok} />
        <Button icon="plus" disabled={!ok} busy={busy} onClick={add}>Thêm vào giỏ</Button>
      </div>
    </div>
  );
}
