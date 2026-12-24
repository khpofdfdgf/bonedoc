// Tab "Khuyến mãi và voucher": CRM là nguồn voucher duy nhất. Tạo chương trình, phát voucher, kiểm tra mã.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Select, Table, Tag, Toolbar, promptBox, toast } from '../../ui/index.js';
import PointsVoucher from './PointsVoucher.jsx';

export default function Promotions({ isMgr }) {
  const ps = useApi('/api/crm/promotions');
  const vs = useApi('/api/crm/vouchers');
  const reload = () => { ps.reload(); vs.reload(); };
  const [act, busy] = useAction((fn) => fn(), { after: reload });

  const issue = async (p) => {
    const n = Number(await promptBox('Số voucher cần phát (1-500):', { value: '1', type: 'number', required: true }));
    if (!n) return;
    act(async () => {
      const r = await api('/api/crm/vouchers', 'POST', { promotion_id: p.id, count: n });
      toast(`Đã phát ${r.codes.length} voucher: ${r.codes.slice(0, 3).join(', ')}${r.codes.length > 3 ? '…' : ''}`);
    });
  };
  const toggle = (p) => act(() => api('/api/crm/promotions/' + p.id, 'PUT', { status: p.status === 'active' ? 'paused' : 'active' }));

  return (
    <>
      {isMgr && <NewPromo onDone={reload} />}
      <Card title="Chương trình" icon="receipt">
        <Async state={ps}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có chương trình khuyến mãi"
              emptyIcon="receipt"
              columns={[
                { key: 'name', label: 'Tên', render: (p) => <>{p.name}{p.auto ? <> <Tag tone="ok" title={'Mã hệ thống ' + p.auto_code}>Tự áp dụng</Tag></> : null}{p.system ? <> <Tag title={p.system === 'points' ? 'Do hệ thống tạo, cài đặt ở thẻ Đổi điểm lấy voucher' : 'Do hệ thống tạo, cài đặt ở tab Người giới thiệu'}>Hệ thống</Tag></> : null}</> },
                { key: 'value', label: 'Giảm', render: (p) => <>{p.system ? 'Theo từng voucher' : p.tiers?.length ? 'Theo bậc' : p.kind === 'percent' ? p.value + '%' : money(p.value)}{p.max_discount ? ` (tối đa ${money(p.max_discount)})` : ''}</> },
                { key: 'cond', label: 'Điều kiện', render: (p) => <small>{condText(p)}</small> },
                { key: 'start_date', label: 'Hiệu lực', render: (p) => `${p.start_date ?? ''} ${p.end_date ? '→ ' + p.end_date : ''}` },
                { key: 'vouchers', label: 'Voucher', num: true },
                { key: 'uses', label: 'Lượt dùng', num: true },
                { key: 'discount_total', label: 'Tiền giảm', num: true, render: (p) => money(p.discount_total) },
                { key: 'revenue_after_discount', label: 'Doanh thu sau giảm', num: true, render: (p) => money(p.revenue_after_discount) },
                { key: 'status', label: 'Trạng thái', render: (p) => <Tag tone={p.status === 'active' ? 'ok' : 'warn'}>{p.status === 'active' ? 'Đang chạy' : 'Tạm dừng'}</Tag> },
                {
                  key: 'act', label: '',
                  render: (p) => isMgr && !p.system && (
                    <span className="inline">
                      <Button variant="ghost" icon="plus" onClick={() => issue(p)} disabled={busy}>Phát voucher</Button>
                      <Button variant="ghost" onClick={() => toggle(p)} disabled={busy}>{p.status === 'active' ? 'Tạm dừng' : 'Kích hoạt'}</Button>
                    </span>
                  ),
                },
              ]}
            />
          )}
        </Async>
      </Card>
      <PointsVoucher isMgr={isMgr} />
      <CheckVoucher />
      <Card title="Voucher gần đây" icon="receipt">
        <Async state={vs}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có voucher"
              emptyIcon="receipt"
              columns={[
                { key: 'code', label: 'Mã', render: (v) => <code>{v.code}</code> },
                { key: 'promotion_name', label: 'Chương trình' },
                { key: 'expires_at', label: 'Hạn', render: (v) => (v.expires_at || '').slice(0, 10) },
                { key: 'used', label: 'Đã dùng / tối đa', num: true, render: (v) => `${v.used_count} / ${v.max_uses}` },
                { key: 'source', label: 'Nguồn', render: (v) => ({ birthday: 'Sinh nhật', auto: 'Tự áp dụng', referral: 'Thưởng giới thiệu', points: 'Đổi điểm' })[v.source] || 'Thủ công' },
              ]}
            />
          )}
        </Async>
      </Card>
    </>
  );
}

// Nhóm "Áp dụng cho" (khớp SCOPE_CATS ở modules/crm/ext.js)
const CATS = [['exam', 'Khám'], ['lab', 'Xét nghiệm'], ['imaging', 'Chẩn đoán hình ảnh'], ['procedure', 'Thủ thuật'], ['package', 'Gói khám'], ['drug', 'Thuốc']];

function NewPromo({ onDone }) {
  const [err, setErr] = useState({});
  const [create, saving] = useAction(async (o) => {
    try { return await api('/api/crm/promotions', 'POST', o); } catch (x) { setErr({ [x.field || 'value']: x.message }); throw x; }
  }, { ok: 'Đã tạo chương trình', after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    setErr({});
    const f = e.currentTarget, raw = formData(f);
    const o = Object.fromEntries(Object.entries(raw).filter(([k, v]) => v !== '' && v != null && !k.startsWith('cat_') && !['codes', 'tiers', 'auto', 'new_patient_only'].includes(k)));
    for (const k of ['value', 'min_amount', 'max_discount', 'per_patient_max']) if (o[k] != null) o[k] = Number(o[k]);
    const cats = CATS.map(([k]) => k).filter((k) => raw['cat_' + k]);
    if (cats.length || String(raw.codes || '').trim()) o.scope = { categories: cats, codes: raw.codes || '' };
    if (String(raw.tiers || '').trim()) o.tiers = raw.tiers;
    o.auto = !!raw.auto; o.new_patient_only = !!raw.new_patient_only;
    if (await create(o)) f.reset();
  };
  return (
    <Card title="Tạo chương trình khuyến mãi" icon="percent">
      <form onSubmit={submit} data-form="promo">
        <FormGrid>
          <Field label="Tên"><input name="name" required /></Field>
          <Field label="Loại giảm"><Select name="kind" options={[['percent', 'Phần trăm'], ['amount', 'Số tiền']]} /></Field>
          <Field label="Mức giảm (% hoặc đ)" hint="Có bậc bên dưới thì để trống" error={err.value}><input name="value" type="number" min="1" /></Field>
          <Field label="Đơn tối thiểu (đ)"><input name="min_amount" type="number" min="0" /></Field>
          <Field label="Giảm tối đa (đ)"><input name="max_discount" type="number" min="1" /></Field>
          <Field label="Từ ngày"><input name="start_date" type="date" /></Field>
          <Field label="Đến ngày"><input name="end_date" type="date" /></Field>
        </FormGrid>
        <h4>Điều kiện</h4>
        <div className="chips" role="group" aria-label="Áp dụng cho nhóm">
          <span className="muted">Áp dụng cho nhóm (để trống = mọi khoản):</span>
          {CATS.map(([k, l]) => <label key={k}><input type="checkbox" name={'cat_' + k} /> {l}</label>)}
        </div>
        <FormGrid>
          <Field label="Hoặc dịch vụ / gói cụ thể (mã)" hint="Cách nhau dấu phẩy, vd. GK01, GOIRANG" error={err.scope}><input name="codes" /></Field>
          <Field label="Mua bao nhiêu giảm bấy nhiêu" hint="Từ số tiền:mức giảm, vd. 5000000:5, 10000000:10" error={err.tiers}><input name="tiers" placeholder="5000000:5, 10000000:10" /></Field>
          <Field label="Mỗi khách dùng tối đa (lần)"><input name="per_patient_max" type="number" min="1" max="1000" /></Field>
        </FormGrid>
        <div className="chips">
          <label><input type="checkbox" name="new_patient_only" /> Chỉ khách mới (chưa từng thanh toán)</label>
          <label><input type="checkbox" name="auto" /> Tự áp dụng (không cần phát mã, thu ngân thấy gợi ý)</label>
        </div>
        <div className="gap-top"><Button variant="pri" type="submit" icon="plus" busy={saving}>Tạo chương trình</Button></div>
      </form>
    </Card>
  );
}

// Tóm tắt điều kiện một chương trình
const condText = (p) => [
  p.scope_label && p.scope_label !== 'mọi khoản' ? 'Áp dụng: ' + p.scope_label : null,
  p.tiers?.length ? 'Bậc: ' + p.tiers.map((t) => `từ ${money(t.min)} giảm ${p.kind === 'percent' ? t.value + '%' : money(t.value)}`).join('; ') : null,
  p.min_amount ? 'Tối thiểu ' + money(p.min_amount) : null,
  p.per_patient_max ? `Mỗi khách ${p.per_patient_max} lần` : null,
  p.new_patient_only ? 'Chỉ khách mới' : null,
].filter(Boolean).join(' · ') || 'Không';

function CheckVoucher() {
  const [res, setRes] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    const o = formData(e.currentTarget);
    try {
      const r = await api('/api/crm/vouchers/validate', 'POST', { code: o.code, amount: o.amount }, { quiet: true });
      setRes({ ok: true, text: `${r.label}. Còn phải thu ${money(r.final_amount)}` });
    } catch (err) { setRes({ ok: false, text: err.message }); }
  };
  return (
    <Card title="Kiểm tra voucher" icon="search">
      <form className="toolbar" onSubmit={submit}>
        <Field label="Mã voucher"><input name="code" required /></Field>
        <Field label="Số tiền hóa đơn (đ)"><input name="amount" type="number" min="1" required /></Field>
        <Button variant="pri" type="submit" icon="search">Kiểm tra</Button>
      </form>
      {res && <p><Tag tone={res.ok ? 'ok' : 'bad'}>{res.text}</Tag></p>}
    </Card>
  );
}
