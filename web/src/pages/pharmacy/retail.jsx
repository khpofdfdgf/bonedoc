// Các thẻ của trang Bán lẻ & trả thuốc (ph_retail): bán lẻ, trả thuốc về kho, chờ hủy, doanh thu quầy.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { date, money, qs, today } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../../ui/index.js';
import { CONTROLLED, useAll } from './common.jsx';

// ---------- Bán lẻ
export function SaleTab({ cart, setCart, isMgr }) {
  const st = useAll(['/api/ph/drugs?active=1&context=sale', '/api/ph/availability', '/api/ph/dispense/queue', '/api/ph/config']);
  return (
    <Async state={st}>
      {([drugs, avail, queue, cfg]) => <SaleBody drugs={drugs} avail={avail} queue={queue} cfg={cfg} cart={cart} setCart={setCart} isMgr={isMgr} reload={st.reload} />}
    </Async>
  );
}

function SaleBody({ drugs, avail, queue, cfg, cart, setCart, isMgr, reload }) {
  const [search, setSearch] = useState('');
  const [pick, setPick] = useState('');
  const av = new Map(avail.map((a) => [a.drug_id, a.available]));
  const byId = new Map(drugs.map((d) => [d.id, d]));
  const sellable = drugs.filter((d) => !CONTROLLED.includes(d.control_class));
  const lineTotal = (l) => Math.round((Number(l.qty) || 0) * byId.get(l.drug_id).sale_price);
  const sub = cart.reduce((s, l) => s + lineTotal(l), 0);

  const addDrug = (id) => setCart((c) => (c.some((x) => x.drug_id === id) ? c.map((x) => (x.drug_id === id ? { ...x, qty: String((Number(x.qty) || 0) + 1) } : x)) : [...c, { drug_id: id, qty: '1' }]));
  const addPicked = () => { if (!pick) return; addDrug(Number(pick)); setPick(''); };
  const searchKey = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = search.trim();
    if (!v) return;
    const r = (await api('/api/ph/drugs?active=1&context=sale&search=' + encodeURIComponent(v)))[0];
    if (!r) { toast('Không tìm thấy', true); return; }
    if (!byId.has(r.id)) { toast('Không tìm thấy', true); return; }
    addDrug(r.id);
    setSearch('');
  };
  const setQty = (id, v) => setCart((c) => c.map((x) => (x.drug_id === id ? { ...x, qty: v } : x)));

  const [sell, selling] = useAction(async (body) => api('/api/ph/sales', 'POST', body), {
    ok: (r) => `Đã bán ${r.code}: ${money(r.total)}`,
    after: () => { setCart([]); reload(); },
  });
  const submit = (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    const body = { items: cart.map((l) => ({ drug_id: l.drug_id, qty: Number(l.qty) || 0 })).filter((l) => l.qty > 0), customer_name: f.customer_name || undefined, payment_method: f.payment_method };
    if (f.prescription_id) body.prescription_id = Number(f.prescription_id);
    if (f.discount_pct) { body.discount_pct = f.discount_pct; body.discount_reason = f.discount_reason; }
    if (f.ap_user) body.approver = { username: f.ap_user, password: f.ap_pass };
    sell(body);
  };

  const columns = [
    { key: 'name', label: 'Thuốc', render: (l) => { const d = byId.get(l.drug_id); return <>{d.name} {d.rx_required ? <Tag tone="warn">Kê đơn</Tag> : null}</>; } },
    { key: 'price', label: 'Đơn giá', num: true, render: (l) => money(byId.get(l.drug_id).sale_price) },
    { key: 'qty', label: 'Số lượng', num: true, render: (l) => (
      <>
        <input type="number" step="any" min="0" size={5} value={l.qty} aria-label="Số lượng" onChange={(e) => setQty(l.drug_id, e.target.value)} /> {byId.get(l.drug_id).unit}
      </>
    ) },
    { key: 'amount', label: 'Thành tiền', num: true, render: (l) => money(lineTotal(l)) },
    { key: 'rm', label: '', render: (l) => <Button variant="ghost" iconOnly icon="trash" title="Bỏ dòng" onClick={() => setCart((c) => c.filter((x) => x.drug_id !== l.drug_id))} /> },
  ];

  return (
    <>
      <Card title="Chọn hàng">
        <Toolbar>
          <input className="grow" placeholder="Tìm theo tên, hoạt chất hoặc quét mã vạch" aria-label="Tìm thuốc" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={searchKey} />
          <Select aria-label="Chọn thuốc / vật tư" value={pick} onChange={(e) => setPick(e.target.value)} placeholder="Chọn thuốc / vật tư"
            options={sellable.map((d) => [d.id, `${d.name}${d.rx_required ? ' (kê đơn)' : ''} · còn ${av.get(d.id) ?? 0} ${d.unit} · ${money(d.sale_price)}`])} />
          <Button icon="plus" onClick={addPicked}>Thêm</Button>
        </Toolbar>
        <p className="muted">Thuốc kê đơn cần chọn đơn thuốc đính kèm. Thuốc kiểm soát đặc biệt chỉ phát theo đơn ở mục Phát thuốc.</p>
      </Card>
      <form className="card" onSubmit={submit}>
        <h3>Hóa đơn bán lẻ</h3>
        <Table rows={cart} rowKey="drug_id" columns={columns} empty={<Empty text="Chưa chọn hàng" icon="package" />} />
        <FormGrid style={{ marginTop: 10 }}>
          <Field label="Khách hàng"><input name="customer_name" /></Field>
          <Field label="Đơn thuốc đính kèm">
            <Select name="prescription_id" placeholder="Không có đơn" options={queue.map((p) => [p.id, `${p.code} - ${p.patient_name}`])} />
          </Field>
          <Field label="Giảm giá (%)"><input name="discount_pct" type="number" min="0" max="100" step="any" placeholder={`Quá ${cfg.retail_discount_pct}% cần quản lý duyệt`} /></Field>
          <Field label="Lý do giảm giá"><input name="discount_reason" /></Field>
          <Field label="Thanh toán"><Select name="payment_method" options={{ cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ' }} /></Field>
          {!isMgr && (
            <>
              <Field label="Quản lý duyệt (tài khoản)"><input name="ap_user" autoComplete="off" /></Field>
              <Field label="Mật khẩu quản lý"><input name="ap_pass" type="password" autoComplete="off" /></Field>
            </>
          )}
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}>
          <span className="grow"><b>Tạm tính: {money(sub)}</b></span>
          <Button variant="pri" type="submit" icon="receipt" busy={selling} disabled={!cart.length}>Thu tiền và xuất kho</Button>
        </Toolbar>
      </form>
    </>
  );
}

// ---------- Trả thuốc về kho
export function ReturnTab() {
  const st = useAll(['/api/ph/sales', '/api/ph/dispenses', '/api/ph/returns']);
  return (
    <Async state={st}>
      {([sales, disp, rets]) => {
        const docs = [
          ...sales.map((d) => ({ kind: 'sale', d, rows: d.items.filter((i) => i.returnable > 0) })),
          ...disp.map((d) => ({ kind: 'dispense', d, rows: d.items })),
        ].filter((x) => x.rows.length);
        return (
          <>
            <p className="muted">Phiếu trả phải tham chiếu phiếu xuất/hóa đơn gốc. Chỉ nhập lại đúng lô gốc khi còn nguyên bao bì, chưa hết hạn và lô không bị khóa; ngược lại chuyển sang "Chờ hủy".</p>
            {docs.map((x) => <ReturnDoc key={`${x.kind}:${x.d.id}`} kind={x.kind} d={x.d} rows={x.rows} onDone={st.reload} />)}
            {!sales.length && !disp.length && <Card><Empty text="Chưa có chứng từ để trả" icon="receipt" /></Card>}
            <Card title="Phiếu trả đã lập">
              <Table rows={rets} empty={<Empty text="Chưa có phiếu trả" icon="receipt" />} columns={[
                { key: 'code', label: 'Số phiếu' },
                { key: 'at', label: 'Thời điểm', render: (r) => date(r.at) },
                { key: 'reason', label: 'Lý do' },
                { key: 'items', label: 'Thuốc', render: (r) => r.items.map((i) => (
                  <div key={i.id ?? `${i.drug_name}-${i.qty}`}>{i.drug_name} × {i.qty} <Tag tone={i.disposition === 'restock' ? 'ok' : 'warn'}>{i.disposition === 'restock' ? 'Nhập lại kho' : 'Chờ hủy'}</Tag></div>
                )) },
                { key: 'refund', label: 'Hoàn tiền', num: true, render: (r) => money(r.refund) },
              ]} />
            </Card>
          </>
        );
      }}
    </Async>
  );
}

function ReturnDoc({ kind, d, rows, onDone }) {
  const [make, busy] = useAction(async (body) => api('/api/ph/returns', 'POST', body), { ok: (r) => `Đã lập ${r.code}, hoàn ${money(r.refund)}`, after: onDone });
  const submit = (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    const items = rows.filter((i) => Number(f['q_' + i.id]) > 0).map((i) => ({ item_id: i.id, qty: Number(f['q_' + i.id]), condition: f['c_' + i.id] }));
    if (!items.length) { toast('Nhập số lượng trả', true); return; }
    make({ [kind === 'sale' ? 'sale_id' : 'dispense_id']: d.id, reason: f.reason, items });
  };
  return (
    <form className="card" onSubmit={submit}>
      <Toolbar>
        <h3 className="grow" style={{ margin: 0 }}>{d.code} <span className="muted">{date(d.at)}</span></h3>
        <Tag>{kind === 'sale' ? 'Bán lẻ' : 'Phát theo đơn'}</Tag>
      </Toolbar>
      <Table rows={rows} columns={[
        { key: 'drug_name', label: 'Thuốc' },
        { key: 'batch_no', label: 'Lô' },
        { key: 'qty', label: 'Đã xuất', num: true },
        { key: 'ret', label: 'Trả', num: true, render: (i) => <input name={'q_' + i.id} type="number" min="0" step="any" max={i.qty} size={5} aria-label={`Số lượng trả ${i.drug_name}`} /> },
        { key: 'cond', label: 'Tình trạng', render: (i) => <Select name={'c_' + i.id} aria-label={`Tình trạng ${i.drug_name}`} options={{ intact: 'Còn nguyên bao bì', opened: 'Đã mở', damaged: 'Hư hỏng' }} /> },
      ]} />
      <Toolbar style={{ marginTop: 8 }}>
        <input name="reason" placeholder="Lý do trả" className="grow" aria-label="Lý do trả" />
        <Button variant="pri" type="submit" icon="refresh" busy={busy}>Lập phiếu trả</Button>
      </Toolbar>
    </form>
  );
}

// ---------- Chờ hủy
export function PendingTab({ isMgr }) {
  const st = useApi('/api/ph/returns/pending-destroy');
  const [destroy, busy] = useAction(async (id) => api(`/api/ph/returns/items/${id}/destroy`, 'POST', {}), { ok: 'Đã xác nhận hủy', after: st.reload });
  return (
    <Async state={st}>
      {(rows) => (
        <Card title="Thuốc trả về chờ hủy">
          <p className="muted">Không tính vào tồn khả dụng. Quản lý xác nhận sau khi hủy thực tế.</p>
          <Table rows={rows} empty={<Empty text="Không có hàng chờ hủy" icon="check" />} columns={[
            { key: 'return_code', label: 'Phiếu trả' },
            { key: 'drug_name', label: 'Thuốc' },
            { key: 'batch_no', label: 'Lô' },
            { key: 'expiry_date', label: 'Hạn' },
            { key: 'qty', label: 'Số lượng', num: true, render: (x) => `${x.qty} ${x.unit}` },
            { key: 'reason', label: 'Lý do' },
            { key: 'act', label: '', render: (x) => (isMgr ? <Button icon="check" busy={busy} onClick={() => destroy(x.id)}>Xác nhận đã hủy</Button> : null) },
          ]} />
        </Card>
      )}
    </Async>
  );
}

// ---------- Doanh thu quầy
export function RevenueTab() {
  const [range, setRange] = useState({ from: today().slice(0, 8) + '01', to: today() });
  const q = qs(range);
  const st = useApi('/api/ph/reports/retail' + q);
  const apply = (e) => { e.preventDefault(); const f = formData(e.currentTarget); if (f.from && f.to) setRange({ from: f.from, to: f.to }); };
  return (
    <>
      <form className="toolbar" onSubmit={apply}>
        <Field label="Từ ngày"><input name="from" type="date" defaultValue={range.from} required /></Field>
        <Field label="Đến ngày"><input name="to" type="date" defaultValue={range.to} required /></Field>
        <Button variant="pri" type="submit" icon="search">Xem</Button>
        <a href={`/api/ph/reports/retail${qs({ ...range, format: 'csv' })}`} download><button type="button"><Icon name="download" size={16} /> Xuất Excel (CSV)</button></a>
      </form>
      <Async state={st}>
        {(r) => (
          <>
            <Stats>
              <Stat label="Số hóa đơn" value={r.invoices} />
              <Stat label="Doanh thu thuần" value={money(r.net_revenue)} />
              <Stat label="Giảm giá" value={money(r.discount)} />
              <Stat label="Hoàn trả" value={money(r.refunds)} />
            </Stats>
            <Card title="Theo ngày (tách khỏi doanh thu khám)">
              <Table rows={r.by_day} rowKey="day" empty={<Empty text="Chưa có hóa đơn trong kỳ" icon="chart" />} columns={[
                { key: 'day', label: 'Ngày' },
                { key: 'n', label: 'Hóa đơn', num: true },
                { key: 'revenue', label: 'Doanh thu', num: true, render: (x) => money(x.revenue) },
              ]} />
            </Card>
          </>
        )}
      </Async>
    </>
  );
}
