// Nhà cung cấp: tab Nhà cung cấp, Bảng giá NCC, Trả hàng NCC.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { date, money, today } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Table, Tag, Toolbar, toast } from '../../ui/index.js';
import { StatusTag, TabNote, compact, useMulti } from './common.jsx';

// ---------- Nhà cung cấp
export function SupplierTab({ canWh }) {
  const st = useApi('/api/ph/suppliers');
  const [create, saving] = useAction(async (body) => api('/api/ph/suppliers', 'POST', body), { after: st.reload });
  const [toggle] = useAction(async (s) => api('/api/ph/suppliers/' + s.id, 'PUT', { active: s.active ? 0 : 1 }), { after: st.reload });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (await create(compact(formData(form)))) form.reset();
  };
  return (
    <>
      <form className="card" onSubmit={submit}>
        <h3>Thêm nhà cung cấp</h3>
        <FormGrid>
          <Field label="Tên"><input name="name" required /></Field>
          <Field label="Mã số thuế"><input name="tax_code" /></Field>
          <Field label="Người liên hệ"><input name="contact" /></Field>
          <Field label="Điện thoại"><input name="phone" /></Field>
          <Field label="Số ngày nợ"><input name="payment_days" type="number" min="0" defaultValue={30} /></Field>
          <Field label="Giấy phép KD dược / GDP"><input name="license_no" /></Field>
          <Field label="Hạn giấy phép"><input name="license_expiry" type="date" /></Field>
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="plus" busy={saving}>Thêm</Button></Toolbar>
      </form>
      <Card title="Danh sách nhà cung cấp">
        <Async state={st}>{(rows) => <SupplierList rows={rows} canWh={canWh} toggle={toggle} />}</Async>
      </Card>
    </>
  );
}

function SupplierList({ rows, canWh, toggle }) {
  const t = today();
  const perf = useMulti(canWh ? rows.map((s) => `/api/ph/suppliers/${s.id}/performance`) : []);
  const pOf = (i) => (perf.data ? perf.data[i] : null);
  const idx = new Map(rows.map((s, i) => [s.id, i]));
  return (
    <Table rows={rows} empty="Chưa có nhà cung cấp" emptyIcon="truck" columns={[
      { key: 'code', label: 'Mã' },
      { key: 'name', label: 'Tên' },
      { key: 'tax_code', label: 'MST' },
      { key: 'payment_days', label: 'Ngày nợ', num: true },
      { key: 'license', label: 'Giấy phép', render: (s) => <>{s.license_no} <Tag tone={!s.license_expiry || s.license_expiry < t ? 'bad' : 'ok'}>{s.license_expiry || 'chưa khai báo'}</Tag></> },
      { key: 'ontime', label: 'Giao đúng hạn', num: true, render: (s) => { const p = pOf(idx.get(s.id)); return !p || p.on_time_rate === null ? '—' : p.on_time_rate + '%'; } },
      { key: 'ret', label: 'Tỷ lệ trả hàng', num: true, render: (s) => { const p = pOf(idx.get(s.id)); return p ? p.return_rate + '%' : '—'; } },
      { key: 'active', label: 'Trạng thái', render: (s) => <Tag tone={s.active ? 'ok' : 'bad'}>{s.active ? 'Hợp tác' : 'Ngừng'}</Tag> },
      { key: 'act', label: '', render: (s) => <Button variant="ghost" onClick={() => toggle(s)}>{s.active ? 'Ngừng hợp tác' : 'Hợp tác lại'}</Button> },
    ]} />
  );
}

// ---------- Bảng giá theo NCC
export function PriceTab() {
  const st = useMulti(['/api/ph/suppliers', '/api/ph/drugs?active=1']);
  return <Async state={st}>{([sups, drugs]) => <PriceBody sups={sups} drugs={drugs} />}</Async>;
}

function PriceBody({ sups, drugs }) {
  const [sel, setSel] = useState(sups[0]?.id ?? null);
  const [cmp, setCmp] = useState('');
  const data = useApi(sel ? `/api/ph/suppliers/${sel}/prices` : null);
  const sugg = useApi(cmp ? '/api/ph/suppliers/suggest?drug_id=' + cmp : null);
  const [save, saving] = useAction(async (body) => api(`/api/ph/suppliers/${sel}/prices`, 'POST', body), { ok: 'Đã lưu giá', after: data.reload });
  const submit = (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    save({ drug_id: Number(f.drug_id), price: f.price, effective_at: f.effective_at || undefined });
  };
  return (
    <>
      <Toolbar>
        <Field label="Nhà cung cấp"><Select value={sel ?? ''} onChange={(e) => setSel(Number(e.target.value))} options={sups.map((s) => [s.id, s.name])} /></Field>
        <Field label="So sánh giá theo thuốc"><Select value={cmp} onChange={(e) => setCmp(e.target.value)} placeholder="Chọn thuốc" options={drugs.map((d) => [d.id, d.name])} /></Field>
      </Toolbar>
      {cmp && (
        <Card title="Gợi ý nhà cung cấp (giá thấp nhất trước)">
          <Async state={sugg}>
            {(r) => (
              <Table rows={r} rowKey={(x, i) => x.id ?? x.supplier_id ?? i} empty={<Empty text="Chưa có NCC nào báo giá thuốc này" icon="info" />} columns={[
                { key: 'name', label: 'NCC', render: (x) => <>{x.name} {r[0] === x ? <Tag tone="ok">Rẻ nhất</Tag> : null}</> },
                { key: 'price', label: 'Giá', num: true, render: (x) => money(x.price) },
                { key: 'lic', label: 'Giấy phép', render: (x) => <Tag tone={x.license_ok ? 'ok' : 'bad'}>{x.license_ok ? 'Còn hạn' : 'Hết hạn'}</Tag> },
              ]} />
            )}
          </Async>
        </Card>
      )}
      {sel && (
        <form className="card" onSubmit={submit}>
          <h3>Giá thỏa thuận mới</h3>
          <FormGrid>
            <Field label="Thuốc / vật tư"><Select name="drug_id" options={drugs.map((d) => [d.id, d.name])} /></Field>
            <Field label="Giá (₫)"><input name="price" type="number" min="0" required /></Field>
            <Field label="Hiệu lực từ"><input name="effective_at" type="date" defaultValue={today()} /></Field>
          </FormGrid>
          <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu giá</Button></Toolbar>
        </form>
      )}
      <Async state={data}>
        {(d) => (
          <>
            <Card title="Giá hiện hành">
              <Table rows={d.current} rowKey={(x, i) => x.drug_id ?? i} empty="Chưa có giá thỏa thuận" emptyIcon="banknote" columns={[
                { key: 'drug_name', label: 'Thuốc' },
                { key: 'price', label: 'Giá', num: true, render: (x) => money(x.price) },
                { key: 'effective_at', label: 'Hiệu lực từ' },
              ]} />
            </Card>
            <Card title="Lịch sử giá">
              <Table rows={d.history} rowKey={(x, i) => x.id ?? i} empty="Chưa có lịch sử" emptyIcon="list-ordered" columns={[
                { key: 'changed_at', label: 'Thời điểm', render: (x) => date(x.changed_at) },
                { key: 'changed_by_name', label: 'Người sửa' },
                { key: 'drug_name', label: 'Thuốc' },
                { key: 'price', label: 'Giá', num: true, render: (x) => money(x.price) },
              ]} />
            </Card>
          </>
        )}
      </Async>
    </>
  );
}

// ---------- Trả hàng NCC
const SR_SS = { waiting: 'Chờ NCC xác nhận', exchanged: 'Đã đổi hàng', refunded: 'Đã hoàn tiền' };
const SR_ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'] };

export function ReturnTab({ isMgr }) {
  const st = useMulti(['/api/ph/supplier-returns', '/api/ph/receipts']);
  const [rid, setRid] = useState('');
  const receipt = useApi(rid ? '/api/ph/receipts/' + rid : null);
  const [create, saving] = useAction(async (body) => api('/api/ph/supplier-returns', 'POST', body), { ok: 'Đã lập phiếu trả', after: st.reload });
  const [approve] = useAction(async (id) => api(`/api/ph/supplier-returns/${id}/approve`, 'POST', {}), { ok: 'Đã duyệt, công nợ đã giảm', after: st.reload });
  const [reject] = useAction(async (id) => api(`/api/ph/supplier-returns/${id}/reject`, 'POST', {}), { after: st.reload });
  const [setSs] = useAction(async (id, status) => api(`/api/ph/supplier-returns/${id}/supplier-status`, 'POST', { status }), { ok: 'Đã cập nhật' });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    if (!f.receipt_id || !f.item_id) { toast('Chọn phiếu nhập và dòng hàng', true); return; }
    if (await create({ receipt_id: Number(f.receipt_id), reason: f.reason, items: [{ receipt_item_id: Number(f.item_id), qty: f.qty }] })) { form.reset(); setRid(''); }
  };
  return (
    <Async state={st}>
      {([rows, receipts]) => (
        <>
          <form className="card" onSubmit={submit}>
            <h3>Lập phiếu trả hàng</h3>
            <FormGrid>
              <Field label="Phiếu nhập gốc">
                <Select name="receipt_id" value={rid} onChange={(e) => setRid(e.target.value)} placeholder="Chọn phiếu nhập" options={receipts.map((r) => [r.id, `${r.code} - ${r.supplier_name} (${r.received_at})`])} />
              </Field>
              <Field label="Dòng hàng">
                <Select name="item_id" options={(rid && receipt.data ? receipt.data.items : []).map((i) => [i.id, `${i.drug_name} lô ${i.batch_no} (nhập ${i.qty})`])} />
              </Field>
              <Field label="Số lượng trả"><input name="qty" type="number" step="any" min="0" required /></Field>
              <Field label="Lý do"><input name="reason" required /></Field>
            </FormGrid>
            <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lập phiếu</Button></Toolbar>
            <TabNote>Không trả quá số đã nhập và quá số tồn của lô. Quản lý (khác người lập) duyệt thì mới trừ tồn và giảm công nợ.</TabNote>
          </form>
          <Card title="Phiếu trả hàng">
            <Table rows={rows} empty="Chưa có phiếu trả hàng" emptyIcon="truck" columns={[
              { key: 'code', label: 'Số phiếu' },
              { key: 'receipt_code', label: 'Phiếu nhập' },
              { key: 'supplier_name', label: 'NCC' },
              { key: 'items', label: 'Hàng', render: (x) => x.items.map((i, n) => <div key={n}>{i.drug_name} lô {i.batch_no} × {i.qty}</div>) },
              { key: 'total', label: 'Giá trị', num: true, render: (x) => money(x.total) },
              { key: 'status', label: 'Trạng thái', render: (x) => <StatusTag map={SR_ST} v={x.status} /> },
              { key: 'ss', label: 'NCC', render: (x) => x.status === 'approved' && (
                <Select aria-label="Trạng thái NCC" defaultValue={x.supplier_status} options={SR_SS} onChange={(e) => setSs(x.id, e.target.value)} />
              ) },
              { key: 'act', label: '', render: (x) => x.status === 'pending' && isMgr && (
                <>
                  <Button variant="pri" icon="check" onClick={() => approve(x.id)}>Duyệt</Button>{' '}
                  <Button variant="danger" icon="x" onClick={() => reject(x.id)}>Từ chối</Button>
                </>
              ) },
            ]} />
          </Card>
        </>
      )}
    </Async>
  );
}
