// Nhà cung cấp: tab Đơn đặt hàng, Công nợ.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { date, money } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../../ui/index.js';
import { StatusTag, TabNote, newLine, numVal, useMulti } from './common.jsx';

const PO_ST = { draft: ['', 'Nháp'], pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], sent: ['ok', 'Đã gửi'], partial: ['warn', 'Nhận một phần'], done: ['ok', 'Hoàn tất'], cancelled: ['bad', 'Đã hủy'] };

// ---------- Đơn đặt hàng
export function PoTab({ isMgr }) {
  const st = useMulti(['/api/ph/po', '/api/ph/suppliers', '/api/ph/drugs?active=1']);
  const [lines, setLines] = useState(() => [newLine()]);
  const [panel, setPanel] = useState(null); // { id, mode: 'view' | 'revise' }
  const upd = (uid, patch) => setLines((ls) => ls.map((l) => (l.uid === uid ? { ...l, ...patch } : l)));
  const [create, saving] = useAction(async (body) => api('/api/ph/po', 'POST', body), { ok: 'Đã lưu đơn nháp', after: () => { setLines([newLine()]); st.reload(); } });
  const [step] = useAction(async (id, s) => api(`/api/ph/po/${id}/${s}`, 'POST', {}), { after: st.reload });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    const items = lines.filter((l) => l.drug_id).map((l) => ({ drug_id: Number(l.drug_id), qty: l.qty, unit_price: l.unit_price ?? 0 }));
    if (!items.length) { toast('Chưa có dòng thuốc', true); return; }
    const body = { supplier_id: Number(f.supplier_id), items };
    if (f.expected_at) body.expected_at = f.expected_at;
    if (f.note) body.note = f.note;
    if (await create(body)) form.reset();
  };
  return (
    <Async state={st}>
      {([rows, sups, drugs]) => (
        <>
          <form className="card" onSubmit={submit}>
            <h3>Lập đơn đặt hàng</h3>
            <FormGrid>
              <Field label="Nhà cung cấp"><Select name="supplier_id" options={sups.filter((s) => s.active).map((s) => [s.id, s.name])} /></Field>
              <Field label="Ngày giao dự kiến"><input name="expected_at" type="date" /></Field>
              <Field label="Ghi chú"><input name="note" /></Field>
            </FormGrid>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Thuốc</th><th className="num">Số lượng</th><th className="num">Đơn giá</th><th /></tr></thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.uid}>
                      <td><Select aria-label="Thuốc" value={l.drug_id ?? ''} placeholder="Chọn" options={drugs.map((d) => [d.id, d.name])} onChange={(e) => upd(l.uid, { drug_id: e.target.value })} /></td>
                      <td className="num"><input aria-label="Số lượng" type="number" step="any" min="0" size={6} value={l.qty ?? ''} onChange={(e) => upd(l.uid, { qty: numVal(e.target.value) })} /></td>
                      <td className="num"><input aria-label="Đơn giá" type="number" min="0" size={8} value={l.unit_price ?? ''} onChange={(e) => upd(l.uid, { unit_price: numVal(e.target.value) })} /></td>
                      <td><Button variant="ghost" iconOnly icon="trash" title="Xóa dòng" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.uid !== l.uid) : [newLine()]))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Toolbar style={{ marginTop: 8 }}>
              <Button icon="plus" onClick={() => setLines((ls) => [...ls, newLine()])}>Thêm dòng</Button>
              <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu đơn nháp</Button>
            </Toolbar>
          </form>
          <Card title="Đơn đặt hàng">
            <Table rows={rows} empty="Chưa có đơn đặt hàng. Có thể tạo nhanh từ Kho thuốc → Cảnh báo." emptyIcon="receipt" columns={[
              { key: 'code', label: 'Số đơn' },
              { key: 'supplier_name', label: 'NCC' },
              { key: 'expected_at', label: 'Dự kiến giao', render: (p) => <>{p.expected_at} {p.overdue ? <Tag tone="bad">Quá hạn giao</Tag> : null}</> },
              { key: 'total', label: 'Tổng', num: true, render: (p) => money(p.total) },
              { key: 'status', label: 'Trạng thái', render: (p) => <StatusTag map={PO_ST} v={p.status} /> },
              { key: 'act', label: '', render: (p) => (
                <>
                  {p.status === 'draft' && <Button icon="check" onClick={() => step(p.id, 'submit')}>Gửi duyệt</Button>}
                  {p.status === 'pending' && isMgr && <Button variant="pri" icon="check" onClick={() => step(p.id, 'approve')}>Duyệt</Button>}
                  {p.status === 'approved' && <Button icon="external" onClick={() => step(p.id, 'send')}>Gửi NCC</Button>}
                  {['pending', 'approved', 'sent', 'partial'].includes(p.status) && <Button variant="ghost" icon="edit" onClick={() => setPanel({ id: p.id, mode: 'revise' })}>Điều chỉnh</Button>}
                  <a href={`/api/ph/po/${p.id}/export`} download><Button variant="ghost" iconOnly icon="download" title="Xuất CSV" /></a>
                  <Button variant="ghost" iconOnly icon="eye" title="Chi tiết" onClick={() => setPanel({ id: p.id, mode: 'view' })} />
                </>
              ) },
            ]} />
          </Card>
          {panel && <PoPanel key={`${panel.id}-${panel.mode}`} panel={panel} onDone={() => { setPanel(null); st.reload(); }} />}
        </>
      )}
    </Async>
  );
}

function PoPanel({ panel, onDone }) {
  const st = useApi('/api/ph/po/' + panel.id);
  return <Async state={st}>{(p) => (panel.mode === 'view' ? <PoView p={p} /> : <PoRevise p={p} onDone={onDone} />)}</Async>;
}

function PoView({ p }) {
  return (
    <Card title={p.code}>
      <Table rows={p.items} rowKey={(i, n) => i.id ?? n} columns={[
        { key: 'drug_name', label: 'Thuốc' },
        { key: 'qty', label: 'Đặt', num: true },
        { key: 'received_qty', label: 'Đã nhận', num: true, render: (i) => (i.received_qty >= i.qty ? <Tag tone="ok">Đủ</Tag> : i.received_qty) },
        { key: 'unit_price', label: 'Đơn giá', num: true, render: (i) => money(i.unit_price) },
      ]} />
      <h3 style={{ marginTop: 12 }}>Phiên bản điều chỉnh</h3>
      <Table rows={p.revisions} rowKey="revision" empty="Chưa điều chỉnh lần nào" emptyIcon="info" columns={[
        { key: 'revision', label: '#', num: true },
        { key: 'changed_at', label: 'Thời điểm', render: (r) => date(r.changed_at) },
        { key: 'changed_by_name', label: 'Người sửa' },
        { key: 'reason', label: 'Lý do' },
        { key: 'total', label: 'Tổng cũ', num: true, render: (r) => money(r.snapshot.total) },
      ]} />
    </Card>
  );
}

function PoRevise({ p, onDone }) {
  const [vals, setVals] = useState(() => Object.fromEntries(p.items.map((i) => [i.drug_id, { qty: i.qty, price: i.unit_price }])));
  const set = (id, patch) => setVals((m) => ({ ...m, [id]: { ...m[id], ...patch } }));
  const [save, saving] = useAction(async (reason) => api(`/api/ph/po/${p.id}/revise`, 'POST', {
    reason, items: p.items.map((i) => ({ drug_id: i.drug_id, qty: Number(vals[i.drug_id].qty), unit_price: Number(vals[i.drug_id].price) })),
  }), { ok: 'Đã tạo phiên bản điều chỉnh', after: onDone });
  const submit = (e) => { e.preventDefault(); save(formData(e.currentTarget).reason); };
  return (
    <form className="card" onSubmit={submit}>
      <h3>Điều chỉnh {p.code} (tạo phiên bản mới, lưu bản cũ)</h3>
      <Table rows={p.items} rowKey="drug_id" columns={[
        { key: 'drug_name', label: 'Thuốc' },
        { key: 'received_qty', label: 'Đã nhận', num: true },
        { key: 'qty', label: 'Số lượng đặt', num: true, render: (i) => <input aria-label={`Số lượng ${i.drug_name}`} type="number" step="any" min={i.received_qty} size={6} value={vals[i.drug_id].qty} onChange={(e) => set(i.drug_id, { qty: e.target.value })} /> },
        { key: 'unit_price', label: 'Đơn giá', num: true, render: (i) => <input aria-label={`Đơn giá ${i.drug_name}`} type="number" min="0" size={8} value={vals[i.drug_id].price} onChange={(e) => set(i.drug_id, { price: e.target.value })} /> },
      ]} />
      <Toolbar style={{ marginTop: 8 }}>
        <input name="reason" className="grow" placeholder="Lý do điều chỉnh (bắt buộc)" required />
        <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu phiên bản</Button>
      </Toolbar>
      <TabNote>Điều chỉnh làm tổng đơn vượt hạn mức cần người có quyền duyệt đơn.</TabNote>
    </form>
  );
}

// ---------- Công nợ
const TY = { invoice: 'Hóa đơn nhập', payment: 'Thanh toán', return: 'Trả hàng' };

export function DebtTab() {
  const st = useMulti(['/api/ph/payables', '/api/ph/payables/aging']);
  const [led, setLed] = useState(null);
  const [pay] = useAction(async (id, amount) => api('/api/ph/payments', 'POST', { supplier_id: id, amount, method: 'transfer' }), { ok: 'Đã ghi phiếu chi', after: st.reload });
  return (
    <Async state={st}>
      {([rows, ag]) => (
        <>
          <Stats>
            {Object.entries(ag.totals).map(([k, v]) => <Stat key={k} label={`Nợ ${k} ngày`} value={money(v)} />)}
            <Stat label="Tổng nợ" value={money(ag.total)} />
          </Stats>
          <Card title="Công nợ theo nhà cung cấp">
            <Table rows={rows} empty="Không còn công nợ" emptyIcon="check" columns={[
              { key: 'name', label: 'NCC', render: (s) => <>{s.name} {s.overdue ? <Tag tone="bad">Quá hạn</Tag> : s.due_soon ? <Tag tone="warn">Sắp đến hạn</Tag> : null}</> },
              { key: 'balance', label: 'Còn nợ', num: true, render: (s) => money(s.balance) },
              { key: 'overdue', label: 'Quá hạn', num: true, render: (s) => money(s.overdue) },
              { key: 'due_soon', label: 'Sắp đến hạn', num: true, render: (s) => money(s.due_soon) },
              { key: 'pay', label: 'Thanh toán', render: (s) => <PayCell s={s} pay={pay} /> },
              { key: 'led', label: '', render: (s) => <Button variant="ghost" icon="list-ordered" onClick={() => setLed(s.id)}>Sổ chi tiết</Button> },
            ]} />
          </Card>
          {led && <Ledger key={led} id={led} />}
        </>
      )}
    </Async>
  );
}

function PayCell({ s, pay }) {
  const [v, setV] = useState('');
  return (
    <span className="inline">
      <input aria-label={`Số tiền chi cho ${s.name}`} type="number" min="1" max={s.balance} placeholder="Số tiền" value={v} onChange={(e) => setV(e.target.value)} />
      <Button icon="banknote" onClick={async () => { const amount = Number(v); if (!amount) return; await pay(s.id, amount); setV(''); }}>Chi</Button>
    </span>
  );
}

function Ledger({ id }) {
  const st = useApi(`/api/ph/payables/${id}/ledger`);
  return (
    <Async state={st}>
      {(l) => (
        <Card title="Sổ chi tiết công nợ">
          <Table rows={l.rows} rowKey={(r, i) => i} empty="Chưa có phát sinh" columns={[
            { key: 'date', label: 'Ngày' },
            { key: 'type', label: 'Loại', render: (r) => TY[r.type] || r.type },
            { key: 'code', label: 'Chứng từ' },
            { key: 'debit', label: 'Ghi nợ', num: true, render: (r) => (r.debit ? money(r.debit) : '') },
            { key: 'credit', label: 'Ghi có', num: true, render: (r) => (r.credit ? money(r.credit) : '') },
            { key: 'balance', label: 'Số dư', num: true, render: (r) => money(r.balance) },
          ]} />
        </Card>
      )}
    </Async>
  );
}
