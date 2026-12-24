// Thu tiền một lượt khám: các khoản, phần BHYT / bên thứ ba / người bệnh, giảm giá có giới hạn, lập phiếu thu, in phiếu.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, toast } from '../../ui/index.js';
import { fin, METHODS, numOrU, RECEIPT_STATE, stateOf } from './common.js';
import { printReceipt } from './receiptPrint.js';
import QrScan from '../reception/QrScan.jsx';
import { cleanScan } from '../../lib/scanner.js';

const BLANK = { method: 'cash', amount: '', tendered: '', ref: '', bank: '', card_last4: '', voucher_code: '', discount_pct: '', discount_reason: '', approval_id: '', to_debt: false };

// scan: { code, seq } mã voucher vừa quẹt (đầu đọc cắm USB hoặc camera) ở trang Thu ngân: tự điền và kiểm tra ngay; onScanUsed báo đã xử lý.
export default function VisitBilling({ id, policyId, setPolicyId, shift, onShift, onReceipt, reloadKey, scan, onScanUsed }) {
  const st = useApi(`/api/finance/visits/${id}/billing${policyId ? '?policy_id=' + policyId : ''}#${reloadKey}`);
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [id]);
  return (
    <div ref={ref}>
      <Async state={st}>{(b) => (
        <Billing key={id} id={id} b={b} policyId={policyId} setPolicyId={setPolicyId} shift={shift} onShift={onShift}
          onReceipt={onReceipt} reload={st.reload} scan={scan} onScanUsed={onScanUsed} />
      )}</Async>
    </div>
  );
}

function Billing({ id, b, policyId, setPolicyId, shift, onShift, onReceipt, reload, scan, onScanUsed }) {
  // Gói đã mua của bệnh nhân và hợp đồng công ty (chỉ khi chưa có phiếu / bên thứ ba): lỗi thì bỏ qua như trang cũ
  const [packs, setPacks] = useState([]);
  const [contracts, setContracts] = useState([]);
  const [contractId, setContractId] = useState('');
  useEffect(() => {
    let live = true;
    api('/api/finance/package-sales?patient_id=' + b.patient.id, 'GET', undefined, { quiet: true }).catch(() => []).then((pk) => { if (live) setPacks(pk.filter((s) => s.status === 'active')); });
    if (!b.receipts.length && !b.third) {
      api('/api/finance/contracts', 'GET', undefined, { quiet: true }).catch(() => []).then((c) => {
        if (!live) return;
        const act = c.filter((k) => k.status === 'active');
        setContracts(act);
        setContractId(act[0] ? String(act[0].id) : '');
      });
    }
    return () => { live = false; };
  }, [b]);
  const packLeft = (code) => packs.find((s) => s.items.some((i) => i.code === code && i.left > 0));

  const [off, setOff] = useState(() => new Set());          // chỉ số khoản bỏ chọn
  const [f, setF] = useState(BLANK);
  const [vch, setVch] = useState(0);
  useEffect(() => { setOff(new Set()); }, [b]);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const chosen = useMemo(() => b.lines.filter((_, i) => !off.has(i)), [b, off]);
  const sum = (k) => chosen.reduce((a, l) => a + (l[k] || 0), 0);
  const pat = sum('patient_amount');
  const disc = Math.round(pat * Number(f.discount_pct || 0) / 100) + vch;
  const due = Math.max(0, pat - disc);
  const tendered = Number(f.tendered || 0);
  const amt = Number(f.amount || 0) || due;
  const showFor = (...ms) => ms.includes(f.method);

  // Kiểm mã theo đúng các khoản đang chọn (để voucher "Áp dụng cho" nhóm / gói chỉ tính phần phù hợp)
  const checkVoucher = async (codeArg) => {
    const code = String(codeArg ?? f.voucher_code).trim();
    if (!code) { setVch(0); return; }
    const sel = chosen.map((l) => `${l.kind}:${l.ref_id}:${l.qty}`).join(',');
    try {
      const r = await fin(`/vouchers/check?code=${encodeURIComponent(code)}&amount=${pat}&patient_id=${b.patient.id}&visit_id=${id}&sel=${encodeURIComponent(sel)}`);
      setVch(r.amount);
      setF((o) => ({ ...o, voucher_code: code }));
      toast('Voucher giảm ' + money(r.amount));
    } catch { setVch(0); setF((o) => ({ ...o, voucher_code: '' })); }
  };
  const auto = b.auto_promotion;
  // Quẹt mã: điền vào ô Voucher và kiểm tra ngay (cùng đường kiểm tra như gõ tay). Chạy một lần cho mỗi lần quẹt.
  const [cam, setCam] = useState(false);
  const scanSeq = useRef(null);
  useEffect(() => {
    if (!scan?.code || scanSeq.current === scan.seq || !chosen.length) return;
    scanSeq.current = scan.seq;
    setF((o) => ({ ...o, voucher_code: scan.code }));
    checkVoucher(scan.code);
    onScanUsed?.();
  }, [scan, chosen.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const [pay, paying] = useAction(async () => {
    if (!chosen.length) { toast('Chọn ít nhất một khoản', true); return; }
    const body = { visit_id: Number(id), items: chosen.map((l) => ({ kind: l.kind, ref_id: l.ref_id, qty: l.qty })), to_debt: f.to_debt };
    if (policyId) body.policy_id = Number(policyId);
    if (f.voucher_code) body.voucher_code = f.voucher_code;
    if (Number(f.discount_pct)) {
      body.discount_pct = Number(f.discount_pct);
      body.discount_reason = f.discount_reason;
      if (f.approval_id) body.approval_id = Number(f.approval_id);
    }
    if (amt > 0) {
      body.payments = [{ method: f.method, amount: amt, tendered: numOrU(f.tendered) || undefined, ref_code: f.ref || undefined, bank: f.bank || undefined, card_last4: f.card_last4 || undefined, card_auth: f.method === 'card' ? f.ref : undefined }];
    }
    const r = await fin('/receipts', 'POST', body);
    toast(`Đã lập phiếu ${r.code}${r.payments[0]?.change_amt ? ' · tiền thối ' + money(r.payments[0].change_amt) : ''}`);
    setF(BLANK);
    setVch(0);
    onShift();
    reload();
    onReceipt(r.id);
    if (r.outstanding === 0 || r.payments.length) await printReceipt(r.id);
  });
  const [redeem] = useAction(async (pkId, vsId) => { await fin(`/package-sales/${pkId}/redeem`, 'POST', { visit_service_id: Number(vsId) }); }, { ok: 'Đã trừ lượt trong gói', after: reload });
  const [attach] = useAction(async () => { await fin(`/contracts/${contractId}/visits`, 'POST', { visit_id: Number(id) }); }, { ok: 'Đã gắn hợp đồng công ty', after: reload });

  const toggle = (i) => setOff((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const columns = [
    { key: 'sel', label: '', render: (l) => { const i = b.lines.indexOf(l); return <input type="checkbox" checked={!off.has(i)} onChange={() => toggle(i)} aria-label={`Chọn ${l.name}`} />; } },
    { key: 'name', label: 'Khoản' },
    { key: 'qty', label: 'SL', num: true },
    { key: 'unit_price', label: 'Đơn giá', num: true, render: (l) => money(l.unit_price) },
    { key: 'amount', label: 'Thành tiền', num: true, render: (l) => money(l.amount) },
    { key: 'bhyt_pay', label: 'BHYT trả', num: true, render: (l) => money(l.bhyt_pay) },
    { key: 'third_pay', label: 'Bên thứ ba', num: true, render: (l) => money(l.third_pay || 0) },
    { key: 'patient_amount', label: 'Người bệnh trả', num: true, render: (l) => money(l.patient_amount) },
    { key: 'pk', label: '', render: (l) => { const p = l.kind === 'service' && packLeft(l.code); return p ? <Button variant="ghost" icon="package" title="Trừ vào gói đã mua" onClick={() => redeem(p.id, l.ref_id)}>Trừ gói</Button> : null; } },
  ];
  const canPay = b.lines.length && shift;
  const change = f.method === 'cash' && tendered ? (tendered >= amt ? ['ok', `Tiền thối ${money(tendered - amt)}`] : ['bad', `Thiếu ${money(amt - tendered)}`]) : null;

  return (
    <Card title={<>{b.patient.full_name} <span className="muted">· {b.visit.code || ''}</span></>} icon="user">
      {b.bhyt && (
        <p><Tag tone={b.bhyt.valid ? 'ok' : 'bad'}>
          BHYT {b.patient.insurance_no || ''}: {b.bhyt.valid ? 'còn hiệu lực' : b.bhyt.warnings.join('; ')} · mã tra cứu {b.bhyt.lookup_code} (mô phỏng){b.bhyt.copay_note ? ' · ' + b.bhyt.copay_note : ''}
        </Tag></p>
      )}
      {b.third && (
        <p><Tag tone="ok"><Icon name="handshake" size={14} /> {b.third.label}: {money(b.third.amount)}{b.third.excess ? ` · vượt quyền lợi ${money(b.third.excess)} do người bệnh trả` : ''}</Tag></p>
      )}
      {b.advance_balance ? <p><Tag tone="ok">Tạm ứng còn {money(b.advance_balance)}</Tag></p> : null}
      <Stats>
        <Stat label="Tổng tiền" value={money(sum('amount'))} />
        <Stat label="BHYT chi trả" value={money(sum('bhyt_pay'))} />
        <Stat label="Bên thứ ba" value={money(sum('third_pay'))} />
        <Stat label="Giảm giá" value={money(disc)} />
        <Stat label="Người bệnh trả" value={<b>{money(due)}</b>} />
      </Stats>
      <Table rows={b.lines} rowKey={(l, i) => i} columns={columns} empty={<Empty text="Không còn khoản nào cần thu" icon="check" />} />

      {b.lines.length > 0 && (
        <form onSubmit={(e) => { e.preventDefault(); pay(); }}>
          <FormGrid>
            <Field label="Phương thức"><Select value={f.method} onChange={set('method')} options={METHODS} /></Field>
            <Field label="Số tiền thu (trống = thu đủ)"><input type="number" min="0" inputMode="numeric" value={f.amount} onChange={set('amount')} /></Field>
            {showFor('cash') && <Field label="Khách đưa"><input type="number" min="0" inputMode="numeric" value={f.tendered} onChange={set('tendered')} /></Field>}
            {showFor('transfer', 'qr', 'card') && <Field label="Mã giao dịch / mã chuẩn chi"><input value={f.ref} onChange={set('ref')} /></Field>}
            {showFor('card') && <Field label="Ngân hàng"><input value={f.bank} onChange={set('bank')} /></Field>}
            {showFor('card') && <Field label="4 số cuối thẻ"><input maxLength={4} inputMode="numeric" value={f.card_last4} onChange={set('card_last4')} /></Field>}
            {b.policies?.length > 0 && !b.third?.type?.startsWith('company') && (
              <Field label="Bảo hiểm tư nhân">
                <select value={policyId} onChange={(e) => setPolicyId(e.target.value)}>
                  <option value="">Không dùng</option>
                  {b.policies.map((p) => <option key={p.id} value={p.id}>{p.insurer_name} · {p.policy_no}</option>)}
                </select>
              </Field>
            )}
            <Field label="Voucher" hint={auto && !f.voucher_code ? <span data-auto-promo={auto.code}>Khuyến mãi tự động: {auto.promotion}, giảm {money(auto.discount_vnd)}.{' '}
              <button type="button" className="link" id="apply-auto-promo" onClick={() => checkVoucher(auto.code)}>Áp dụng</button></span> : undefined}>
              <input placeholder="Mã giảm giá (có thể quẹt mã)" data-scan-target="voucher" autoComplete="off" value={f.voucher_code} onChange={set('voucher_code')} onBlur={() => checkVoucher()} />
            </Field>
            <Field label="Giảm giá (%)"><input type="number" min="0" max="100" step="0.1" value={f.discount_pct} onChange={set('discount_pct')} /></Field>
            <Field label="Lý do giảm"><input value={f.discount_reason} onChange={set('discount_reason')} /></Field>
            <Field label={`Mã phê duyệt (nếu vượt ${b.discount_limit_pct}%)`}><input type="number" value={f.approval_id} onChange={set('approval_id')} /></Field>
          </FormGrid>
          <div className="toolbar">
            <Button variant="ghost" icon="qr" id="scan-voucher-cam" onClick={() => setCam((c) => !c)}>{cam ? 'Đóng quét camera' : 'Quét voucher bằng camera'}</Button>
            <span className="muted">Đầu đọc mã vạch: cứ quẹt, hệ thống tự điền và áp dụng voucher.</span>
          </div>
          {cam && <QrScan label="Mã voucher" placeholder="Quét hoặc gõ mã voucher rồi Enter" formats={['qr_code', 'code_128']} onText={(t) => { setCam(false); const c = cleanScan(t).toUpperCase(); setF((o) => ({ ...o, voucher_code: c })); checkVoucher(c); }} />}
          <label><input type="checkbox" checked={f.to_debt} onChange={set('to_debt')} /> Phần còn thiếu ghi công nợ</label>
          <div className="toolbar">
            {change ? <Tag tone={change[0]}>{change[1]}</Tag> : <span />}
            <Button variant="pri" type="submit" icon="printer" busy={paying} disabled={!canPay}>Thu tiền và in phiếu</Button>
          </div>
          {!shift && <p className="warn">Chưa mở ca: không thể thu tiền.</p>}
        </form>
      )}

      {contracts.length > 0 && (
        <details>
          <summary><Icon name="briefcase" size={16} /> Khám theo hợp đồng công ty</summary>
          <div className="toolbar">
            <select value={contractId} onChange={(e) => setContractId(e.target.value)} aria-label="Hợp đồng công ty">
              {contracts.map((k) => <option key={k.id} value={k.id}>{k.company_name} ({k.code})</option>)}
            </select>
            <Button icon="check" onClick={attach}>Gắn lượt khám vào hợp đồng</Button>
          </div>
        </details>
      )}

      {b.receipts.length > 0 && (
        <>
          <h4>Phiếu thu đã lập</h4>
          <Table rows={b.receipts} columns={[
            { key: 'code', label: 'Số phiếu' },
            { key: 'patient_due', label: 'Phải trả', num: true, render: (r) => money(r.patient_due) },
            { key: 'paid', label: 'Đã thu', num: true, render: (r) => money(r.paid) },
            { key: 'outstanding', label: 'Còn', num: true, render: (r) => money(r.outstanding) },
            { key: 'state', label: 'Trạng thái', render: (r) => { const [t, l] = stateOf(RECEIPT_STATE, r.state); return <Tag tone={t}>{l}</Tag>; } },
            { key: 'act', label: '', render: (r) => <Button icon="eye" onClick={() => onReceipt(r.id)}>Chi tiết</Button> },
          ]} />
        </>
      )}
    </Card>
  );
}
