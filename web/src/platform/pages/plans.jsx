// Gói cước: giá, giới hạn, tính năng. Hóa đơn điện tử bắt buộc ở mọi gói (máy chủ cũng chặn).
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, FormGrid, Field, Icon, Muted, Tag } from '../../ui/index.js';
import { usePlatform } from '../ctx.js';

export default function Plans() {
  const plans = useApi('/api/platform/plans');
  return (
    <>
      <Muted>Giá theo ₫. Để trống giới hạn = không giới hạn. Thay đổi giá chỉ áp dụng cho hóa đơn lập sau.</Muted>
      <Async state={plans}>{(list) => list.map((p) => <PlanForm key={p.code} p={p} />)}</Async>
    </>
  );
}

// Ô giá bắt buộc (để trống không được thành 0 ₫); ô giới hạn để trống = không giới hạn.
const num = (name, v, ph = '', required = false) => <input name={name} type="number" min="0" step="1" defaultValue={v == null ? '' : v} placeholder={ph} required={required} />;

function PlanForm({ p }) {
  const F = usePlatform().meta.features;
  const [save, busy] = useAction(async (e) => {
    const o = formData(e.currentTarget);
    const body = { features: ['einvoice'] };
    for (const k of ['name', 'price_month', 'price_year', 'max_regions', 'max_users', 'max_partners', 'active']) body[k] = o[k];
    for (const k of Object.keys(F)) if (k !== 'einvoice' && o['f_' + k]) body.features.push(k);
    await api('/api/platform/plans/' + encodeURIComponent(p.code), 'PUT', body);
  }, { ok: 'Đã lưu gói' });
  return (
    <form className="card plan-card" data-code={p.code} onSubmit={(e) => { e.preventDefault(); save(e); }}>
      <h3><Icon name="package" /> {p.name} <Tag>{p.code}</Tag>{!p.active && <> <Tag tone="bad">Ngừng bán</Tag></>}</h3>
      <FormGrid>
        <Field label="Tên gói"><input name="name" defaultValue={p.name} /></Field>
        <Field label="Giá / tháng">{num('price_month', p.price_month, 'Gõ 0 nếu miễn phí', true)}</Field>
        <Field label="Giá / năm (mặc định 10 tháng)">{num('price_year', p.price_year, 'Gõ 0 nếu miễn phí', true)}</Field>
        <Field label="Số khu vực tối đa">{num('max_regions', p.max_regions, 'Không giới hạn')}</Field>
        <Field label="Số tài khoản nhân viên tối đa">{num('max_users', p.max_users, 'Không giới hạn')}</Field>
        <Field label="Số tài khoản đối tác tối đa">{num('max_partners', p.max_partners, 'Không giới hạn')}</Field>
      </FormGrid>
      <div className="chips" role="group" aria-label={`Tính năng của gói ${p.name}`}>
        {Object.entries(F).map(([k, l]) => (
          <label key={k}>
            <input type="checkbox" name={'f_' + k} defaultChecked={p.features.includes(k) || k === 'einvoice'} disabled={k === 'einvoice'} title={k === 'einvoice' ? 'Bắt buộc ở mọi gói' : undefined} />
            {' '}{l}{k === 'einvoice' ? ' (bắt buộc)' : ''}
          </label>
        ))}
        <label><input type="checkbox" name="active" defaultChecked={!!p.active} /> Đang bán</label>
      </div>
      <div className="gap-top"><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu gói</Button></div>
    </form>
  );
}
