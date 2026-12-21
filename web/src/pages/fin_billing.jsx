// Thu ngân: tìm bệnh nhân/lượt khám -> các khoản, phần BHYT, phần người bệnh trả -> thu -> in phiếu.
// Hộp nhập dùng Modal; cửa sổ in dùng printHtml + esc (billing/receiptPrint.js).
import { useState } from 'react';
import { useAction, useApi, useDebounced } from '../lib/hooks.js';
import { money, today } from '../lib/format.js';
import { Async, Button, Table, Tag, Icon } from '../ui/index.js';
import { fin, PAYER } from './billing/common.js';
import VisitBilling from './billing/VisitBilling.jsx';
import ReceiptPanel from './billing/ReceiptPanel.jsx';
import ApprovalsPanel from './billing/ApprovalsPanel.jsx';

export default function FinBilling() {
  const [q, setQ] = useState('');
  const [date, setDate] = useState(today());
  const [all, setAll] = useState(false);
  const [vid, setVid] = useState(null);
  const [policyId, setPolicyId] = useState('');
  const [rid, setRid] = useState(null);
  const [tick, setTick] = useState(0);                 // đổi để tải lại phần thu tiền / phê duyệt
  const dq = useDebounced(q.trim(), 300);
  const shift = useApi('/api/finance/shifts/current');
  const listUrl = `/api/finance/visits?date=${all ? 'all' : (date || today())}${dq ? '&q=' + encodeURIComponent(dq) : ''}`;
  const list = useApi(listUrl);

  const [open, opening] = useAction(async () => { await fin('/shifts/open', 'POST', { counter: 'Q1' }); }, {
    ok: 'Đã mở ca', after: () => { shift.reload(); setTick((n) => n + 1); },
  });
  const openVisit = (id) => { setPolicyId(''); setVid(id); setRid(null); };
  // Enter / nút Tìm: tải ngay, nếu chỉ có một lượt khám thì mở luôn
  const [search] = useAction(async () => {
    const rows = await fin(`/visits?date=${all ? 'all' : (date || today())}${q.trim() ? '&q=' + encodeURIComponent(q.trim()) : ''}`);
    list.setData(rows);
    if (rows.length === 1) openVisit(rows[0].id);
  });
  const cur = shift.data?.shift;

  return (
    <div data-page="fin_billing">
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); search(); }}>
        {cur
          ? <Tag tone="ok"><Icon name="check" size={14} /> Ca #{cur.id} · quầy {cur.counter} · quỹ {money(shift.data.cash_balance)}</Tag>
          : shift.data && <><Tag tone="warn"><Icon name="alert-triangle" size={14} /> Chưa mở ca</Tag> <Button variant="pri" icon="plus" busy={opening} onClick={open}>Mở ca (Q1)</Button></>}
        <input className="grow" type="search" placeholder="Tìm tên/mã bệnh nhân, mã lượt khám" aria-label="Tìm bệnh nhân hoặc lượt khám" autoComplete="off" autoFocus
          value={q} onChange={(e) => setQ(e.target.value)} />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Ngày khám" />
        <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Mọi ngày</label>
        <Button variant="ghost" type="submit" icon="search">Tìm</Button>
      </form>

      <div className="card">
        <Async state={list}>{(rows) => (
          <Table rows={rows} empty="Không có lượt khám phù hợp" emptyIcon="search" columns={[
            { key: 'code', label: 'Mã lượt' },
            { key: 'patient_name', label: 'Người bệnh', render: (v) => <>{v.patient_name} <span className="muted">{v.patient_code || ''}</span></> },
            { key: 'payer', label: 'Đối tượng', render: (v) => PAYER[v.payer] || v.payer },
            { key: 'status', label: 'Trạng thái' },
            { key: 'receipts', label: 'Phiếu thu', num: true },
            { key: 'act', label: '', render: (v) => <Button variant="pri" icon="banknote" onClick={() => openVisit(v.id)}>Thu tiền</Button> },
          ]} />
        )}</Async>
      </div>

      {vid && (
        <VisitBilling id={vid} policyId={policyId} setPolicyId={setPolicyId} shift={cur} reloadKey={tick}
          onShift={() => shift.reload()} onReceipt={(id) => setRid(id)} />
      )}
      {rid && <ReceiptPanel key={rid} id={rid} onChanged={() => { shift.reload(); setTick((n) => n + 1); }} onRefundRequested={() => setTick((n) => n + 1)} />}
      <ApprovalsPanel refreshKey={tick} />
    </div>
  );
}
