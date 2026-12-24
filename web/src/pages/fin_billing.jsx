// Thu ngân: tìm bệnh nhân/lượt khám -> các khoản, phần BHYT, phần người bệnh trả -> thu -> in phiếu.
// Hộp nhập dùng Modal; cửa sổ in dùng printHtml + esc (billing/receiptPrint.js).
import { useState } from 'react';
import { useAction, useApi, useDebounced } from '../lib/hooks.js';
import { money, today } from '../lib/format.js';
import { api } from '../lib/api.js';
import { cleanScan, useScanner } from '../lib/scanner.js';
import { Async, Button, Card, Table, Tag, Icon, confirmBox, toast } from '../ui/index.js';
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

  // Quẹt mã voucher (đầu đọc mã vạch giả bàn phím): đang mở hóa đơn thì áp dụng vào hóa đơn đó; chưa mở thì tra mã -> khách -> lượt khám hôm nay chưa thu.
  // Mã không phải voucher (vd. mã bệnh nhân quẹt vào ô tìm) thì coi như gõ vào ô tìm.
  const [scan, setScan] = useState(null);
  const onScanned = async (raw) => {
    const code = cleanScan(raw).toUpperCase();
    if (vid) { setScan({ code, seq: Date.now() }); return; }
    let l;
    try { l = await api('/api/finance/vouchers/lookup?code=' + encodeURIComponent(code), 'GET', undefined, { quiet: true }); }
    catch {
      const text = cleanScan(raw);
      setQ(text);
      try {
        const rows = await fin(`/visits?date=${all ? 'all' : (date || today())}&q=${encodeURIComponent(text)}`);
        list.setData(rows);
        if (rows.length === 1) openVisit(rows[0].id);
      } catch { /* đã có thông báo lỗi */ }
      return;
    }
    if (l.auto) { toast('Đây là khuyến mãi tự áp dụng, không cần quẹt mã.', true); return; }
    const who = l.patient ? l.patient.full_name : null;
    if (l.visits.length === 1) { openVisit(l.visits[0].id); setScan({ code, seq: Date.now() }); toast(`Voucher của ${who}: mở lượt khám ${l.visits[0].code}`); }
    else if (l.visits.length > 1) toast(`Voucher của ${who}: hôm nay có ${l.visits.length} lượt khám chưa thu. Chọn lượt cần thu rồi quẹt lại.`, true);
    else if (who) toast(`Voucher của ${who} nhưng hôm nay chưa có lượt khám nào cần thu.`, true);
    else toast('Mở hóa đơn cần thu rồi quẹt lại mã này.', true);
  };
  useScanner(onScanned);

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
          onShift={() => shift.reload()} onReceipt={(id) => setRid(id)} scan={scan} onScanUsed={() => setScan(null)} />
      )}
      {rid && <ReceiptPanel key={rid} id={rid} onChanged={() => { shift.reload(); setTick((n) => n + 1); }} onRefundRequested={() => setTick((n) => n + 1)} />}
      <ApprovalsPanel refreshKey={tick} />
      <ReferralPayouts onPaid={() => shift.reload()} />
    </div>
  );
}

// Thưởng giới thiệu bằng tiền mặt chờ chi (CRM, chỉ khách hàng): chi = phiếu chi sổ quỹ của ca. Không có khoản nào thì ẩn.
function ReferralPayouts({ onPaid }) {
  const list = useApi('/api/finance/referral-rewards');
  const [pay, paying] = useAction(async (x) => {
    if (!(await confirmBox(`Chi ${money(x.reward_vnd)} thưởng giới thiệu cho ${x.referrer_name} (${x.referrer_code})? Kiểm tra đúng người trước khi đưa tiền.`, { okText: 'Chi tiền' }))) return;
    const r = await fin(`/referral-rewards/${x.id}/pay`, 'POST');
    toast(`Đã chi ${money(r.amount)}, phiếu chi ${r.voucher_no}`);
  }, { after: () => { list.reload(); onPaid?.(); } });
  if (!list.data?.length) return null;
  return (
    <Card title="Thưởng giới thiệu chờ chi" icon="handshake" id="ref-payouts">
      <Table rows={list.data} columns={[
        { key: 'referrer', label: 'Người giới thiệu', render: (x) => <>{x.referrer_name} <span className="muted">{x.referrer_code}</span></> },
        { key: 'referee', label: 'Khách mới', render: (x) => <span className="muted">{x.referee_code}</span> },
        { key: 'source_ref', label: 'Tính theo', render: (x) => `${x.source_ref} (${x.pct}% của ${money(x.base_vnd)})` },
        { key: 'reward_vnd', label: 'Số tiền', num: true, render: (x) => money(x.reward_vnd) },
        { key: 'act', label: '', render: (x) => <Button variant="pri" icon="banknote" busy={paying} data-pay-ref={x.id} onClick={() => pay(x)}>Chi tiền</Button> },
      ]} />
    </Card>
  );
}
