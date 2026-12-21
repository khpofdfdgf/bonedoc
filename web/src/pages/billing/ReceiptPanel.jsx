// Chi tiết một phiếu thu: thu thêm, QR, liên kết thanh toán, in, yêu cầu hoàn tiền, đính kèm chứng từ.
import { useEffect, useRef, useState } from 'react';
import { useAction, useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { readAsDataUrl } from '../../lib/form.js';
import { Async, Button, Card, Select, Stat, Stats, Table, Tag, toast } from '../../ui/index.js';
import { fin, METHODS, RECEIPT_STATE, stateOf } from './common.js';
import { printReceipt } from './receiptPrint.js';
import { FormDialog } from './FormDialog.jsx';

export default function ReceiptPanel({ id, onChanged, onRefundRequested }) {
  const st = useApi(`/api/finance/receipts/${id}`);
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [id]);
  return (
    <div ref={ref}>
      <Async state={st}>{(r) => <Body r={r} id={id} reload={st.reload} onChanged={onChanged} onRefundRequested={onRefundRequested} />}</Async>
    </div>
  );
}

function Body({ r, id, reload, onChanged, onRefundRequested }) {
  const [tone, label] = stateOf(RECEIPT_STATE, r.state);
  const [refund, setRefund] = useState(false);
  const fileRef = useRef(null);
  const [print, printing] = useAction(() => printReceipt(id));
  const [attach] = useAction(async (file) => {
    const url = await readAsDataUrl(file);
    await fin('/attachments', 'POST', { ref_type: 'receipt', ref_id: Number(id), filename: file.name, content_base64: String(url).split(',')[1] });
    toast('Đã đính kèm ' + file.name);
  });
  const open = r.outstanding > 0 && r.state !== 'cancelled';
  const done = () => { reload(); onChanged?.(); };
  return (
    <Card title={<>Phiếu {r.code} <Tag tone={tone}>{label}</Tag>{r.pending_recon ? <> <Tag tone="warn">chờ đối soát {money(r.pending_recon)}</Tag></> : null}</>} icon="receipt">
      <Stats>
        <Stat label="Tổng" value={money(r.subtotal)} />
        <Stat label="BHYT" value={money(r.bhyt_pay)} />
        <Stat label="Giảm giá" value={money(r.discount)} />
        <Stat label="Người bệnh trả" value={money(r.patient_due)} />
        <Stat label="Đã thu" value={money(r.paid)} />
        <Stat label="Còn lại" value={money(r.outstanding)} />
      </Stats>
      {r.payments.length > 0 && (
        <Table rows={r.payments} columns={[
          { key: 'voucher_no', label: 'Số CT' },
          { key: 'method', label: 'Phương thức', render: (p) => METHODS[p.method] || p.method },
          { key: 'amount', label: 'Số tiền', num: true, render: (p) => money(p.amount) },
          { key: 'ref', label: 'Mã GD', render: (p) => p.ref_code || p.card_last4 || '' },
        ]} />
      )}
      {open && <PayMore r={r} id={id} onDone={done} />}
      <div className="toolbar">
        <Button icon="printer" onClick={print} busy={printing}>In phiếu</Button>
        <Button icon="repeat" onClick={() => setRefund(true)}>Yêu cầu hoàn tiền</Button>
        <Button variant="ghost" icon="upload" onClick={() => fileRef.current?.click()}>Đính kèm chứng từ</Button>
        <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" hidden
          onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) attach(f); }} />
      </div>
      <FormDialog open={refund} title="Yêu cầu hoàn tiền" icon="repeat" onClose={() => setRefund(false)}
        fields={[{ name: 'amount', label: 'Số tiền hoàn', type: 'number', required: true }, { name: 'reason', label: 'Lý do (bắt buộc)', required: true }]}
        onSubmit={async (v) => {
          try { await fin('/refunds', 'POST', { receipt_id: Number(id), amount: Number(v.amount), reason: v.reason }); } catch { return; }
          toast('Đã gửi yêu cầu, chờ quản lý duyệt');
          setRefund(false);
          onRefundRequested?.();
        }} />
    </Card>
  );
}

function PayMore({ r, id, onDone }) {
  const [f, setF] = useState({ method: 'cash', amount: r.collectable ?? r.outstanding, ref_code: '', bank: '', card_last4: '' });
  const [qr, setQr] = useState(null);
  const [link, setLink] = useState(null);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const [pay, paying] = useAction(async () => {
    const v = { ...f, amount: Number(f.amount) };
    if (v.method === 'card') v.card_auth = v.ref_code;
    return fin(`/receipts/${id}/pay`, 'POST', v);
  }, { ok: 'Đã thu', after: onDone });
  const [getQr] = useAction(async () => setQr(await fin(`/receipts/${id}/qr`)));
  // Liên kết thanh toán trực tuyến có hạn dùng (TC-28)
  const [getLink] = useAction(async () => setLink(await fin(`/receipts/${id}/pay-link`, 'POST', {})));
  const [simulate] = useAction(async () => { await fin(`/pay-links/${link.id}/simulate`, 'POST', {}); }, { ok: 'Đã ghi nhận thanh toán online', after: () => { setLink(null); onDone(); } });
  const [cancel] = useAction(async () => { await fin(`/pay-links/${link.id}/cancel`, 'POST', {}); setLink(null); }, { ok: 'Đã hủy liên kết' });
  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); pay(); }}>
        <Select value={f.method} onChange={set('method')} options={METHODS} aria-label="Phương thức" />
        <input type="number" value={f.amount} onChange={set('amount')} min="1" aria-label="Số tiền" />
        <input value={f.ref_code} onChange={set('ref_code')} placeholder="Mã GD / chuẩn chi" />
        <input value={f.bank} onChange={set('bank')} placeholder="Ngân hàng" />
        <input value={f.card_last4} onChange={set('card_last4')} placeholder="4 số cuối" maxLength={4} />
        <Button variant="pri" type="submit" icon="plus" busy={paying}>Thu thêm</Button>
        <Button icon="scan" onClick={getQr}>QR</Button>
        <Button variant="ghost" icon="link" onClick={getLink}>Liên kết thanh toán</Button>
      </form>
      {qr && (
        <div>
          <p>Nội dung chuyển khoản: <b>{qr.content}</b> · {money(qr.amount)}</p>
          <textarea readOnly rows={3} value={qr.payload} aria-label="Chuỗi QR" />
        </div>
      )}
      {link && (
        <div className="card">
          <p>Liên kết thanh toán {link.order_ref}: <b>{money(link.amount)}</b>, hết hạn {String(link.expires_at).replace('T', ' ')}.</p>
          <textarea readOnly rows={2} value={location.origin + link.pay_path} aria-label="Đường dẫn thanh toán" />
          <p className="muted">Cổng thanh toán đang ở chế độ mô phỏng: cần đăng ký cổng thật để bệnh nhân trả bằng ví điện tử/thẻ.</p>
          <div className="toolbar">
            <Button variant="ghost" icon="check" onClick={simulate}>Giả lập đã thanh toán</Button>
            <Button variant="danger" icon="x" onClick={cancel}>Hủy liên kết</Button>
          </div>
        </div>
      )}
    </>
  );
}
