// Hóa đơn điện tử. Nhà cung cấp HĐĐT là MOCK: chưa có giá trị pháp lý (Nghị định 123/2020/NĐ-CP, Thông tư 78/2021/TT-BTC cần nhà cung cấp thật).
import { useState } from 'react';
import { formData } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Modal, Stat, Stats, Table, Tag, Toolbar } from '../../ui/index.js';
import { AsyncAll, DlButton, FIN, Warn, fin } from './common.jsx';

const ST = { draft: ['warn', 'Nháp'], issued: ['ok', 'Đã phát hành'], cancelled: ['bad', 'Đã hủy'], replaced: ['warn', 'Đã thay thế'] };
const KD = { original: 'Gốc', replacement: 'Thay thế', adjustment: 'Điều chỉnh' };
const TITLE = { replace: 'Thay thế hóa đơn', adjust: 'Điều chỉnh hóa đơn', cancel: 'Hủy hóa đơn' };
const clean = (b) => { const o = { ...b }; for (const k in o) if (o[k] === '' || o[k] == null) delete o[k]; return o; };

export function InvoicesTab({ canFix }) {
  const list = useApi(FIN + '/invoices');
  const paid = useApi(FIN + '/receipts?status=paid');
  const [newFor, setNewFor] = useState(null);
  const [viewId, setViewId] = useState(null);
  const reloadAll = () => { list.reload(); paid.reload(); };
  const [retryAll, retrying] = useAction(async () => fin('/invoices/retry-all', 'POST', {}), { ok: (r) => `Thử lại ${r.retried}, thành công ${r.accepted}, đang gửi ${r.queued}`, after: reloadAll });
  return (
    <>
      <Warn>Chế độ mô phỏng (mock): cần đăng ký nhà cung cấp HĐĐT và cơ quan thuế để phát hành thật. Cấu trúc XML chưa đối chiếu với mẫu của nhà cung cấp.</Warn>
      <AsyncAll states={[list, paid]}>
        {(inv, pd) => {
          const used = new Set(inv.filter((i) => i.kind === 'original' && ['draft', 'issued'].includes(i.state)).map((i) => i.receipt_id));
          const todo = pd.filter((r) => !used.has(r.id) && r.patient_due > 0);
          const pending = inv.filter((i) => ['pending_retry', 'sending'].includes(i.provider_status)).length;
          return (
            <>
              <Stats>
                <Stat label="Phiếu chờ xuất hóa đơn" value={todo.length} />
                <Stat label="Hóa đơn đã phát hành" value={inv.filter((i) => i.state === 'issued').length} />
                <Stat label="Chờ gửi lại nhà cung cấp" value={pending} />
              </Stats>
              <Card title="Phiếu thu chờ xuất hóa đơn">
                <Table rows={todo} empty="Không có phiếu chờ xuất hóa đơn" emptyIcon="invoice" columns={[
                  { key: 'code', label: 'Phiếu' }, { key: 'patient_name', label: 'Người bệnh' },
                  { key: 'patient_due', label: 'Số tiền', num: true, render: (r) => money(r.patient_due) },
                  { key: 'act', label: '', render: (r) => <Button icon="invoice" onClick={() => { setViewId(null); setNewFor(r.id); }}>Xuất hóa đơn</Button> },
                ]} />
              </Card>
              {newFor && <NewInvoice rid={newFor} close={() => setNewFor(null)} done={() => { setNewFor(null); reloadAll(); }} />}
              <Card title="Danh sách hóa đơn" actions={canFix && <Button icon="refresh" onClick={() => retryAll()} disabled={!pending} busy={retrying}>Gửi lại hóa đơn lỗi</Button>}>
                <Table rows={inv} empty="Chưa có hóa đơn" emptyIcon="invoice" columns={[
                  { key: 'symbol', label: 'Ký hiệu' },
                  { key: 'number', label: 'Số', num: true },
                  { key: 'kind', label: 'Loại', render: (i) => KD[i.kind] },
                  { key: 'buyer_name', label: 'Người mua', render: (i) => <>{i.buyer_name}{i.source ? <> <Tag tone="warn">đơn {i.source} #{i.source_id}</Tag></> : null}</> },
                  { key: 'total', label: 'Tổng', num: true, render: (i) => money(i.total) },
                  { key: 'state', label: 'Trạng thái', render: (i) => <Tag tone={ST[i.state][0]}>{ST[i.state][1]}</Tag> },
                  { key: 'prov', label: 'Nhà cung cấp', render: (i) => (i.provider_status === 'accepted' ? `Mã CQT ${(i.cqt_code || '').slice(0, 8)}…` : i.provider_status === 'sending' ? <Tag tone="warn">Đang gửi</Tag> : i.provider_status === 'pending_retry' ? <Tag tone="bad">Chờ gửi lại</Tag> : '') },
                  { key: 'act', label: '', render: (i) => <Button variant="ghost" iconOnly icon="eye" title="Xem" onClick={() => { setNewFor(null); setViewId(i.id); }} /> },
                ]} />
              </Card>
            </>
          );
        }}
      </AsyncAll>
      {viewId && <InvoiceView id={viewId} canFix={canFix} close={() => setViewId(null)} changed={() => { setViewId(null); reloadAll(); }} />}
    </>
  );
}

function NewInvoice({ rid, close, done }) {
  const [save, saving] = useAction(async (b) => fin('/invoices', 'POST', { ...clean(b), receipt_id: Number(rid) }), { ok: (r) => 'Đã phát hành số ' + r.number, after: done });
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save(formData(e.currentTarget)); }}>
      <h3>Thông tin người mua</h3>
      <FormGrid>
        <Field label="Tên người mua (trống = tên bệnh nhân)"><input name="buyer_name" /></Field>
        <Field label="Đơn vị"><input name="buyer_org" /></Field>
        <Field label="Mã số thuế"><input name="buyer_tax_code" /></Field>
        <Field label="Địa chỉ"><input name="buyer_address" /></Field>
        <Field label="Email"><input name="buyer_email" /></Field>
      </FormGrid>
      <Toolbar>
        <Button variant="pri" type="submit" icon="check" busy={saving}>Phát hành</Button>
        <Button variant="ghost" onClick={close}>Hủy</Button>
      </Toolbar>
    </form>
  );
}

function InvoiceView({ id, canFix, close, changed }) {
  const st = useApi(`${FIN}/invoices/${id}`);
  const [dlg, setDlg] = useState(null);   // 'replace' | 'adjust' | 'cancel'
  const [act, busy] = useAction(async (a, payload) => fin(`/invoices/${id}/${a}`, 'POST', payload || {}), { ok: 'Xong', after: changed });
  const submitDlg = (e) => {
    e.preventDefault();
    const payload = clean(formData(e.currentTarget));
    if (payload.amount != null) payload.amount = Number(payload.amount);
    if (dlg === 'adjust' && !payload.name) payload.name = 'Điều chỉnh';
    const a = dlg;
    setDlg(null);
    act(a, payload);
  };
  return (
    <Async state={st}>{(i) => {
      const ok = i.number != null && i.state === 'issued';
      return (
        <Card title={`${i.symbol} · số ${i.number ?? '(nháp)'} · ${KD[i.kind]}`} actions={<Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={close} />}>
          <p>
            Người bán: {i.seller_name || ''} · MST {i.seller_tax_code || ''}<br />
            Người mua: {i.buyer_name} {i.buyer_org || ''} {i.buyer_tax_code ? 'MST ' + i.buyer_tax_code : ''}
          </p>
          <Table rowKey={(_, k) => k} rows={i.lines} columns={[
            { key: 'name', label: 'Tên' }, { key: 'qty', label: 'SL', num: true },
            { key: 'unit_price', label: 'Đơn giá', num: true, render: (l) => money(l.unit_price) },
            { key: 'amount', label: 'Thành tiền', num: true, render: (l) => money(l.amount) },
            { key: 'vat_rate', label: 'VAT', num: true, render: (l) => (l.vat_rate == null ? 'KCT' : Math.round(l.vat_rate * 100) + '%') },
          ]} />
          <p>Tổng: <b>{money(i.total)}</b> ({i.total_words}) · VAT {money(i.vat_amount)}</p>
          {i.provider_status === 'sending' && <p><Tag tone="warn">Đang gửi tới nhà cung cấp</Tag></p>}
          {i.provider_error && <p className="tag bad">{i.provider_error}</p>}
          {i.provider_attempts > 0 && <p className="muted">Số lần gửi tới nhà cung cấp: {i.provider_attempts}</p>}
          {i.provider_attempts_log?.map((a, k) => <p key={k} className="muted">{a.at}: {a.action} · {a.ok ? 'thành công' : 'lỗi'} · lần {a.attempt ?? '-'}{a.error_code ? ` · ${a.error_code}` : ''}</p>)}
          {i.adjustments.length > 0 && <p>Điều chỉnh: {i.adjustments.map((a) => `số ${a.number} (${money(a.total)})`).join(', ')}</p>}
          {i.events.map((e, k) => <p key={k} className="muted">{e.action}: {e.reason}</p>)}
          <Toolbar>
            {i.has_xml && <DlButton url={`${FIN}/invoices/${i.id}/xml`} name={`hoa-don-${i.id}.xml`}>Tải XML (mô phỏng)</DlButton>}
            {i.number == null && <Button icon="check" onClick={() => act('issue')} disabled={busy}>Phát hành</Button>}
            {i.provider_status === 'pending_retry' && <Button icon="refresh" onClick={() => act('retry')} disabled={busy}>Gửi lại</Button>}
            {ok && canFix && (
              <>
                <Button onClick={() => setDlg('replace')}>Thay thế</Button>
                <Button onClick={() => setDlg('adjust')}>Điều chỉnh</Button>
                <Button variant="danger" icon="x" onClick={() => setDlg('cancel')}>Hủy</Button>
              </>
            )}
          </Toolbar>
          <p className="muted">Hóa đơn đã phát hành không sửa trực tiếp: chỉ thay thế/điều chỉnh/hủy kèm lý do và biên bản.</p>
          <Modal open={!!dlg} title={TITLE[dlg] || ''} onClose={() => setDlg(null)}
            footer={<><Button onClick={() => setDlg(null)} icon="x">Hủy</Button><Button variant="pri" type="submit" form="inv-dlg" icon="check">Đồng ý</Button></>}>
            <form id="inv-dlg" onSubmit={submitDlg}>
              <FormGrid>
                <Field label="Lý do"><input name="reason" required /></Field>
                <Field label="Nội dung biên bản thỏa thuận hai bên"><input name="minutes" required /></Field>
                {dlg === 'replace' && <Field label="Tên người mua mới (trống = giữ nguyên)"><input name="buyer_name" /></Field>}
                {dlg === 'adjust' && <>
                  <Field label="Số tiền điều chỉnh (âm = giảm)"><input type="number" name="amount" required /></Field>
                  <Field label="Nội dung điều chỉnh"><input name="name" /></Field>
                </>}
              </FormGrid>
            </form>
          </Modal>
        </Card>
      );
    }}</Async>
  );
}