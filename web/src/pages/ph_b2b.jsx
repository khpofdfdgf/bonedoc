// Bán buôn cho đối tác mua thuốc: đơn hàng, công nợ, bảng giá, đối tác mua, kho bán buôn (chỉ xuất từ kho bán buôn có giấy phép).
// Vai trò: dược sĩ (đóng gói), quản lý (duyệt, cấu hình), kế toán (công nợ, thanh toán). Máy chủ chặn thật theo vai trò.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date, money, today } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tabs, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import { useSession } from '../lib/session.js';

const ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], packed: ['ok', 'Đã xuất kho'], returned: ['bad', 'Hàng hoàn'], cancelled: ['bad', 'Đã hủy'], rejected: ['bad', 'Từ chối'] };
const INV = { none: 'Chưa có', pending: 'Chờ xuất hóa đơn', issued: 'Đã xuất', adjust_needed: 'Cần điều chỉnh' };
const FAC = { wholesaler: 'Cơ sở bán buôn', retail_pharmacy: 'Nhà thuốc', retail_counter: 'Quầy thuốc', medical_facility: 'Cơ sở khám chữa bệnh' };

export default function PhB2b() {
  const { hasRole } = useSession();
  const can = { approve: hasRole('manager'), pack: hasRole('pharmacist'), pay: hasRole('accountant') || hasRole('manager'), cfg: hasRole('manager') };
  const fin = hasRole('manager') || hasRole('accountant');
  const [tab, setTab] = useState('orders');
  const tabs = [
    { key: 'orders', label: 'Đơn hàng' },
    ...(fin ? [{ key: 'debt', label: 'Công nợ' }, { key: 'buyers', label: 'Đối tác mua' }] : []),
    { key: 'prices', label: 'Bảng giá' },
    { key: 'wh', label: 'Kho bán buôn' },
  ];
  return (
    <div data-page="ph_b2b">
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'orders' && <Orders can={can} />}
      {tab === 'debt' && <Debt can={can} />}
      {tab === 'buyers' && <Buyers can={can} />}
      {tab === 'prices' && <Prices can={can} />}
      {tab === 'wh' && <Warehouses can={can} />}
    </div>
  );
}

function Orders({ can }) {
  const [status, setStatus] = useState('');
  const cfg = useApi('/api/ph/b2b/config');
  const list = useApi('/api/ph/b2b/orders' + (status ? '?status=' + status : ''));
  const [detail, setDetail] = useState(null);
  const [act] = useAction(async (a, o) => {
    let body = {};
    if (a === 'reject') {
      const reason = await promptBox('Lý do từ chối:', { required: true });
      if (!reason) return undefined;
      body = { reason };
    }
    const r = await api(`/api/ph/b2b/orders/${o.id}/${a}`, 'POST', body);
    toast(a === 'pack' ? `Đã xuất kho theo lô, niêm phong ${r.seal_code}` : 'Đã cập nhật');
    return r;
  }, { after: list.reload });
  const view = async (o) => { try { setDetail(await api('/api/ph/b2b/orders/' + o.id)); } catch { /* đã báo */ } };
  const columns = [
    { key: 'code', label: 'Mã' }, { key: 'partner_name', label: 'Đối tác' },
    { key: 'created_at', label: 'Ngày đặt', render: (o) => date(o.created_at) },
    { key: 'total', label: 'Tổng', num: true, render: (o) => money(o.total) },
    { key: 'pm', label: 'Thanh toán', render: (o) => (o.payment_method === 'cod' ? 'Thu hộ' : 'Ghi nợ') },
    { key: 'status', label: 'Trạng thái', render: (o) => <Tag tone={ST[o.status]?.[0]}>{ST[o.status]?.[1] || o.status}</Tag> },
    { key: 'inv', label: 'Hóa đơn', render: (o) => `${INV[o.invoice_status] || ''}${o.invoice_no ? ' ' + o.invoice_no : ''}` },
    {
      key: 'act', label: '', className: 'actions',
      render: (o) => (
        <>
          <Button variant="ghost" iconOnly icon="eye" title="Chi tiết" onClick={() => view(o)} />
          {o.status === 'pending' && can.approve && (
            <>
              <Button icon="check" onClick={() => act('approve', o)}>Duyệt</Button>
              <Button variant="ghost" onClick={() => act('reject', o)}>Từ chối</Button>
            </>
          )}
          {o.status === 'approved' && can.pack && <Button variant="pri" icon="package" onClick={() => act('pack', o)}>Đóng gói</Button>}
          {o.status === 'packed' && o.invoice_status !== 'issued' && <Button variant="ghost" icon="invoice" onClick={() => act('invoice', o)}>Xuất hóa đơn</Button>}
        </>
      ),
    },
  ];
  return (
    <>
      {cfg.data && !cfg.data.ok && <Card><Tag tone="warn">{cfg.data.reason}</Tag></Card>}
      <Toolbar>
        <Select aria-label="Lọc trạng thái" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Mọi trạng thái" options={Object.entries(ST).map(([k, v]) => [k, v[1]])} />
        <Button icon="refresh" onClick={list.reload}>Làm mới</Button>
      </Toolbar>
      <Async state={list}>
        {(rows) => <Card title="Đơn đối tác"><Table rows={rows} columns={columns} empty={<Empty text="Chưa có đơn đối tác" icon="shopping-cart" />} /></Card>}
      </Async>
      {detail && (
        <Card title={`${detail.code} · ${detail.partner_name}`} actions={<Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={() => setDetail(null)} />}>
          <Table rows={detail.items} rowKey={(i, k) => k} columns={[
            { key: 'drug_name', label: 'Thuốc' },
            { key: 'qty', label: 'SL', num: true, render: (i) => `${i.qty} ${i.unit}` },
            { key: 'unit_price', label: 'Đơn giá', num: true, render: (i) => money(i.unit_price) },
            { key: 'discount_pct', label: 'CK %', num: true },
            { key: 'line_total', label: 'Thành tiền', num: true, render: (i) => money(i.line_total) },
          ]} />
          {detail.alloc.length > 0 && (
            <>
              <h3>Phiếu xuất theo lô</h3>
              <Table rows={detail.alloc} rowKey={(a, k) => k} columns={[
                { key: 'drug_name', label: 'Thuốc' }, { key: 'batch_no', label: 'Số lô' }, { key: 'expiry_date', label: 'Hạn dùng' }, { key: 'qty', label: 'SL', num: true },
              ]} />
            </>
          )}
          <p className="muted">
            Giao đến: {detail.address} · Hạn thanh toán: {detail.due_date || '—'}{' '}
            {detail.buyer_license_no ? `· GCN bên mua ${detail.buyer_license_no} (hạn ${detail.buyer_license_expiry}) ` : ''}
            {detail.delivery ? `· Giao hàng: ${detail.delivery.status}` : ''}
          </p>
        </Card>
      )}
    </>
  );
}

function Debt({ can }) {
  const st = useApi('/api/ph/b2b/aging');
  const [pay] = useAction(async (p) => {
    const v = Number(await promptBox(`Số tiền đối tác thanh toán (tối đa ${p.outstanding}):`, { type: 'number', required: true }));
    if (!v) return undefined;
    await api('/api/ph/b2b/payments', 'POST', { partner_id: p.partner_id, amount: v, method: 'bank' });
    toast('Đã ghi nhận thanh toán');
    return v;
  }, { after: st.reload });
  if (st.error && !st.data) return <Card><Empty text="Bạn không có quyền xem công nợ" icon="lock" /></Card>;
  return (
    <Async state={st}>
      {(ag) => (
        <>
          <Stats>
            <Stat label="Công nợ phải thu" value={money(ag.total.outstanding)} />
            <Stat label="Quá hạn" value={money(ag.total.overdue)} />
          </Stats>
          <Card title="Tuổi nợ theo đối tác">
            <Table rows={ag.partners} rowKey="partner_id" empty={<Empty text="Chưa có đối tác mua" icon="handshake" />} columns={[
              { key: 'name', label: 'Đối tác' },
              { key: 'credit_limit', label: 'Hạn mức', num: true, render: (p) => money(p.credit_limit) },
              { key: 'outstanding', label: 'Còn nợ', num: true, render: (p) => money(p.outstanding) },
              { key: 'cur', label: 'Trong hạn', num: true, render: (p) => money(p.aging.current) },
              { key: 'd1', label: '1-30 ngày', num: true, render: (p) => money(p.aging.d1_30) },
              { key: 'd31', label: '31-60', num: true, render: (p) => money(p.aging.d31_60) },
              { key: 'd61', label: '>60', num: true, render: (p) => money(p.aging.d61_plus) },
              { key: 'act', label: '', render: (p) => (can.pay && p.outstanding ? <Button icon="banknote" onClick={() => pay(p)}>Ghi nhận thanh toán</Button> : null) },
            ]} />
          </Card>
        </>
      )}
    </Async>
  );
}

function Buyers({ can }) {
  const ps = useApi('/api/ph/partners');
  const groups = useApi('/api/ph/b2b/price-groups');
  const [form, setForm] = useState(null);   // null = đóng; { p } mở (p = null: thêm mới)
  return (
    <Async state={ps}>
      {(all) => {
        const bs = all.filter((p) => p.types.includes('buyer'));
        const columns = [
          { key: 'name', label: 'Tên' },
          { key: 'ft', label: 'Loại cơ sở', render: (p) => FAC[p.facility_type] || '—' },
          { key: 'license_no', label: 'Giấy chứng nhận', render: (p) => p.license_no || '—' },
          { key: 'le', label: 'Hạn', render: (p) => <Tag tone={p.license_expiry && p.license_expiry >= today() ? 'ok' : 'bad'}>{p.license_expiry || 'chưa có'}</Tag> },
          { key: 'credit_limit', label: 'Hạn mức', num: true, render: (p) => money(p.credit_limit) },
          { key: 'payment_days', label: 'Kỳ hạn', num: true, render: (p) => `${p.payment_days} ngày` },
          { key: 'act', label: '', render: (p) => (can.cfg ? <Button variant="ghost" icon="edit" onClick={() => setForm({ p })}>Sửa</Button> : null) },
        ];
        return (
          <>
            {can.cfg && (
              <Toolbar>
                <Button variant="pri" icon="plus" onClick={() => setForm({ p: null })}>Thêm đối tác mua</Button>
                <span className="muted grow">Tài khoản đăng nhập cổng đối tác do quản trị tạo ở mục Tài khoản (loại đối tác mua thuốc).</span>
              </Toolbar>
            )}
            {form && <BuyerForm key={form.p?.id ?? 'new'} p={form.p} groups={groups.data || []} onDone={() => { setForm(null); ps.reload(); }} />}
            <Card title="Đối tác mua thuốc"><Table rows={bs} columns={columns} empty={<Empty text="Chưa có đối tác mua thuốc" icon="handshake" />} /></Card>
          </>
        );
      }}
    </Async>
  );
}

function BuyerForm({ p, groups, onDone }) {
  const v = (k) => p?.[k] ?? '';
  const [save, busy] = useAction(async (e) => {
    const f = formData(e.currentTarget);
    f.payment_days = Number(f.payment_days);
    f.group_id = f.group_id ? Number(f.group_id) : null;
    f.credit_limit = f.credit_limit || 0;
    if (p) await api('/api/ph/partners/' + p.id, 'PUT', f); else await api('/api/ph/partners', 'POST', { ...f, types: ['buyer'] });
  }, { ok: 'Đã lưu', after: onDone });
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save(e); }}>
      <h3>{p ? 'Sửa' : 'Thêm'} đối tác mua</h3>
      <FormGrid>
        <Field label="Tên cơ sở"><input name="name" required defaultValue={v('name')} /></Field>
        <Field label="Mã số thuế"><input name="tax_code" defaultValue={v('tax_code')} /></Field>
        <Field label="Loại cơ sở"><Select name="facility_type" defaultValue={p?.facility_type} options={FAC} /></Field>
        <Field label="Số giấy chứng nhận đủ điều kiện kinh doanh dược"><input name="license_no" defaultValue={v('license_no')} /></Field>
        <Field label="Hạn giấy chứng nhận"><input name="license_expiry" type="date" defaultValue={v('license_expiry')} /></Field>
        <Field label="Địa chỉ theo giấy phép (nơi giao hàng)"><input name="license_address" defaultValue={v('license_address')} /></Field>
        <Field label="Bản sao giấy phép (tham chiếu tệp)"><input name="license_copy_ref" defaultValue={v('license_copy_ref')} /></Field>
        <Field label="Người liên hệ"><input name="contact" defaultValue={v('contact')} /></Field>
        <Field label="Điện thoại"><input name="phone" defaultValue={v('phone')} /></Field>
        <Field label="Nhóm giá"><Select name="group_id" defaultValue={p?.group_id ?? ''} placeholder="Giá niêm yết" options={groups.map((g) => [g.id, g.name])} /></Field>
        <Field label="Hạn mức công nợ (₫)"><input name="credit_limit" type="number" min="0" step="1" defaultValue={p?.credit_limit ?? 0} /></Field>
        <Field label="Kỳ hạn thanh toán"><Select name="payment_days" defaultValue={p?.payment_days ?? 30} options={[7, 15, 30]} /></Field>
      </FormGrid>
      <div className="toolbar" style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu</Button></div>
    </form>
  );
}

function Prices({ can }) {
  const groups = useApi('/api/ph/b2b/price-groups');
  const vols = useApi('/api/ph/b2b/volume-discounts');
  const [addGroup, adding] = useAction(async (e) => {
    const f = e.currentTarget;
    await api('/api/ph/b2b/price-groups', 'POST', formData(f));
    f.reset();
  }, { after: groups.reload });
  const [addVol, addingVol] = useAction(async (e, list) => {
    const f = e.currentTarget;
    const o = formData(f);
    await api('/api/ph/b2b/volume-discounts', 'PUT', {
      rules: [...list.map((v) => ({ group_id: v.group_id, drug_id: v.drug_id, min_qty: v.min_qty, discount_pct: v.discount_pct })), { min_qty: o.min_qty, discount_pct: o.discount_pct }],
    });
    f.reset();
  }, { after: vols.reload });
  return (
    <>
      {can.cfg && (
        <form className="card" onSubmit={(e) => { e.preventDefault(); addGroup(e); }}>
          <h3>Thêm nhóm giá</h3>
          <FormGrid>
            <Field label="Tên nhóm"><input name="name" required /></Field>
            <Field label="Chiết khấu mặc định (%)"><input name="default_discount_pct" type="number" min="0" max="100" step="any" defaultValue="0" /></Field>
          </FormGrid>
          <div className="toolbar" style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm</Button></div>
        </form>
      )}
      <Async state={groups}>
        {(gs) => (
          <>
            <Card title="Nhóm giá">
              <Table rows={gs} columns={[
                { key: 'name', label: 'Nhóm' },
                { key: 'default_discount_pct', label: 'CK mặc định %', num: true },
                { key: 'items', label: 'Giá riêng', render: (g) => (g.items.length ? g.items.map((i) => <div key={i.drug_id ?? i.drug_name}>{i.drug_name}: {money(i.price)}</div>) : '—') },
              ]} empty={<Empty text="Chưa có nhóm giá" icon="percent" />} />
            </Card>
            <Async state={vols}>
              {(vs) => (
                <Card title="Chiết khấu theo số lượng">
                  <Table rows={vs} rowKey={(v, k) => k} columns={[
                    { key: 'g', label: 'Nhóm', render: (v) => gs.find((g) => g.id === v.group_id)?.name || 'Mọi nhóm' },
                    { key: 'd', label: 'Thuốc', render: (v) => (v.drug_id ? '#' + v.drug_id : 'Mọi thuốc') },
                    { key: 'min_qty', label: 'Từ SL', num: true },
                    { key: 'discount_pct', label: 'CK %', num: true },
                  ]} empty={<Empty text="Chưa có bậc chiết khấu" icon="percent" />} />
                  {can.cfg && (
                    <form className="toolbar" onSubmit={(e) => { e.preventDefault(); addVol(e, vs); }}>
                      <input name="min_qty" type="number" step="any" min="1" placeholder="Từ số lượng" required />
                      <input name="discount_pct" type="number" step="any" min="0" max="100" placeholder="Chiết khấu %" required />
                      <Button type="submit" icon="plus" busy={addingVol}>Thêm bậc (mọi nhóm, mọi thuốc)</Button>
                    </form>
                  )}
                </Card>
              )}
            </Async>
          </>
        )}
      </Async>
    </>
  );
}

function Warehouses({ can }) {
  const cfg = useApi('/api/ph/b2b/config');
  const whs = useApi('/api/ph/warehouses');
  const brs = useApi(can.cfg ? '/api/ph/branches' : null);
  const [toggle] = useAction((c) => api('/api/ph/b2b/config', 'PUT', { enabled: !c.enabled }), { after: cfg.reload });
  const [save, saving] = useAction(async (e) => {
    const f = formData(e.currentTarget);
    f.branch_id = Number(f.branch_id);
    await api('/api/ph/warehouses', 'POST', f);
  }, { ok: 'Đã lưu kho', after: () => { whs.reload(); cfg.reload(); } });
  return (
    <>
      <Async state={cfg}>
        {(c) => (
          <Card title="Điều kiện bán buôn">
            <p>
              Giấy chứng nhận bán buôn thuộc pháp nhân và địa điểm kho. Phòng khám và nhà thuốc nội bộ không được bán buôn bằng tồn bán lẻ hoặc cấp phát:
              đơn đối tác chỉ xuất từ kho bán buôn riêng khai báo ở đây.
            </p>
            <p>
              Trạng thái: <Tag tone={c.ok ? 'ok' : 'warn'}>{c.ok ? 'Đủ điều kiện, cổng đang mở' : c.reason}</Tag>{' '}
              {can.cfg && <Button variant="ghost" onClick={() => toggle(c)}>{c.enabled ? 'Tắt cổng bán buôn' : 'Bật cổng bán buôn'}</Button>}
            </p>
          </Card>
        )}
      </Async>
      {can.cfg && (
        <form className="card" onSubmit={(e) => { e.preventDefault(); save(e); }}>
          <h3>Khai báo kho bán buôn</h3>
          <p className="muted">Chọn một chi nhánh/điểm tồn riêng chỉ dùng cho bán buôn (tạo ở Quản trị &gt; Chi nhánh).</p>
          <FormGrid>
            <Field label="Chi nhánh/điểm tồn"><Select name="branch_id" options={(brs.data || []).map((b) => [b.id, b.name])} /></Field>
            <Field label="Địa chỉ kho"><input name="address" required /></Field>
            <Field label="Số giấy chứng nhận ĐĐKKD dược"><input name="license_no" required /></Field>
            <Field label="Phạm vi"><input name="license_scope" defaultValue="wholesale" required /></Field>
            <Field label="Hạn giấy chứng nhận"><input name="license_expiry" type="date" required /></Field>
            <Field label="Số GDP"><input name="gdp_no" /></Field>
            <Field label="Hạn GDP"><input name="gdp_expiry" type="date" /></Field>
            <Field label="Người chịu trách nhiệm chuyên môn"><input name="responsible_name" /></Field>
            <Field label="Số chứng chỉ hành nghề dược"><input name="responsible_license" /></Field>
          </FormGrid>
          <div className="toolbar" style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu kho</Button></div>
        </form>
      )}
      <Async state={whs}>
        {(ws) => (
          <Card title="Kho bán buôn">
            <Table rows={ws} columns={[
              { key: 'branch_name', label: 'Điểm tồn' }, { key: 'address', label: 'Địa chỉ' }, { key: 'license_no', label: 'Giấy chứng nhận' },
              { key: 'license_expiry', label: 'Hạn' }, { key: 'gdp_no', label: 'GDP', render: (w) => w.gdp_no || '—' },
              { key: 'problem', label: 'Tình trạng', render: (w) => (w.problem ? <Tag tone="bad">{w.problem}</Tag> : <Tag tone="ok">Hợp lệ</Tag>) },
            ]} empty={<Empty text="Chưa khai báo kho bán buôn" icon="store" />} />
          </Card>
        )}
      </Async>
    </>
  );
}
