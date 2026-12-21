// Tab "Khuyến mãi và voucher": CRM là nguồn voucher duy nhất. Tạo chương trình, phát voucher, kiểm tra mã.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Select, Table, Tag, Toolbar, promptBox, toast } from '../../ui/index.js';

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
                { key: 'name', label: 'Tên' },
                { key: 'value', label: 'Giảm', render: (p) => <>{p.kind === 'percent' ? p.value + '%' : money(p.value)}{p.max_discount ? ` (tối đa ${money(p.max_discount)})` : ''}</> },
                { key: 'start_date', label: 'Hiệu lực', render: (p) => `${p.start_date ?? ''} ${p.end_date ? '→ ' + p.end_date : ''}` },
                { key: 'vouchers', label: 'Voucher', num: true },
                { key: 'uses', label: 'Lượt dùng', num: true },
                { key: 'discount_total', label: 'Tiền giảm', num: true, render: (p) => money(p.discount_total) },
                { key: 'revenue_after_discount', label: 'Doanh thu sau giảm', num: true, render: (p) => money(p.revenue_after_discount) },
                { key: 'status', label: 'Trạng thái', render: (p) => <Tag tone={p.status === 'active' ? 'ok' : 'warn'}>{p.status === 'active' ? 'Đang chạy' : 'Tạm dừng'}</Tag> },
                {
                  key: 'act', label: '',
                  render: (p) => isMgr && (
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
                { key: 'source', label: 'Nguồn', render: (v) => (v.source === 'birthday' ? 'Sinh nhật' : 'Thủ công') },
              ]}
            />
          )}
        </Async>
      </Card>
    </>
  );
}

function NewPromo({ onDone }) {
  const [create, saving] = useAction((o) => api('/api/crm/promotions', 'POST', o), { ok: 'Đã tạo chương trình', after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = Object.fromEntries(Object.entries(formData(f)).filter(([, v]) => v !== '' && v != null));
    if (await create(o)) f.reset();
  };
  return (
    <Card title="Tạo chương trình khuyến mãi" icon="percent">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Tên"><input name="name" required /></Field>
          <Field label="Loại giảm"><Select name="kind" options={[['percent', 'Phần trăm'], ['amount', 'Số tiền']]} /></Field>
          <Field label="Mức giảm (% hoặc đ)"><input name="value" type="number" min="1" required /></Field>
          <Field label="Đơn tối thiểu (đ)"><input name="min_amount" type="number" min="0" /></Field>
          <Field label="Giảm tối đa (đ)"><input name="max_discount" type="number" min="1" /></Field>
          <Field label="Từ ngày"><input name="start_date" type="date" /></Field>
          <Field label="Đến ngày"><input name="end_date" type="date" /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={saving}>Tạo chương trình</Button></div>
        </FormGrid>
      </form>
    </Card>
  );
}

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
