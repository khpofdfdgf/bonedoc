// Giỏ hàng: sửa số lượng, ghi chú, người nhận, hình thức thanh toán; đặt hàng (hỏi lại, cần mạng).
import { useState } from 'react';
import { api, useApi, useAction, go, money, num, toast } from '../lib.js';
import { Screen, Section, Btn, Badge, Empty, Field, Input, Textarea, Chips, ask } from '../ui.js';
import { MtLoad, Note, needNet, toNum } from '../mt/parts.jsx';

export const tab = 'mt_shop';

export default function MtCart() {
  const ov = useApi('/api/ph/portal/overview');
  const cart = useApi('/api/ph/portal/cart');
  const [pm, setPm] = useState('credit');
  const [note, setNote] = useState('');
  const [rname, setRname] = useState('');
  const [rphone, setRphone] = useState('');
  const o = ov.data;
  const items = cart.data?.items || [];
  const total = cart.data?.total || 0;
  const over = pm === 'credit' && o && total > o.debt.available_credit;
  const short = items.some((i) => i.qty > i.available);
  const [order, ordering] = useAction(async () => {
    if (!needNet('Đặt hàng')) return undefined;
    const how = pm === 'cod' ? 'thu hộ khi nhận hàng' : `ghi công nợ ${o?.partner?.payment_days || ''} ngày`;
    if (!(await ask(`Gửi đơn ${items.length} mặt hàng, tổng ${money(total)} (${how}) tới phòng khám? Đơn chờ phòng khám duyệt.`, { title: 'Xác nhận đặt hàng', ok: 'Đặt hàng' }))) return undefined;
    const body = { payment_method: pm };
    if (note.trim()) body.note = note.trim();
    if (rname.trim()) body.recipient_name = rname.trim();
    if (rphone.trim()) body.recipient_phone = rphone.trim();
    return api('/api/ph/portal/orders', 'POST', body);
  }, { after: (r) => { if (r) { toast(`Đã gửi đơn ${r.code}, chờ phòng khám duyệt`); go('mt_order', { id: r.id }); } } });
  return (
    <Screen title="Giỏ hàng" back="mt_shop">
      <MtLoad s={cart}>
        {() => (!items.length ? (
          <Empty icon="shopping-cart" title="Giỏ hàng trống" text="Chọn thuốc ở màn hình Đặt hàng." action={<Btn kind="secondary" onClick={() => go('mt_shop')}>Đến danh mục</Btn>} />
        ) : (
          <div className="pa-stack" data-role="mt-cart">
            {o?.blocked ? <Note tone="bad">{o.blocked}. Chưa đặt được đơn mới.</Note> : null}
            <Section title={`${items.length} mặt hàng`}>
              <div className="pa-stack">{items.map((i) => <Line key={i.drug_id} i={i} onCart={cart.setData} />)}</div>
            </Section>
            <div className="mt-total" data-total><span>Tổng</span><span>{money(total)}</span></div>
            <Section title="Thanh toán">
              <Chips label="Hình thức thanh toán" value={pm} onChange={setPm}
                options={[{ value: 'credit', label: 'Ghi công nợ', sub: o ? `${o.partner.payment_days} ngày` : '' }, { value: 'cod', label: 'Thu hộ khi nhận' }]} />
              {over ? <Note tone="warn">Đơn vượt hạn mức còn lại ({money(o.debt.available_credit)}). Phòng khám có thể từ chối; có thể chọn thu hộ khi nhận.</Note> : null}
            </Section>
            <Section title="Giao hàng">
              <p className="pa-muted">Giao đến địa chỉ kinh doanh theo giấy phép đã đăng ký với phòng khám.</p>
              <Field label="Người nhận (không bắt buộc)"><Input value={rname} maxLength={80} onChange={(e) => setRname(e.target.value)} /></Field>
              <Field label="Số điện thoại người nhận (không bắt buộc)"><Input type="tel" inputMode="tel" value={rphone} maxLength={20} onChange={(e) => setRphone(e.target.value)} /></Field>
              <Field label="Ghi chú"><Textarea value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
            </Section>
            {short ? <Note tone="warn">Có mặt hàng vượt tồn khả dụng. Sửa số lượng trước khi đặt.</Note> : null}
            <Btn block icon="check" busy={ordering} disabled={!!o?.blocked || short} data-order onClick={order}>Đặt hàng · {money(total)}</Btn>
          </div>
        ))}
      </MtLoad>
    </Screen>
  );
}

function Line({ i, onCart }) {
  const [v, setV] = useState(String(i.qty));
  const [save, busy] = useAction(async (qty) => api('/api/ph/portal/cart', 'PUT', { drug_id: i.drug_id, qty }), { after: (r) => { if (r) onCart(r); } });
  const commit = async () => {
    const n = toNum(v);
    if (!(n >= 0)) { toast('Số lượng không hợp lệ', true); setV(String(i.qty)); return; }
    if (n !== i.qty && (await save(n)) === undefined) setV(String(i.qty));   // máy chủ từ chối (tồn, số lượng): về số cũ
  };
  return (
    <div className="mt-line" data-line={i.drug_id}>
      <div className="mt-line-head">
        <span className="mt-drug-name">{i.name}</span>
        <Btn kind="ghost" icon="trash" aria-label={`Bỏ ${i.name} khỏi giỏ`} disabled={busy} data-remove onClick={() => save(0)} />
      </div>
      <div className="mt-sub">
        {money(i.unit_price)}/{i.unit}{i.discount_pct ? <> · <Badge tone="ok">-{i.discount_pct}%</Badge></> : null} · Tồn khả dụng {num(i.available, 3)}
      </div>
      <div className="mt-add">
        <Input inputMode="decimal" aria-label={`Số lượng ${i.name}`} value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.,]/g, ''))}
          onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <b>{money(i.line_total)}</b>
      </div>
      {i.qty > i.available ? <Badge tone="bad">Vượt tồn khả dụng</Badge> : null}
    </div>
  );
}
