// Sổ quỹ & ca: mở/chốt ca, phiếu thu chi, sổ quỹ (xuất S07-DN), đối soát giao dịch.
import { useState } from 'react';
import { useAction, useApi } from '../lib/hooks.js';
import { formData, readAsDataUrl } from '../lib/form.js';
import { date, money, today } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tabs, Tag, promptBox, toast } from '../ui/index.js';
import { fin } from './billing/common.js';

const SYSTEM = ['kiem_ke_thua', 'kiem_ke_thieu', 'dieu_chinh_ca', 'ban_goi', 'hoan_goi', 'phi_pos'];

export default function FinCashbook() {
  const { hasRole } = useSession();
  const isBook = hasRole('accountant') || hasRole('manager');
  const [tab, setTab] = useState('book');
  return (
    <div data-page="fin_cashbook">
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'book', label: 'Ca và sổ quỹ', icon: 'wallet' }, isBook && { key: 'recon', label: 'Đối soát', icon: 'refresh' }]} />
      {tab === 'recon' && isBook ? <Recon /> : <Book isBook={isBook} />}
    </div>
  );
}

function Book({ isBook }) {
  const [fund, setFund] = useState('cash');
  const cur = useApi('/api/finance/shifts/current');
  const cats = useApi('/api/finance/cashbook/categories');
  const bk = useApi('/api/finance/cashbook?fund=' + fund);
  const shifts = useApi('/api/finance/shifts');
  const reloadAll = () => { cur.reload(); bk.reload(); shifts.reload(); };
  const [open, opening] = useAction(async () => { await fin('/shifts/open', 'POST', { counter: 'Q1' }); }, { after: reloadAll });
  const [close, closing] = useAction(async (e) => {
    const r = await fin('/shifts/close', 'POST', formData(e.currentTarget));
    toast(`Đã chốt ca. Chênh lệch: ${money(r.diff)}`);
  }, { after: reloadAll });
  const [formKey, setFormKey] = useState(0);
  const [post, posting] = useAction(async (e) => {
    const form = e.currentTarget;
    const b = formData(form);
    if (!b.approval_id) delete b.approval_id;
    const file = form.elements.att.files[0];
    const r = await fin('/cashbook', 'POST', b);
    if (file) await fin('/attachments', 'POST', { ref_type: 'cashbook', ref_id: r.id, filename: file.name, content_base64: String(await readAsDataUrl(file)).split(',')[1] });
    toast('Đã ghi phiếu ' + r.code);
    setFormKey((n) => n + 1);
  }, { after: reloadAll });

  const s = cur.data?.shift;
  const options = cats.data
    ? Object.entries(cats.data).flatMap(([k, o]) => Object.entries(o).filter(([c]) => !SYSTEM.includes(c)).map(([c, n]) => [c, `${k === 'thu' ? 'Thu' : 'Chi'}: ${n}`]))
    : [];
  return (
    <>
      <Card title="Ca thu ngân" icon="timer">
        <Async state={cur}>{(c) => (c.shift ? (
          <>
            <Stats>
              <Stat label="Ca đang mở" value={`#${c.shift.id} · ${c.shift.counter}`} />
              <Stat label="Quỹ tiền mặt hiện tại" value={money(c.cash_balance)} />
            </Stats>
            <form className="toolbar" onSubmit={(e) => { e.preventDefault(); close(e); }}>
              <input type="number" name="counted_cash" min="0" placeholder="Tiền kiểm đếm thực tế" aria-label="Tiền kiểm đếm" required />
              <input name="explanation" className="grow" placeholder="Giải trình (bắt buộc nếu chênh lệch)" />
              <Button variant="danger" type="submit" icon="lock" busy={closing}>Chốt ca</Button>
            </form>
          </>
        ) : (
          <div className="toolbar"><Tag tone="warn">Chưa mở ca</Tag><Button variant="pri" icon="plus" busy={opening} onClick={open}>Mở ca (Q1)</Button></div>
        ))}</Async>
        {shifts.data && (
          <Table rows={shifts.data} empty={<Empty text="Chưa có ca nào" icon="timer" />} columns={[
            { key: 'id', label: 'Ca', render: (x) => `#${x.id} ${x.counter}` },
            { key: 'cashier_name', label: 'Thu ngân' },
            { key: 'opened_at', label: 'Mở', render: (x) => date(x.opened_at) },
            { key: 'closed_at', label: 'Chốt', render: (x) => date(x.closed_at) },
            { key: 'expected_cash', label: 'Kỳ vọng', num: true, render: (x) => (x.expected_cash == null ? '' : money(x.expected_cash)) },
            { key: 'counted_cash', label: 'Kiểm đếm', num: true, render: (x) => (x.counted_cash == null ? '' : money(x.counted_cash)) },
            { key: 'diff', label: 'Chênh', num: true, render: (x) => (x.diff ? <Tag tone="bad">{money(x.diff)}</Tag> : x.diff === 0 ? '0' : '') },
          ]} />
        )}
      </Card>

      <Card title="Phiếu thu / chi nội bộ" icon="receipt">
        <form key={formKey} onSubmit={(e) => { e.preventDefault(); post(e); }}>
          <FormGrid>
            <Field label="Loại"><Select name="kind" options={{ thu: 'Thu', chi: 'Chi' }} /></Field>
            <Field label="Quỹ"><Select name="fund" options={isBook ? { cash: 'Tiền mặt', bank: 'Tiền gửi' } : { cash: 'Tiền mặt' }} /></Field>
            <Field label="Danh mục"><Select name="category" required placeholder="-- Chọn danh mục --" options={options} /></Field>
            <Field label="Số tiền (₫)"><input type="number" name="amount" min="1" required /></Field>
            <Field label="Diễn giải"><input name="memo" required /></Field>
            <Field label="Mã duyệt (chi vượt hạn mức)"><input type="number" name="approval_id" /></Field>
            <Field label="Chứng từ (PDF/PNG/JPG)"><input type="file" name="att" accept=".pdf,.png,.jpg,.jpeg" /></Field>
          </FormGrid>
          <div className="toolbar"><Button variant="pri" type="submit" icon="save" busy={posting}>Ghi sổ</Button></div>
        </form>
      </Card>

      <Card title="Sổ quỹ" icon="log">
        <div className="toolbar">
          <Select aria-label="Quỹ" value={fund} onChange={(e) => setFund(e.target.value)} options={{ cash: 'Tiền mặt', bank: 'Tiền gửi ngân hàng' }} />
          {isBook && <a href={`/api/finance/cashbook/export?fund=${fund}`} target="_blank" rel="noopener"><Icon name="download" size={16} /> Xuất sổ quỹ (S07-DN, CSV)</a>}
          {bk.data && <span className="muted">{bk.data.from} → {bk.data.to}</span>}
        </div>
        <Async state={bk}>{(d) => (
          <>
            <Stats>
              <Stat label="Đầu kỳ" value={money(d.opening)} />
              <Stat label="Thu" value={money(d.thu)} />
              <Stat label="Chi" value={money(d.chi)} />
              <Stat label="Cuối kỳ" value={<b>{money(d.closing)}</b>} />
            </Stats>
            <Table rows={d.rows} empty={<Empty text="Chưa có phát sinh trong kỳ" icon="wallet" />} columns={[
              { key: 'occurred_at', label: 'Ngày', render: (x) => date(x.occurred_at) },
              { key: 'code', label: 'Số CT' },
              { key: 'memo', label: 'Diễn giải', render: (x) => <>{x.memo || ''} <span className="muted">[{x.category}]</span></> },
              { key: 'thu', label: 'Thu', num: true, render: (x) => (x.kind === 'thu' ? money(x.amount) : '') },
              { key: 'chi', label: 'Chi', num: true, render: (x) => (x.kind === 'chi' ? money(x.amount) : '') },
              { key: 'balance', label: 'Tồn', num: true, render: (x) => money(x.balance) },
            ]} />
          </>
        )}</Async>
        <p className="muted">Sổ quỹ chỉ thêm, không sửa/xóa; sai sót được điều chỉnh bằng bút toán có duyệt.</p>
      </Card>
    </>
  );
}

function Recon() {
  const [from, setFrom] = useState(today().slice(0, 8) + '01');
  const [to, setTo] = useState(today());
  const [range, setRange] = useState({ from, to });
  const pend = useApi('/api/finance/reconciliation?status=pending');
  const sm = useApi(`/api/finance/reconciliation/summary?from=${range.from}&to=${range.to}`);
  const reload = () => { pend.reload(); sm.reload(); };
  const [confirm] = useAction(async (x) => { await fin(`/reconciliation/${x.id}/confirm`, 'POST', {}); }, { ok: 'Đã xác nhận', after: reload });
  const [reject] = useAction(async (x) => {
    const note = await promptBox('Lý do từ chối (≥ 5 ký tự)', { required: true, title: 'Từ chối' });
    if (!note) return;
    await fin(`/reconciliation/${x.id}/reject`, 'POST', { note });
    toast('Đã từ chối');
    reload();
  });
  const [link] = useAction(async (x) => {
    const rid = await promptBox('Số id phiếu thu cần khớp', { required: true, type: 'number', title: 'Khớp vào phiếu' });
    if (!rid) return;
    await fin(`/reconciliation/bank-tx/${x.id}/link`, 'POST', { receipt_id: Number(rid) });
    toast('Đã khớp, chờ người khác xác nhận');
    reload();
  });
  const [posSettle] = useAction(async () => {
    const r = await fin('/reconciliation/pos-settle', 'POST', range);
    toast(`Đã ghi nhận phí POS ${money(r.total)}`);
    reload();
  });
  return (
    <>
      <div className="toolbar">
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Từ ngày" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Đến ngày" />
        <Button icon="refresh" onClick={() => { setRange({ from, to }); }}>Xem kỳ</Button>
        <a href={`/api/finance/reconciliation/minutes?from=${range.from}&to=${range.to}`} target="_blank" rel="noopener"><Icon name="download" size={16} /> Xuất biên bản đối soát</a>
      </div>
      <Async state={sm}>{(d) => (
        <>
          <Stats>
            <Stat label="Giao dịch ngân hàng" value={d.bank_tx} />
            <Stat label="Tỷ lệ tự khớp" value={d.auto_match_rate == null ? '-' : d.auto_match_rate + '%'} />
            <Stat label="Thừa (chưa khớp phiếu)" value={money(d.excess_amount)} />
            <Stat label="Thiếu (chưa có giao dịch NH)" value={money(d.missing_amount)} />
            <Stat label="Phí POS chưa ghi nhận" value={money(d.pos_fee_unsettled.fee)} />
          </Stats>
          <Card title="Chờ xác nhận (CK/QR nhập tay)">
            <Async state={pend}>{(rows) => (
              <Table rows={rows} empty={<Empty text="Không có khoản nào chờ xác nhận" icon="check" />} columns={[
                { key: 'kind', label: 'Loại', render: (x) => (x.kind === 'payment' ? 'Thanh toán' : 'Tạm ứng') },
                { key: 'receipt_code', label: 'Phiếu', render: (x) => x.receipt_code || '' },
                { key: 'tx_ref', label: 'Mã GD', render: (x) => x.tx_ref || '' },
                { key: 'amount', label: 'Số tiền', num: true, render: (x) => money(x.amount) },
                { key: 'entered_by_name', label: 'Người nhập', render: (x) => x.entered_by_name || '' },
                { key: 'act', label: '', render: (x) => (
                  <>
                    <Button variant="pri" icon="check" onClick={() => confirm(x)}>Xác nhận</Button>{' '}
                    <Button variant="danger" icon="x" onClick={() => reject(x)}>Từ chối</Button>
                  </>
                ) },
              ]} />
            )}</Async>
            <p className="muted">Người xác nhận phải khác người nhập. Chưa đối soát thì chưa tính là đã thu và chưa xuất được hóa đơn. Bản ghi đã đối soát bị khóa.</p>
          </Card>
          <Card title="Giao dịch ngân hàng chưa khớp phiếu (thừa)">
            <Table rows={d.unmatched} empty={<Empty text="Không có giao dịch thừa" icon="check" />} columns={[
              { key: 'tx_ref', label: 'Mã GD' },
              { key: 'content', label: 'Nội dung', render: (x) => x.content || '' },
              { key: 'amount', label: 'Số tiền', num: true, render: (x) => money(x.amount) },
              { key: 'act', label: '', render: (x) => <Button icon="handshake" onClick={() => link(x)}>Khớp vào phiếu</Button> },
            ]} />
          </Card>
          <Card title="Ghi nhận trong hệ thống nhưng chưa có giao dịch ngân hàng (thiếu)">
            <Table rows={d.missing} rowKey={(x, i) => x.voucher_no ?? i} empty={<Empty text="Không có khoản thiếu" icon="check" />} columns={[
              { key: 'voucher_no', label: 'Số CT' },
              { key: 'receipt_code', label: 'Phiếu' },
              { key: 'ref_code', label: 'Mã GD', render: (x) => x.ref_code || '' },
              { key: 'amount', label: 'Số tiền', num: true, render: (x) => money(x.amount) },
            ]} />
          </Card>
          <Card title="Phí POS">
            <div className="toolbar">
              <Button icon="banknote" disabled={!d.pos_fee_unsettled.fee} onClick={posSettle}>Ghi nhận {money(d.pos_fee_unsettled.fee)} phí POS thành chi phí</Button>
            </div>
          </Card>
        </>
      )}</Async>
    </>
  );
}
