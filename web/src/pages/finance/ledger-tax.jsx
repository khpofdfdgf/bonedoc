// Sổ cái & thuế: lãi lỗ + ngân sách, thuế (GTGT tạm tính, TNDN tạm tính, bảng kê đầu ra/đầu vào, thuế suất theo dịch vụ).
// Mọi số liệu thuế là TẠM TÍNH, tham khảo; kế toán xác nhận trước khi kê khai.
import { useState } from 'react';
import { formData } from '../../lib/form.js';
import { date, money, today } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../../ui/index.js';
import { AsyncAll, CsvButton, FIN, Note, fin } from './common.jsx';

const STATUS = { over: 'Vượt', warn: 'Sắp hết', ok: 'Trong mức', none: 'Chưa đặt' };
const StatusTag = ({ s }) => <Tag tone={s === 'over' ? 'bad' : s === 'warn' ? 'warn' : s === 'ok' ? 'ok' : undefined}>{STATUS[s] || s}</Tag>;
const pct = (x) => (x == null ? '' : `${x > 0 ? '+' : ''}${x}%`);
const m = (v) => money(v);
const clean = (b, keys) => { const o = { ...b }; for (const k of keys) if (!o[k]) delete o[k]; return o; };

// ---------------- Lãi lỗ & ngân sách
export function Pnl({ q }) {
  const [cmp, setCmp] = useState('prev');
  const [cc, setCc] = useState('');
  const [month, setMonth] = useState(today().slice(0, 7));
  const pnl = useApi(`${FIN}/reports/pnl?${q}&compare=${cmp}${cc ? '&cost_center=' + encodeURIComponent(cc) : ''}`);
  const cents = useApi(FIN + '/cost-centers');
  const bud = useApi(`${FIN}/reports/budget?month=${month}`);
  const bl = useApi(`${FIN}/budgets?month=${month}`);
  const [exp, setExp] = useState(null);
  return (
    <>
      <Toolbar>
        <Select value={cmp} onChange={(e) => setCmp(e.target.value)} aria-label="So sánh" options={{ prev: 'So với kỳ trước', yoy: 'So với cùng kỳ năm trước' }} />
        <Select value={cc} onChange={(e) => setCc(e.target.value)} aria-label="Trung tâm chi phí" placeholder="Mọi trung tâm chi phí"
          options={(cents.data || []).filter((c) => c.active).map((c) => [c.code, c.name])} />
        <CsvButton url={`/reports/pnl?${q}&compare=${cmp}`} name="ket-qua-kinh-doanh.csv" />
      </Toolbar>
      <Async state={pnl}>{(r) => (
        <>
          <Stats>
            <Stat label="Doanh thu thuần" value={m(r.net_revenue)} />
            <Stat label="Giá vốn" value={m(r.cogs)} />
            <Stat label="Chi phí" value={m(r.total_expense)} />
            <Stat label="Lợi nhuận" value={<b>{m(r.profit)}</b>} />
          </Stats>
          <Card title={<>Kết quả kinh doanh {r.previous && <span className="muted">(so với {r.previous.from} → {r.previous.to})</span>}</>}>
            <Table rowKey={(_, i) => i} rows={r.comparison} columns={[
              { key: 'label', label: 'Khoản mục' },
              { key: 'current', label: 'Kỳ này', num: true, render: (x) => m(x.current) },
              { key: 'previous', label: 'Kỳ so sánh', num: true, render: (x) => (x.previous == null ? '' : m(x.previous)) },
              { key: 'diff', label: 'Chênh lệch', num: true, render: (x) => (x.diff == null ? '' : m(x.diff)) },
              { key: 'pct', label: '%', num: true, render: (x) => pct(x.pct) },
            ]} />
            <p className={'tag ' + (r.budget.over ? 'bad' : r.budget.warn ? 'warn' : 'ok')}>
              Ngân sách các tháng trong kỳ: {m(r.budget.amount)} · thực chi {m(r.budget.actual)}{r.budget.used_pct != null ? ` (${r.budget.used_pct}%)` : ''}{r.budget.over ? ' · VƯỢT NGÂN SÁCH' : ''}
            </p>
            {r.notes.map((n, i) => <Note key={i}>{n}</Note>)}
          </Card>
          <Card title="Chi phí theo khoản mục">
            <Table rowKey="category" rows={r.expenses} columns={[
              { key: 'label', label: 'Khoản mục' }, { key: 'class', label: 'Nhóm' },
              { key: 'total', label: 'Số tiền', num: true, render: (x) => m(x.total) },
              { key: 'act', label: '', render: (x) => (x.category === 'khau_hao' ? null
                : <Button variant="ghost" icon="search" iconSize={14} onClick={() => setExp(x.category)}>Phiếu chi</Button>) },
            ]} />
            {exp && <Expenses key={exp} category={exp} q={q} cc={cc} />}
          </Card>
        </>
      )}</Async>
      <Card title="Ngân sách tháng" actions={<input type="month" value={month} onChange={(e) => setMonth(e.target.value || month)} aria-label="Tháng ngân sách" />}>
        <AsyncAll states={[bud, bl]}>{(b, l) => <Budget key={month} month={month} bud={b} bl={l} reload={() => { bud.reload(); bl.reload(); pnl.reload(); }} />}</AsyncAll>
      </Card>
    </>
  );
}

function Expenses({ category, q, cc }) {
  const st = useApi(`${FIN}/reports/expenses?${q}&category=${encodeURIComponent(category)}${cc ? '&cost_center=' + encodeURIComponent(cc) : ''}`);
  return (
    <Async state={st}>{(x) => (
      <Table rowKey={(_, i) => i} rows={x.rows} columns={[
        { key: 'code', label: 'Số phiếu chi' }, { key: 'occurred_at', label: 'Ngày', render: (y) => date(y.occurred_at) },
        { key: 'memo', label: 'Diễn giải' }, { key: 'cost_center', label: 'Trung tâm' },
        { key: 'amount', label: 'Số tiền', num: true, render: (y) => m(y.amount) },
        { key: 'att', label: 'Chứng từ', render: (y) => (y.attachments.length
          ? y.attachments.map((a, i) => <span key={a.id}>{i > 0 && ', '}<a href={`${FIN}/attachments/${a.id}`} target="_blank" rel="noopener">{a.filename}</a></span>)
          : <span className="muted">chưa đính kèm</span>) },
      ]} />
    )}</Async>
  );
}

function Budget({ month, bud, bl, reload }) {
  const saved = Object.fromEntries(bl.items.filter((x) => !x.cost_center).map((x) => [x.category, x.amount]));
  const [save, saving] = useAction(async (items) => fin('/budgets', 'PUT', { month, items }), { ok: 'Đã lưu ngân sách', after: reload });
  const submit = (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    const items = Object.entries(f).filter(([, v]) => v !== '' && v != null).map(([category, amount]) => ({ category, amount: Number(amount) }));
    if (!items.length) { toast('Nhập ít nhất một khoản ngân sách', true); return; }
    save(items);
  };
  return (
    <>
      {bud.alerts.map((a, i) => <p key={i} className={'tag ' + (a.status === 'over' ? 'bad' : 'warn')}><Icon name="alert-triangle" size={14} /> {a.message}</p>)}
      <Table rowKey={(_, i) => i} rows={bud.rows} columns={[
        { key: 'label', label: 'Danh mục' }, { key: 'cost_center', label: 'Trung tâm' },
        { key: 'budget', label: 'Ngân sách', num: true, render: (x) => (x.budget == null ? '' : m(x.budget)) },
        { key: 'actual', label: 'Thực chi', num: true, render: (x) => m(x.actual) },
        { key: 'used_pct', label: '% dùng', num: true, render: (x) => (x.used_pct == null ? '' : x.used_pct + '%') },
        { key: 'status', label: 'Trạng thái', render: (x) => <StatusTag s={x.status} /> },
      ]} />
      <form onSubmit={submit}>
        <FormGrid>
          {bl.categories.map((c) => <Field key={c} label={c}><input type="number" min="0" name={c} defaultValue={saved[c] ?? ''} placeholder="Chưa đặt" /></Field>)}
        </FormGrid>
        <Toolbar>
          <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu ngân sách tháng</Button>
          <CsvButton url={'/reports/budget?month=' + month} name={`ngan-sach-${month}.csv`} />
        </Toolbar>
      </form>
    </>
  );
}

// ---------------- Thuế
export function Tax({ q }) {
  const [per, setPer] = useState(today().slice(0, 7));
  const [perIn, setPerIn] = useState(per);
  const o = useApi(`${FIN}/tax/output?${q}`);
  const inp = useApi(`${FIN}/tax/input?${q}`);
  const rates = useApi(FIN + '/tax/rates');
  const svcs = useApi(FIN + '/services');
  const vr = useApi(`${FIN}/tax/vat-return?period=${encodeURIComponent(per)}`);
  const quarter = Math.ceil(Number(per.slice(5, 7) || 1) / 3);
  const cit = useApi(`${FIN}/tax/cit-estimate?year=${per.slice(0, 4)}&quarter=${quarter}`);   // lỗi (kỳ dạng quý...) thì bỏ qua khối này
  const reloadIn = () => inp.reload();
  const reloadRates = () => rates.reload();
  return (
    <>
      <Card title="Tờ khai GTGT tạm tính" actions={
        <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setPer(perIn.trim() || per); }}>
          <input value={perIn} onChange={(e) => setPerIn(e.target.value)} size={9} aria-label="Kỳ tính thuế" title="YYYY-MM hoặc YYYY-Qn" />
          <Button variant="ghost" type="submit" icon="refresh">Xem kỳ</Button>
        </form>}>
        <Async state={vr}>{(v) => (
          <>
            <Stats>
              <Stat label="Thuế đầu ra" value={m(v.output.vat)} />
              <Stat label="Thuế đầu vào được khấu trừ" value={m(v.input.deductible_vat)} />
              <Stat label="Phải nộp" value={<b>{m(v.payable)}</b>} />
              <Stat label="Còn được khấu trừ" value={m(v.carry_forward)} />
            </Stats>
            <Table rowKey={(_, i) => i} rows={v.output.rows} columns={[
              { key: 'label', label: 'Thuế suất' }, { key: 'net', label: 'Doanh số chưa thuế', num: true, render: (x) => m(x.net) }, { key: 'vat', label: 'Thuế GTGT', num: true, render: (x) => m(x.vat) },
            ]} />
            <Toolbar><CsvButton url={'/tax/vat-return?period=' + encodeURIComponent(per)} name={`gtgt-${per}.csv`} /></Toolbar>
            {v.notes.map((n, i) => <Note key={i}>{n}</Note>)}
            <Note>{v.note}</Note>
          </>
        )}</Async>
      </Card>
      {cit.data && (
        <Card title={`Thuế TNDN tạm tính (${cit.data.quarter ? 'quý ' + cit.data.quarter : 'năm'}/${cit.data.year})`}>
          <Stats>
            <Stat label="Lợi nhuận trước thuế" value={m(cit.data.profit_before_tax)} />
            <Stat label={`Thuế tạm tính (${cit.data.rate * 100}%)`} value={<b>{m(cit.data.cit_estimate)}</b>} />
            <Stat label="Lũy kế từ đầu năm" value={m(cit.data.ytd.cit_estimate)} />
          </Stats>
          {cit.data.notes.map((n, i) => <Note key={i}>{n}</Note>)}
          <Note>{cit.data.note}</Note>
        </Card>
      )}
      <Card title="Bảng kê hóa đơn đầu ra">
        <Async state={o}>{(d) => (
          <>
            <Stats>
              <Stat label="Số hóa đơn" value={d.totals.count} />
              <Stat label="Tổng giá trị" value={m(d.totals.total)} />
              <Stat label="Thuế GTGT" value={m(d.totals.vat)} />
              <Stat label="Lệch dòng/tiêu đề" value={<Tag tone={d.mismatches.length ? 'bad' : 'ok'}>{d.mismatches.length}</Tag>} />
            </Stats>
            <Table rowKey={(_, i) => i} rows={d.invoices} empty="Không có hóa đơn đầu ra trong kỳ" emptyIcon="invoice" columns={[
              { key: 'sn', label: 'Ký hiệu - số', render: (i) => `${i.symbol}-${i.number}` },
              { key: 'issued_at', label: 'Ngày', render: (i) => (i.issued_at || '').slice(0, 10) },
              { key: 'kind', label: 'Loại' },
              { key: 'buyer', label: 'Người mua', render: (i) => i.buyer_org || i.buyer_name || '' },
              { key: 'net', label: 'Chưa thuế', num: true, render: (i) => m(i.net) },
              { key: 'vat_amount', label: 'Thuế GTGT', num: true, render: (i) => m(i.vat_amount) },
              { key: 'total', label: 'Tổng', num: true, render: (i) => m(i.total) },
            ]} />
            <Toolbar><CsvButton url={'/tax/output?' + q} name="hoa-don-dau-ra.csv" /></Toolbar>
            {d.notes.map((n, i) => <Note key={i}>{n}</Note>)}
          </>
        )}</Async>
      </Card>
      <Card title="Bảng kê hóa đơn đầu vào">
        <InputInvoiceForm done={reloadIn} />
        <Async state={inp}>{(d) => (
          <>
            <Table rowKey={(_, i) => i} rows={d.rows} empty="Chưa có hóa đơn đầu vào" emptyIcon="invoice" columns={[
              { key: 'invoice_date', label: 'Ngày' },
              { key: 'sn', label: 'Ký hiệu - số', render: (x) => `${x.invoice_symbol || ''} ${x.invoice_no}` },
              { key: 'supplier_name', label: 'Nhà cung cấp' },
              { key: 'net', label: 'Chưa thuế', num: true, render: (x) => m(x.net) },
              { key: 'vat', label: 'Thuế', num: true, render: (x) => m(x.vat) },
              { key: 'deductible', label: 'Khấu trừ', render: (x) => <Tag tone={x.deductible ? 'ok' : undefined}>{x.deductible ? 'Có' : 'Không'}</Tag> },
            ]} />
            <Toolbar><CsvButton url={'/tax/input?' + q} name="hoa-don-dau-vao.csv" /></Toolbar>
          </>
        )}</Async>
      </Card>
      <Card title="Thuế suất GTGT theo dịch vụ">
        <AsyncAll states={[svcs, rates]}>{(sv, rt) => (
          <>
            <RateForm services={sv.services} done={reloadRates} />
            <Table rowKey={(_, i) => i} rows={rt} empty="Chưa có thuế suất riêng" emptyIcon="percent" columns={[
              { key: 'svc', label: 'Dịch vụ', render: (x) => `${x.service_code} · ${x.service_name}` },
              { key: 'rate', label: 'Thuế suất', render: (x) => (x.rate == null ? 'KCT' : `${Math.round(x.rate * 1000) / 10}%`) },
              { key: 'valid_from', label: 'Từ' }, { key: 'valid_to', label: 'Đến' }, { key: 'note', label: 'Ghi chú' },
            ]} />
            <Note>Khám chữa bệnh không chịu thuế GTGT (Luật Thuế GTGT 48/2024/QH15, Điều 5). Bản ghi có hiệu lực mới nhất được ưu tiên; sổ thuế suất chỉ thêm, không sửa.</Note>
          </>
        )}</AsyncAll>
      </Card>
    </>
  );
}

function InputInvoiceForm({ done }) {
  const [save, saving] = useAction(async (b) => fin('/tax/input', 'POST', b), { ok: 'Đã thêm hóa đơn đầu vào', after: done });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = formData(f);
    b.net = Number(b.net);
    b.vat_rate = b.vat_rate === '' ? null : Number(b.vat_rate);
    b.deductible = Number(b.deductible);
    if (await save(clean(b, ['supplier_tax_code', 'invoice_symbol', 'memo']))) f.reset();
  };
  return (
    <form onSubmit={submit}>
      <FormGrid>
        <Field label="Nhà cung cấp"><input name="supplier_name" required /></Field>
        <Field label="MST"><input name="supplier_tax_code" inputMode="numeric" /></Field>
        <Field label="Ký hiệu"><input name="invoice_symbol" /></Field>
        <Field label="Số hóa đơn"><input name="invoice_no" required /></Field>
        <Field label="Ngày"><input type="date" name="invoice_date" defaultValue={today()} required /></Field>
        <Field label="Giá trị chưa thuế (₫)"><input type="number" name="net" required /></Field>
        <Field label="Thuế suất"><Select name="vat_rate" defaultValue="0.1" options={[['0.1', '10%'], ['0.08', '8%'], ['0.05', '5%'], ['0', '0%'], ['', 'Không chịu thuế']]} /></Field>
        <Field label="Được khấu trừ"><Select name="deductible" defaultValue="1" options={[['1', 'Có'], ['0', 'Không']]} /></Field>
        <Field label="Ghi chú"><input name="memo" /></Field>
      </FormGrid>
      <Toolbar><Button variant="pri" type="submit" icon="plus" busy={saving}>Thêm hóa đơn đầu vào</Button></Toolbar>
    </form>
  );
}

function RateForm({ services, done }) {
  const [save, saving] = useAction(async (b) => fin('/tax/rates', 'POST', b), { ok: 'Đã thêm thuế suất', after: done });
  const submit = (e) => {
    e.preventDefault();
    const b = formData(e.currentTarget);
    b.service_id = Number(b.service_id);
    b.rate = b.rate === '' ? null : Number(b.rate);
    save(clean(b, ['valid_to', 'note']));
  };
  return (
    <form onSubmit={submit}>
      <FormGrid>
        <Field label="Dịch vụ"><Select name="service_id" required options={services.map((s) => [s.id, `${s.code} · ${s.name}`])} /></Field>
        <Field label="Thuế suất"><Select name="rate" options={[['', 'Không chịu thuế (khám chữa bệnh)'], ['0', '0%'], ['0.05', '5%'], ['0.08', '8%'], ['0.1', '10%']]} /></Field>
        <Field label="Hiệu lực từ"><input type="date" name="valid_from" defaultValue={today()} required /></Field>
        <Field label="Đến (tùy chọn)"><input type="date" name="valid_to" /></Field>
        <Field label="Ghi chú"><input name="note" /></Field>
      </FormGrid>
      <Toolbar><Button variant="pri" type="submit" icon="save" busy={saving}>Thêm thuế suất</Button></Toolbar>
    </form>
  );
}
