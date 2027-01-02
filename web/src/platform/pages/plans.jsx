// Gói cước: tạo gói mới, sửa giá, giới hạn, tính năng. Hóa đơn điện tử bắt buộc ở mọi gói (máy chủ cũng chặn).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, FormGrid, Field, Icon, Muted, Tag } from '../../ui/index.js';
import { usePlatform } from '../ctx.js';

const BLANK = { code: '', name: '', price_month: null, price_year: null, max_regions: null, max_users: null, max_partners: null, max_kiosk_code_kb: 1024, features: ['einvoice'], active: 1 };

export default function Plans() {
  const plans = useApi('/api/platform/plans');
  const [n, setN] = useState(0);   // dựng lại form "Thêm gói" (xóa các ô) sau khi tạo
  return (
    <>
      <Muted>Giá theo ₫. Để trống giới hạn = không giới hạn. Thay đổi giá chỉ áp dụng cho hóa đơn lập sau.</Muted>
      <PlanForm key={'new' + n} p={BLANK} isNew onDone={() => { setN((x) => x + 1); plans.reload(); }} />
      <Async state={plans}>{(list) => list.map((p) => <PlanForm key={p.code} p={p} />)}</Async>
    </>
  );
}

// Ô giá bắt buộc (để trống không được thành 0 ₫); ô giới hạn để trống = không giới hạn.
const num = (name, v, ph = '', required = false) => <input name={name} type="number" min="0" step="1" defaultValue={v == null ? '' : v} placeholder={ph} required={required} />;

// isNew: form "Thêm gói cước" (có ô Mã gói, gọi POST); không có lớp plan-card để không lẫn với các gói đã có.
function PlanForm({ p, isNew = false, onDone }) {
  const F = usePlatform().meta.features;
  const [save, busy] = useAction(async (e) => {
    const o = formData(e.currentTarget);
    const body = { features: ['einvoice'] };
    for (const k of ['name', 'price_month', 'price_year', 'max_regions', 'max_users', 'max_partners', 'max_kiosk_code_kb', 'active']) body[k] = o[k];
    for (const k of Object.keys(F)) if (k !== 'einvoice' && o['f_' + k]) body.features.push(k);
    if (isNew) return api('/api/platform/plans', 'POST', { ...body, code: String(o.code || '').trim().toLowerCase() });
    return api('/api/platform/plans/' + encodeURIComponent(p.code), 'PUT', body);
  }, { ok: isNew ? (r) => `Đã tạo gói ${r?.name || ''}` : 'Đã lưu gói', after: isNew ? onDone : undefined });
  const label = isNew ? 'gói mới' : p.name;
  return (
    <form className={isNew ? 'card' : 'card plan-card'} id={isNew ? 'new-plan' : undefined} data-code={isNew ? undefined : p.code} onSubmit={(e) => { e.preventDefault(); save(e); }}>
      <h3><Icon name={isNew ? 'plus' : 'package'} /> {isNew ? 'Thêm gói cước' : p.name}{!isNew && <> <Tag>{p.code}</Tag></>}{!isNew && !p.active && <> <Tag tone="bad">Ngừng bán</Tag></>}</h3>
      <FormGrid>
        {isNew && (
          <Field label="Mã gói" hint="Chữ thường không dấu, số, - hoặc _. Không đổi được sau khi tạo.">
            <input name="code" required maxLength={20} pattern="[a-z0-9][a-z0-9_\-]{1,19}" placeholder="vd. vang" autoComplete="off" />
          </Field>
        )}
        <Field label="Tên gói"><input name="name" defaultValue={p.name} required={isNew} maxLength={80} /></Field>
        <Field label="Giá / tháng">{num('price_month', p.price_month, 'Gõ 0 nếu miễn phí', true)}</Field>
        <Field label="Giá / năm (mặc định 10 tháng)">{num('price_year', p.price_year, 'Gõ 0 nếu miễn phí', true)}</Field>
        <Field label="Số khu vực tối đa">{num('max_regions', p.max_regions, 'Không giới hạn')}</Field>
        <Field label="Số tài khoản nhân viên tối đa">{num('max_users', p.max_users, 'Không giới hạn')}</Field>
        <Field label="Số tài khoản đối tác tối đa">{num('max_partners', p.max_partners, 'Không giới hạn')}</Field>
        <Field label="Dung lượng mã nguồn Kiosk tối đa (KB)" hint="Để trống = không giới hạn (trần an toàn 16.384 KB).">{num('max_kiosk_code_kb', p.max_kiosk_code_kb, 'Không giới hạn')}</Field>
      </FormGrid>
      <div className="chips" role="group" aria-label={`Tính năng của ${label}`}>
        {Object.entries(F).map(([k, l]) => (
          <label key={k}>
            <input type="checkbox" name={'f_' + k} defaultChecked={p.features.includes(k) || k === 'einvoice'} disabled={k === 'einvoice'} title={k === 'einvoice' ? 'Bắt buộc ở mọi gói' : undefined} />
            {' '}{l}{k === 'einvoice' ? ' (bắt buộc)' : ''}
          </label>
        ))}
        <label><input type="checkbox" name="active" defaultChecked={!!p.active} /> Đang bán</label>
      </div>
      <div className="gap-top"><Button variant="pri" type="submit" icon={isNew ? 'plus' : 'save'} busy={busy}>{isNew ? 'Tạo gói' : 'Lưu gói'}</Button></div>
    </form>
  );
}
