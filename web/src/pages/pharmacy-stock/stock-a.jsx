// Kho thuốc: tab Tồn theo lô, Nhập kho, Cảnh báo.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { money, today } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, toast } from '../../ui/index.js';
import { DownloadButton, TabNote, compact, newLine, numVal, useMulti } from './common.jsx';

const daysLeft = (d) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);

function ExpiryTag({ x, tiers }) {
  if (x.state === 'expired') return <Tag tone="bad">Hết hạn - khóa</Tag>;
  if (x.state === 'locked') return <Tag tone="warn">Biệt trữ</Tag>;
  const dl = daysLeft(x.expiry_date);
  return tiers.find((t) => dl <= t) ? <Tag tone={dl <= 30 ? 'bad' : 'warn'}>Cận date: còn {dl} ngày</Tag> : <Tag tone="ok">Còn hạn</Tag>;
}

// ---------- Tồn theo lô
export function StockTab({ canWh, canApprove }) {
  const st = useMulti(['/api/ph/stock', '/api/ph/alerts', canWh ? '/api/ph/levels' : null]);
  const [flt, setFlt] = useState('');
  const [run] = useAction(async (url, label) => {
    const reason = await promptBox(label, { required: true });
    if (reason == null) return false;
    await api(url, 'POST', { reason });
    return true;
  }, { after: (ok) => { if (ok) st.reload(); } });
  return (
    <Async state={st}>
      {([s, al, levels]) => {
        const lvl = new Map((levels || []).map((l) => [l.drug_id, l]));
        const tiers = [...al.near_expiry_days].sort((a, c) => a - c);
        const lowIds = new Set(al.low_stock.map((x) => x.drug_id));
        const value = s.batches.reduce((a, x) => a + x.value, 0);
        const f = flt.toLowerCase();
        const batches = s.batches.filter((x) => (x.drug_name + ' ' + x.batch_no).toLowerCase().includes(f));
        return (
          <>
            <Stats>
              <Stat label="Mặt hàng có tồn" value={s.totals.length} />
              <Stat label="Giá trị tồn" value={money(value)} />
              <Stat label="Sắp hết hàng" value={al.low_stock.length} />
              <Stat label="Lô cận date" value={al.near_expiry.length} />
              <Stat label="Lô hết hạn" value={al.expired.length} />
            </Stats>
            <Toolbar>
              <input className="grow" placeholder="Lọc theo tên thuốc hoặc số lô" value={flt} onChange={(e) => setFlt(e.target.value)} />
              <DownloadButton url="/api/ph/stock/export" name="ton-kho.csv">Xuất CSV</DownloadButton>
              <DownloadButton url="/api/ph/stock/export?format=pdf" name="ton-kho.pdf">Tải PDF</DownloadButton>
            </Toolbar>
            <Card title={`Tồn theo lô (chi nhánh ${s.branch_id})`}>
              <Table rows={batches} empty="Kho chưa có tồn. Lập phiếu nhập kho để bắt đầu." emptyIcon="package" columns={[
                { key: 'drug_name', label: 'Thuốc' },
                { key: 'batch_no', label: 'Lô' },
                { key: 'expiry_date', label: 'Hạn dùng' },
                { key: 'qty', label: 'Tồn', num: true, render: (x) => `${x.qty_on_hand} ${x.unit}` },
                { key: 'warn', label: 'Cảnh báo', render: (x) => <ExpiryTag x={x} tiers={tiers} /> },
                { key: 'cost', label: 'Giá vốn', num: true, render: (x) => money(x.unit_cost) },
                { key: 'value', label: 'Giá trị', num: true, render: (x) => money(x.value) },
                { key: 'act', label: '', render: (x) => (
                  <>
                    {x.state !== 'locked' && canWh && <Button variant="ghost" iconOnly icon="lock" title="Khóa lô" onClick={() => run(`/api/ph/batches/${x.id}/lock`, 'Lý do khóa lô:')} />}
                    {x.state === 'locked' && canApprove && <Button variant="ghost" onClick={() => run(`/api/ph/batches/${x.id}/unlock`, 'Lý do mở khóa:')}>Mở khóa</Button>}
                  </>
                ) },
              ]} />
            </Card>
            <Card title="Tổng theo thuốc">
              <Table rows={s.totals} rowKey="drug_id" empty="Chưa có dữ liệu" emptyIcon="package" columns={[
                { key: 'drug_name', label: 'Thuốc' },
                { key: 'on_hand', label: 'Tồn', num: true },
                { key: 'sellable', label: 'Bán được', num: true },
                { key: 'reserved', label: 'Đã giữ cho đơn', num: true },
                { key: 'available', label: 'Khả dụng', num: true },
                { key: 'min', label: 'Tối thiểu', num: true, render: (x) => lvl.get(x.drug_id)?.min_qty ?? '—' },
                { key: 'low', label: '', render: (x) => lowIds.has(x.drug_id) && <Tag tone="bad">Sắp hết</Tag> },
              ]} />
            </Card>
          </>
        );
      }}
    </Async>
  );
}

// ---------- Nhập kho (nhiều dòng, chọn đơn vị quy đổi)
export function ReceiptTab({ drugs, canApprove }) {
  const st = useMulti(['/api/ph/suppliers', '/api/ph/receipts', '/api/ph/po']);
  const [lines, setLines] = useState(() => [newLine()]);
  const [units, setUnits] = useState({});
  const upd = (uid, patch) => setLines((ls) => ls.map((l) => (l.uid === uid ? { ...l, ...patch } : l)));
  const pickDrug = async (uid, id) => {
    upd(uid, { drug_id: id, unit: undefined });
    if (!id) return;
    let u = units[id];
    if (!u) { u = await api(`/api/ph/drugs/${id}/units`); setUnits((m) => ({ ...m, [id]: u })); }
    upd(uid, { unit: u[0]?.unit });
  };
  const [save, saving] = useAction(async (body) => api('/api/ph/receipts', 'POST', body), { ok: 'Đã nhập kho', after: () => { setLines([newLine()]); st.reload(); } });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    const items = lines.filter((l) => l.drug_id).map(({ uid, ...l }) => compact({ ...l, drug_id: Number(l.drug_id) }));
    if (!items.length) { toast('Chưa có dòng thuốc nào', true); return; }
    const body = { supplier_id: Number(f.supplier_id), invoice_no: f.invoice_no || undefined, received_at: f.received_at || undefined, items, allow_short_dated: canApprove };
    if (f.po_id) body.po_id = Number(f.po_id);
    if (await save(body)) form.reset();
  };
  return (
    <Async state={st}>
      {([sup, list, pos]) => {
        const openPo = pos.filter((p) => ['sent', 'partial'].includes(p.status));
        return (
          <>
            <form className="card" onSubmit={submit}>
              <h3>Phiếu nhập kho</h3>
              <FormGrid>
                <Field label="Nhà cung cấp"><Select name="supplier_id" options={sup.filter((s) => s.active).map((s) => [s.id, s.name])} /></Field>
                <Field label="Số hóa đơn"><input name="invoice_no" /></Field>
                <Field label="Ngày nhập"><input name="received_at" type="date" defaultValue={today()} /></Field>
                <Field label="Theo đơn đặt hàng"><Select name="po_id" placeholder="Không" options={openPo.map((p) => [p.id, `${p.code} - ${p.supplier_name}`])} /></Field>
              </FormGrid>
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table style={{ minWidth: 980 }}>
                  <thead><tr><th>Thuốc / vật tư</th><th>Đơn vị</th><th>Số lô</th><th>NSX</th><th>Hạn dùng</th><th className="num">Số lượng</th><th className="num">Đơn giá</th><th className="num">Chiết khấu</th><th /></tr></thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.uid}>
                        <td><Select aria-label="Thuốc" value={l.drug_id ?? ''} placeholder="Chọn" options={drugs.map((d) => [d.id, d.name])} onChange={(e) => pickDrug(l.uid, e.target.value)} /></td>
                        <td>
                          <select aria-label="Đơn vị" value={l.unit ?? ''} onChange={(e) => upd(l.uid, { unit: e.target.value })}>
                            {(units[l.drug_id] || []).map((u) => <option key={u.unit} value={u.unit}>{u.unit}{u.base ? '' : ` (×${u.factor})`}</option>)}
                          </select>
                        </td>
                        <td><input aria-label="Số lô" size={8} value={l.batch_no ?? ''} onChange={(e) => upd(l.uid, { batch_no: e.target.value })} /></td>
                        <td><input aria-label="Ngày sản xuất" type="date" value={l.mfg_date ?? ''} onChange={(e) => upd(l.uid, { mfg_date: e.target.value })} /></td>
                        <td><input aria-label="Hạn dùng" type="date" value={l.expiry_date ?? ''} onChange={(e) => upd(l.uid, { expiry_date: e.target.value })} /></td>
                        <td className="num"><input aria-label="Số lượng" type="number" step="any" min="0" size={6} value={l.qty ?? ''} onChange={(e) => upd(l.uid, { qty: numVal(e.target.value) })} /></td>
                        <td className="num"><input aria-label="Đơn giá" type="number" step="any" min="0" size={8} value={l.unit_cost ?? ''} onChange={(e) => upd(l.uid, { unit_cost: numVal(e.target.value) })} /></td>
                        <td className="num"><input aria-label="Chiết khấu" type="number" min="0" size={6} value={l.discount ?? ''} onChange={(e) => upd(l.uid, { discount: numVal(e.target.value) })} /></td>
                        <td><Button variant="ghost" iconOnly icon="trash" title="Xóa dòng" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.uid !== l.uid) : [newLine()]))} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Toolbar style={{ marginTop: 8 }}>
                <Button icon="plus" onClick={() => setLines((ls) => [...ls, newLine()])}>Thêm dòng</Button>
                <Button variant="pri" type="submit" icon="save" busy={saving}>Nhập kho</Button>
              </Toolbar>
              <TabNote>Bắt buộc số lô và hạn dùng. Lô hạn dùng còn dưới ngưỡng cấu hình chỉ quản lý được nhập (ngoại lệ). Phiếu đã ghi sổ không sửa, chỉ điều chỉnh bằng phiếu có lý do.</TabNote>
            </form>
            <Card title="Phiếu nhập gần đây">
              <Table rows={list} empty="Chưa có phiếu nhập" emptyIcon="receipt" columns={[
                { key: 'code', label: 'Số phiếu' },
                { key: 'received_at', label: 'Ngày' },
                { key: 'supplier_name', label: 'NCC' },
                { key: 'invoice_no', label: 'Hóa đơn' },
                { key: 'due_date', label: 'Hạn thanh toán' },
                { key: 'total', label: 'Tổng', num: true, render: (r) => money(r.total) },
              ]} />
            </Card>
          </>
        );
      }}
    </Async>
  );
}

// ---------- Cảnh báo
export function AlertsTab({ canWh }) {
  const st = useMulti(['/api/ph/alerts']);
  const [notify, notifying] = useAction(async () => {
    const r = await api('/api/ph/alerts/notify', 'POST', {});
    toast(r.sent ? `Đã gửi ${r.sent} thông báo` : 'Hôm nay đã gửi, không có thông báo mới');
  });
  const [mkPo, making] = useAction(async () => {
    const r = await api('/api/ph/po/from-alerts', 'POST', {});
    toast(`Tạo ${r.created.length} đơn nháp${r.skipped.length ? `, bỏ qua ${r.skipped.length}: ` + r.skipped.map((s) => `${s.drug} (${s.reason})`).join('; ') : ''}`, !r.created.length && !!r.skipped.length);
  });
  return (
    <Async state={st}>
      {([a]) => (
        <>
          <Toolbar>
            <span className="grow muted">Cảnh báo tính trực tiếp từ tồn khả dụng, tự tắt khi tồn phục hồi.</span>
            {canWh && <Button icon="bell" onClick={notify} busy={notifying}>Gửi thông báo cho người phụ trách</Button>}
            {canWh && <Button variant="pri" icon="plus" onClick={mkPo} busy={making}>Tạo đơn đặt hàng nháp từ cảnh báo</Button>}
          </Toolbar>
          <Card title="Tồn thấp (theo tồn khả dụng)">
            <Table rowKey="drug_id" rows={a.low_stock} empty="Không có thuốc dưới mức tối thiểu" emptyIcon="check" columns={[
              { key: 'name', label: 'Thuốc', render: (x) => <>{x.name} <Tag tone="bad">Sắp hết</Tag></> },
              { key: 'available', label: 'Khả dụng', num: true },
              { key: 'min_qty', label: 'Tối thiểu', num: true },
              { key: 'avg_daily_30d', label: 'TB/ngày (30 ngày)', num: true },
              { key: 'suggested_order', label: 'Đề xuất đặt', num: true, render: (x) => <><b>{x.suggested_order}</b> {x.unit}</> },
              { key: 'formula', label: 'Công thức', className: 'muted' },
            ]} />
          </Card>
          <Card title={`Cận date (mốc chung ${a.near_expiry_days.join('/')} ngày, có thể cấu hình riêng theo nhóm thuốc)`}>
            <Table rowKey={(x, i) => `${x.batch_id ?? x.batch_no}-${i}`} rows={a.near_expiry} empty="Không có lô cận date" emptyIcon="check" columns={[
              { key: 'drug_name', label: 'Thuốc' },
              { key: 'group', label: 'Nhóm' },
              { key: 'batch_no', label: 'Lô' },
              { key: 'expiry_date', label: 'Hạn' },
              { key: 'days_left', label: 'Còn (ngày)', num: true },
              { key: 'tier', label: 'Mốc', render: (x) => <Tag tone={x.tier <= 30 ? 'bad' : 'warn'}>≤ {x.tier} ngày</Tag> },
              { key: 'qty', label: 'SL', num: true },
              { key: 'value', label: 'Giá trị', num: true, render: (x) => money(x.value) },
              { key: 'advice', label: 'Đề xuất', className: 'muted' },
            ]} />
          </Card>
          <Card title="Đã hết hạn (khóa, không xuất được)">
            <Table rowKey={(x, i) => `${x.batch_id ?? x.batch_no}-${i}`} rows={a.expired} empty="Không có lô hết hạn" emptyIcon="check" columns={[
              { key: 'drug_name', label: 'Thuốc', render: (x) => <>{x.drug_name} <Tag tone="bad">Hết hạn - khóa</Tag></> },
              { key: 'batch_no', label: 'Lô' },
              { key: 'expiry_date', label: 'Hạn' },
              { key: 'qty', label: 'SL', num: true },
              { key: 'value', label: 'Giá trị', num: true, render: (x) => money(x.value) },
            ]} />
          </Card>
          <Card title="Nhắc việc khác">
            <p><Icon name="truck" size={16} /> {a.supplier_license.map((x) => `${x.name} (giấy phép đến ${x.license_expiry})`).join('; ') || 'Giấy phép nhà cung cấp còn hạn'}</p>
            <p><Icon name="receipt" size={16} /> {a.po_overdue.map((x) => `${x.code} (dự kiến ${x.expected_at})`).join('; ') || 'Không có đơn quá hạn giao'}</p>
            <p><Icon name="handshake" size={16} /> {a.contracts_expiring.map((x) => `${x.contract_no} - ${x.partner} (còn ${x.days_left} ngày)`).join('; ') || 'Không có hợp đồng sắp hết hạn'}</p>
          </Card>
        </>
      )}
    </Async>
  );
}
