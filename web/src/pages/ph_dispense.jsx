// Phát thuốc theo đơn (dược sĩ): chọn lô FEFO tự động, phát một phần khi thiếu tồn, thuốc KSĐB cần người nhận + người xác nhận thứ hai.
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { date, money } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Table, Tag, Toolbar, toast } from '../ui/index.js';
import { CONTROLLED, useAll } from './pharmacy/common.jsx';

const ST = { issued: ['warn', 'Chờ phát'], partially_dispensed: ['warn', 'Đã phát một phần'] };

export default function PhDispense() {
  const st = useAll(['/api/ph/dispense/queue', '/api/ph/dispenses']);
  return (
    <div data-page="ph_dispense">
      <Toolbar>
        <span className="grow muted">Hệ thống tự chọn lô theo FEFO (hết hạn trước xuất trước), bỏ qua lô hết hạn hoặc bị khóa. Thiếu tồn sẽ phát một phần, phần còn lại chờ phát.</span>
        <Button icon="refresh" onClick={st.reload}>Làm mới</Button>
      </Toolbar>
      <Async state={st}>
        {([queue, done]) => (
          <>
            {queue.length
              ? queue.map((p) => <RxCard key={`${p.id}:${p.items.map((i) => i.dispensed_qty).join(',')}`} p={p} onDone={st.reload} />)
              : <Card><Empty text="Không có đơn thuốc chờ phát" icon="clipboard-list" /></Card>}
            <Card title="Phiếu đã phát gần đây">
              <Table rows={done.slice(0, 15)} empty={<Empty text="Chưa có phiếu phát" icon="receipt" />} columns={[
                { key: 'code', label: 'Phiếu' },
                { key: 'at', label: 'Thời điểm', render: (x) => date(x.at) },
                { key: 'items', label: 'Thuốc / lô', render: (x) => x.items.map((i, k) => <div key={k}>{i.drug_name} · lô {i.batch_no} × {i.qty}</div>) },
                { key: 'amount', label: 'Thành tiền', num: true, render: (x) => money(x.amount) },
              ]} />
              <p className="muted">Trả thuốc về kho: dùng mục "Bán lẻ &amp; trả thuốc".</p>
            </Card>
          </>
        )}
      </Async>
    </div>
  );
}

function RxCard({ p, onDone }) {
  const ctrl = p.items.some((i) => CONTROLLED.includes(i.control_class));
  const short = p.items.some((i) => i.remaining > 0 && i.in_stock < i.remaining);
  const [dispense, busy] = useAction(async (body) => api('/api/ph/dispense', 'POST', body), { after: onDone });

  const submit = async (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    const body = { prescription_id: p.id };
    const sel = p.items.filter((i) => f['q_' + i.id] != null && Number(f['q_' + i.id]) > 0).map((i) => ({ item_id: i.id, qty: Number(f['q_' + i.id]) }));
    if (sel.length) body.items = sel;
    if (ctrl) {
      body.recipient = { name: f.name, id_doc: f.id_doc, address: f.address };
      body.second_user = { username: f.su, password: f.sp };
    }
    const r = await dispense(body);
    if (!r) return;
    const sh = r.shortages || [];
    toast(sh.length ? 'Đã phát một phần: ' + sh.map((s) => `${s.drug} thiếu ${s.missing}`).join(', ') : 'Đã phát đủ ' + r.code, !!sh.length);
  };

  return (
    <form className="card" onSubmit={submit} data-rx={p.id}>
      <Toolbar>
        <h3 style={{ margin: 0 }}>{p.code} · {p.patient_name}</h3>
        <Tag tone={ST[p.status]?.[0]}>{ST[p.status]?.[1] || p.status}</Tag>
        {ctrl && <Tag tone="bad">Có thuốc KSĐB</Tag>}
        {short && <Tag tone="warn">Thiếu tồn</Tag>}
        <span className="muted grow">BS {p.doctor_name} · {date(p.issued_at)}</span>
      </Toolbar>
      <Table rows={p.items} columns={[
        { key: 'drug_name', label: 'Thuốc', render: (i) => <>{i.drug_name} {CONTROLLED.includes(i.control_class) && <Tag tone="bad">KSĐB</Tag>}</> },
        { key: 'quantity', label: 'Kê', num: true },
        { key: 'dispensed_qty', label: 'Đã phát', num: true },
        { key: 'remaining', label: 'Còn lại', num: true },
        { key: 'in_stock', label: 'Tồn bán được', num: true, render: (i) => (i.in_stock < i.remaining ? <Tag tone="warn">{i.in_stock}</Tag> : i.in_stock) },
        { key: 'now', label: 'Phát lần này', num: true, render: (i) => (i.remaining > 0
          ? <input name={'q_' + i.id} type="number" step="any" min="0" max={i.remaining} defaultValue={Math.min(i.remaining, i.in_stock)} size={5} aria-label={`Phát lần này ${i.drug_name}`} />
          : <Tag tone="ok">Đủ</Tag>) },
      ]} />
      {ctrl && (
        <FormGrid style={{ marginTop: 10 }}>
          <Field label="Người nhận"><input name="name" /></Field>
          <Field label="Giấy tờ tùy thân"><input name="id_doc" /></Field>
          <Field label="Địa chỉ"><input name="address" /></Field>
          <Field label="Người xác nhận thứ hai (tài khoản)"><input name="su" autoComplete="off" /></Field>
          <Field label="Mật khẩu người xác nhận"><input name="sp" type="password" autoComplete="off" /></Field>
        </FormGrid>
      )}
      <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="pill" busy={busy}>Phát thuốc</Button></Toolbar>
    </form>
  );
}
