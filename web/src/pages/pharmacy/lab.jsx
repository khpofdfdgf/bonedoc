// Các thẻ của trang Xét nghiệm gửi ngoài (ph_lab): phiếu gửi mẫu, lấy mẫu mới, danh mục, đối chiếu chi phí.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { date, money, qs, today } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, toast } from '../../ui/index.js';
import { useAll } from './common.jsx';

const ST = { collected: ['warn', 'Đã lấy mẫu'], sent: ['warn', 'Đã gửi'], resulted: ['ok', 'Đã có kết quả'], cancelled: ['bad', 'Đã hủy'] };

// ---------- Phiếu gửi mẫu
export function OrdersTab({ canResult }) {
  const st = useAll(['/api/ph/lab/orders', '/api/ph/lab/overdue']);
  return <Async state={st}>{([list, od]) => <OrdersBody list={list} od={od} canResult={canResult} reload={st.reload} />}</Async>;
}

function OrdersBody({ list, od, canResult, reload }) {
  const [act, busy] = useAction(async (fn) => fn(), { after: reload });
  const send = (o) => act(() => api(`/api/ph/lab/orders/${o.id}/send`, 'POST', {}));
  const cancel = async (o) => {
    const reason = await promptBox('Lý do hủy:', { required: true });
    if (!reason) return;
    act(() => api(`/api/ph/lab/orders/${o.id}/cancel`, 'POST', { reason }));
  };
  const result = async (o) => {
    const t = await promptBox('Kết quả (có thể đính kèm PDF sau):', { required: true, multiline: true });
    if (!t) return;
    act(() => api(`/api/ph/lab/orders/${o.id}/result`, 'POST', { result_text: t }));
  };
  return (
    <>
      {od.length > 0 && (
        <Card title="Mẫu quá thời gian trả kết quả" icon="alert-triangle">
          {od.map((o) => <p key={o.id ?? o.sample_code}>{o.sample_code} · {o.partner_name} · hẹn {date(o.due_at)}</p>)}
        </Card>
      )}
      <Card title="Phiếu gửi mẫu">
        <Table rows={list} empty={<Empty text="Chưa có phiếu gửi mẫu" icon="flask" />} columns={[
          { key: 'sample_code', label: 'Mã mẫu' },
          { key: 'patient_name', label: 'Bệnh nhân' },
          { key: 'partner_name', label: 'Phòng XN' },
          { key: 'collected_at', label: 'Lấy mẫu', render: (o) => date(o.collected_at) },
          { key: 'due_at', label: 'Hẹn trả', render: (o) => (o.overdue ? <Tag tone="bad">{date(o.due_at)}</Tag> : date(o.due_at)) },
          { key: 'status', label: 'Trạng thái', render: (o) => (
            <>
              <Tag tone={ST[o.status]?.[0]}>{ST[o.status]?.[1] || o.status}</Tag>
              {o.result_text && <div className="muted">{o.result_text}</div>}
            </>
          ) },
          { key: 'act', label: '', className: 'actions', render: (o) => (
            <>
              {o.status === 'collected' && <Button disabled={busy} onClick={() => send(o)}>Gửi mẫu</Button>}
              {o.status === 'sent' && canResult && <Button disabled={busy} onClick={() => result(o)}>Nhập kết quả</Button>}
              {['collected', 'sent'].includes(o.status) && <Button variant="ghost" disabled={busy} onClick={() => cancel(o)}>Hủy</Button>}
              {o.has_file && <a href={`/api/ph/lab/orders/${o.id}/file`} download><button type="button" className="ghost btn-icon" title="Tải PDF" aria-label="Tải PDF"><Icon name="download" size={16} /></button></a>}
            </>
          ) },
        ]} />
      </Card>
    </>
  );
}

// ---------- Lấy mẫu mới
export function NewOrderTab({ onCreated }) {
  const st = useAll(['/api/ph/partner-options?type=lab', '/api/ph/lab/tests']);
  return <Async state={st}>{([labs, tests]) => <NewOrderForm labs={labs} tests={tests} onCreated={onCreated} />}</Async>;
}

function NewOrderForm({ labs, tests, onCreated }) {
  const [create, busy] = useAction(async (f) => api('/api/ph/lab/orders', 'POST', f), { ok: (r) => 'Mã mẫu ' + r.sample_code, after: onCreated });
  const submit = (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    f.patient_id = Number(f.patient_id);
    f.partner_id = Number(f.partner_id);
    f.test_ids = (f.test_ids || []).map(Number);
    create(f);
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>Lấy mẫu gửi phòng xét nghiệm</h3>
      <FormGrid>
        <Field label="Mã bệnh nhân"><input name="patient_id" type="number" required /></Field>
        <Field label="Phòng xét nghiệm"><Select name="partner_id" options={labs.map((p) => [p.id, p.name])} /></Field>
        <Field label="Tình trạng mẫu"><input name="sample_condition" defaultValue="Đạt" required /></Field>
        <Field label="Xét nghiệm (giữ Ctrl để chọn nhiều)">
          <Select name="test_ids" multiple size={5} options={tests.filter((t) => t.active).map((t) => [t.id, `${t.partner_name}: ${t.name} (${money(t.sale_price)})`])} />
        </Field>
      </FormGrid>
      <label><input type="checkbox" name="consent" /> Bệnh nhân đồng ý gửi mẫu và dữ liệu cho phòng xét nghiệm</label>
      <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="flask" busy={busy}>Tạo phiếu</Button></Toolbar>
    </form>
  );
}

// ---------- Danh mục xét nghiệm
export function TestsTab() {
  const st = useAll(['/api/ph/lab/tests', '/api/ph/partners']);
  return <Async state={st}>{([tests, ps]) => <TestsBody tests={tests} labs={ps.filter((p) => p.types.includes('lab'))} reload={st.reload} />}</Async>;
}

function TestsBody({ tests, labs, reload }) {
  const [add, busy] = useAction(async (f) => api('/api/ph/lab/tests', 'POST', f), { ok: 'Đã thêm xét nghiệm', after: reload });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    f.partner_id = Number(f.partner_id);
    if (await add(f)) form.reset();
  };
  return (
    <>
      <form className="card" onSubmit={submit}>
        <h3>Thêm xét nghiệm</h3>
        <FormGrid>
          <Field label="Phòng xét nghiệm"><Select name="partner_id" options={labs.map((p) => [p.id, p.name])} /></Field>
          <Field label="Mã"><input name="code" required /></Field>
          <Field label="Tên"><input name="name" required /></Field>
          <Field label="Giá gốc phải trả (₫)"><input name="cost_price" type="number" min="0" step="1" defaultValue={0} /></Field>
          <Field label="Giá bán (₫)"><input name="sale_price" type="number" min="0" step="1" defaultValue={0} /></Field>
          <Field label="Cam kết trả kết quả (giờ)"><input name="turnaround_hours" type="number" min="1" step="1" defaultValue={48} /></Field>
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm</Button></Toolbar>
      </form>
      <Card title="Danh mục">
        <Table rows={tests} empty={<Empty text="Chưa có xét nghiệm" icon="flask" />} columns={[
          { key: 'partner_name', label: 'Phòng XN' },
          { key: 'code', label: 'Mã' },
          { key: 'name', label: 'Tên' },
          { key: 'cost_price', label: 'Giá gốc', num: true, render: (t) => money(t.cost_price) },
          { key: 'sale_price', label: 'Giá bán', num: true, render: (t) => money(t.sale_price) },
          { key: 'turnaround_hours', label: 'Hẹn (giờ)', num: true },
        ]} />
      </Card>
    </>
  );
}

// ---------- Đối chiếu chi phí
export function ReconcileTab() {
  const st = useAll(['/api/ph/partners']);
  return <Async state={st}>{([ps]) => <ReconcileBody labs={ps.filter((p) => p.types.includes('lab'))} />}</Async>;
}

function ReconcileBody({ labs }) {
  const [out, setOut] = useState(null);
  const [run, busy] = useAction(async (o) => api('/api/ph/lab/reconcile' + qs(o)), { after: setOut });
  const submit = (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    if (!f.partner_id) { toast('Chọn phòng xét nghiệm', true); return; }
    run(f);
  };
  return (
    <>
      <form className="toolbar" onSubmit={submit}>
        <Field label="Phòng xét nghiệm"><Select name="partner_id" options={labs.map((p) => [p.id, p.name])} aria-label="Phòng xét nghiệm" /></Field>
        <Field label="Từ ngày"><input name="from" type="date" defaultValue={today().slice(0, 8) + '01'} /></Field>
        <Field label="Đến ngày"><input name="to" type="date" defaultValue={today()} /></Field>
        <Button variant="pri" type="submit" icon="search" busy={busy}>Đối chiếu</Button>
      </form>
      {out && (
        <>
          <Stats>
            <Stat label="Số mẫu" value={out.samples} />
            <Stat label="Phải trả phòng XN" value={money(out.total_cost)} />
            <Stat label="Doanh thu bán" value={money(out.total_price)} />
          </Stats>
          <Card>
            <Table rows={out.rows} rowKey="sample_code" empty="Không có mẫu trong kỳ" columns={[
              { key: 'sample_code', label: 'Mã mẫu' },
              { key: 'sent_at', label: 'Gửi', render: (x) => date(x.sent_at) },
              { key: 'cost_total', label: 'Giá gốc', num: true, render: (x) => money(x.cost_total) },
              { key: 'price_total', label: 'Giá bán', num: true, render: (x) => money(x.price_total) },
            ]} />
            {out.matches ? <Tag tone="ok">Khớp tổng các xét nghiệm</Tag> : <Tag tone="bad">Không khớp</Tag>}
          </Card>
        </>
      )}
    </>
  );
}
