// Đặt hàng: tóm tắt công nợ/hạn mức, tìm thuốc, thêm vào giỏ (giỏ lưu ở máy chủ), nút giỏ có số.
import { useState } from 'react';
import { api, useApi, useAction, useDebounced, useInterval, go, money, num, toast } from '../lib.js';
import { Screen, Section, Btn, Badge, Empty, Input } from '../ui.js';
import { MtLoad, Note, Stat, toNum } from '../mt/parts.jsx';

export default function MtShop() {
  const ov = useApi('/api/ph/portal/overview');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 350);
  const on = !!ov.data?.enabled;
  const cat = useApi(on ? '/api/ph/portal/catalog' + (q ? '?search=' + encodeURIComponent(q) : '') : null);
  const cart = useApi(on ? '/api/ph/portal/cart' : null);
  useInterval(() => { if (document.visibilityState === 'visible') { ov.reload(); cat.reload(); } }, 60000);
  const items = cart.data?.items || [];
  return (
    <Screen title="Đặt hàng" actions={<Btn kind="ghost" icon="refresh" onClick={() => { ov.reload(); cat.reload(); cart.reload(); }} aria-label="Làm mới" />}>
      <MtLoad s={ov}>
        {(o) => (!o.enabled ? (
          <Empty icon="info" title="Cổng mua thuốc chưa mở" text={`${o.reason || 'Cổng bán buôn của nhà cung cấp chưa mở.'} Vui lòng liên hệ phòng khám.`} />
        ) : (
          <div className="pa-stack" data-role="mt-shop">
            {o.blocked ? <Note tone="bad" data-blocked>{o.blocked}. Chưa đặt được đơn mới.</Note> : null}
            <div className="mt-stats">
              <Stat label="Hạn mức còn lại" value={money(o.debt.available_credit)} />
              <Stat label="Công nợ" value={money(o.debt.outstanding)} tone={o.debt.overdue ? 'bad' : ''} />
            </div>
            <Input type="search" inputMode="search" placeholder="Tìm thuốc, hoạt chất, mã" aria-label="Tìm thuốc" value={text} onChange={(e) => setText(e.target.value)} />
            <MtLoad s={cat} empty={(c) => !c.items.length} emptyView={<Empty icon="pill" title="Không có thuốc phù hợp" text="Thử từ khóa khác (tên thuốc, hoạt chất hoặc mã)." />}>
              {(c) => (
                <Section title={`Danh mục thuốc (${c.items.length})`}>
                  <div className="pa-stack">
                    {c.items.map((d) => <Drug key={d.drug_id} d={d} inCart={items.find((i) => i.drug_id === d.drug_id)?.qty || 0} onCart={cart.setData} />)}
                  </div>
                </Section>
              )}
            </MtLoad>
            <div className="mt-cartbar">
              <Btn block icon="shopping-cart" data-cart-open onClick={() => go('mt_cart')}>
                Giỏ hàng ({items.length}){items.length ? ` · ${money(cart.data?.total || 0)}` : ''}
              </Btn>
            </div>
          </div>
        ))}
      </MtLoad>
    </Screen>
  );
}

function Drug({ d, inCart, onCart }) {
  const [v, setV] = useState('');
  const ok = d.available > 0;
  const [add, busy] = useAction(async () => {
    const n = toNum(v);
    if (!(n > 0)) { toast('Nhập số lượng lớn hơn 0', true); return undefined; }
    const total = Math.round((inCart + n) * 1000) / 1000;
    if (total > d.available) { toast(`Tồn khả dụng chỉ còn ${num(d.available, 3)} ${d.unit}`, true); return undefined; }
    return api('/api/ph/portal/cart', 'PUT', { drug_id: d.drug_id, qty: total });
  }, { after: (r) => { if (r) { onCart(r); setV(''); toast('Đã thêm vào giỏ'); } } });
  return (
    <div className="mt-drug" data-drug={d.drug_id}>
      <div className="mt-drug-head">
        <span className="mt-drug-name">{d.name}</span>
        <span className="mt-drug-price">{money(d.price)}/{d.unit}</span>
      </div>
      <div className="mt-sub">{[d.strength, d.dosage_form, d.manufacturer].filter(Boolean).join(' · ')}{d.active_ingredient ? ` · ${d.active_ingredient}` : ''}</div>
      <div className="mt-flags">
        {d.cold ? <Badge tone="info">Bảo quản lạnh</Badge> : null}
        {ok ? <Badge tone="ok">Còn {num(d.available, 3)} {d.unit}</Badge> : <Badge tone="bad">Hết hàng</Badge>}
        {inCart ? <Badge tone="brand">Trong giỏ: {num(inCart, 3)}</Badge> : null}
      </div>
      {d.tiers.length ? <div className="mt-sub">Chiết khấu: {d.tiers.map((t) => `từ ${t.min_qty} → ${money(t.price)}`).join(' · ')}</div> : null}
      <div className="mt-add">
        <Input inputMode="decimal" placeholder={`SL (${d.unit})`} aria-label={`Số lượng ${d.name}`} value={v} disabled={!ok} onChange={(e) => setV(e.target.value.replace(/[^\d.,]/g, ''))} />
        <Btn icon="plus" disabled={!ok} busy={busy} data-add onClick={add}>Thêm vào giỏ</Btn>
      </div>
    </div>
  );
}
