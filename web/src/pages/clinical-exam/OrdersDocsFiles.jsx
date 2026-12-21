// Chỉ định cận lâm sàng, giấy nghỉ ốm / chuyển tuyến, tệp đính kèm của phiếu khám.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData, readAsDataUrl } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { Button, Card, Field, Icon, Table, Tag, confirmBox, promptBox, toast } from '../../ui/index.js';
import { A, useSearch } from './common.js';
import ImageViewer from '../clinical/ImageViewer.jsx';

const ORDER_ST = { ordered: 'Đã chỉ định', done: 'Có kết quả', cancelled: 'Đã hủy' };

export function OrdersCard({ lock, encId, orders, refresh }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  useSearch(q.trim(), async (t) => {
    if (!t) { setRes(null); return; }
    try { setRes(await api(`${A}/services?q=${encodeURIComponent(t)}`, 'GET', undefined, { quiet: true })); } catch { setRes(null); }
  });
  const order = async (sv) => {
    const note = await promptBox('Ghi chú chỉ định / chẩn đoán sơ bộ cho kỹ thuật viên (có thể bỏ trống):', { multiline: true });
    if (note == null) return;
    const body = { service_id: Number(sv.id), note: note || undefined, dx_hint: note || undefined };
    try {
      let r = await api(`${A}/encounters/${encId}/orders`, 'POST', body);
      for (let i = 0; i < 3 && r && r.needs_confirmation; i++) {
        if (!(await confirmBox(`${r.warning}\nVẫn chỉ định?`))) return;
        r = await api(`${A}/encounters/${encId}/orders`, 'POST', { ...body, confirm_duplicate: true, confirm_warnings: true });
      }
      if (r.ok) { toast(`Đã chỉ định (mã vạch ${r.barcode || ''})`); setQ(''); setRes(null); refresh(); }
    } catch { /* api đã hiện toast */ }
  };
  const cancel = async (o) => {
    const reason = await promptBox('Lý do hủy chỉ định:', { required: true });
    if (!reason) return;
    try { await api(`${A}/orders/${o.id}/cancel`, 'POST', { reason }); toast('Đã hủy chỉ định'); refresh(); } catch { /* toast */ }
  };
  return (
    <Card title="Chỉ định cận lâm sàng" icon="scan">
      {!lock && (
        <>
          <div className="toolbar"><input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Tìm dịch vụ (xét nghiệm, CĐHA, thủ thuật)" style={{ minWidth: 260 }} autoComplete="off" aria-label="Tìm dịch vụ" /></div>
          {res && (res.length ? (
            <div style={{ marginBottom: 8 }}>
              {res.slice(0, 8).map((x) => (
                <div key={x.id} className="toolbar" style={{ margin: 0 }}>
                  <span className="grow">{x.name} <span className="muted">{x.category} · {money(x.price)}</span></span>
                  <Button icon="plus" iconSize={14} onClick={() => order(x)}>Chỉ định</Button>
                </div>
              ))}
            </div>
          ) : <p className="muted">Không thấy dịch vụ</p>)}
        </>
      )}
      <Table rows={orders} empty={<p className="muted" style={{ margin: 0 }}>Chưa có chỉ định.</p>} columns={[
        { key: 'service_name', label: 'Dịch vụ' },
        { key: 'barcode', label: 'Mã vạch' },
        { key: 'status', label: 'Trạng thái', render: (o) => <Tag tone={o.status === 'done' ? 'ok' : o.status === 'cancelled' ? 'bad' : 'warn'}>{ORDER_ST[o.status] || o.status}</Tag> },
        { key: 'result', label: 'Kết quả' },
        { key: 'act', label: '', render: (o) => (!lock && o.status === 'ordered' ? <Button variant="ghost" icon="x" iconSize={14} onClick={() => cancel(o)}>Hủy</Button> : null) },
      ]} />
    </Card>
  );
}

// ---- Giấy nghỉ ốm / chuyển tuyến
function IssueForm({ type, title, encId, refresh, children, submitText }) {
  const submit = async (ev) => {
    ev.preventDefault();
    const body = { doc_type: type, ...formData(ev.currentTarget) };
    Object.keys(body).forEach((k) => { if (body[k] === '') delete body[k]; });
    try {
      let r = await api(`${A}/encounters/${encId}/documents`, 'POST', body);
      if (r.needs_confirmation && (await confirmBox(`${r.warning}. Vẫn cấp giấy?`))) r = await api(`${A}/encounters/${encId}/documents`, 'POST', { ...body, confirm_overlap: true });
      if (r.id) { toast(`Đã cấp giấy ${r.code}`); refresh(); }
    } catch { /* api đã hiện toast */ }
  };
  return (
    <form className="form-grid" style={{ margin: '8px 0' }} onSubmit={submit}>
      <h4 style={{ gridColumn: '1/-1', margin: 0 }}>{title}</h4>
      {children}
      <div><Button variant="pri" type="submit" icon="check">{submitText}</Button></div>
    </form>
  );
}

export function DocsCard({ encId, documents, hasDx, refresh }) {
  const cancel = async (x) => {
    const reason = await promptBox('Lý do hủy giấy:', { required: true });
    if (!reason) return;
    try { await api(`${A}/documents/${x.id}/cancel`, 'POST', { reason }); refresh(); } catch { /* toast */ }
  };
  const sign = async (x) => { try { const r = await api(`${A}/documents/${x.id}/sign`, 'POST'); toast(r.note); } catch { /* toast */ } };
  return (
    <Card title="Giấy nghỉ ốm, giấy chuyển tuyến" icon="file-medical">
      <Table rows={documents} empty={<p className="muted" style={{ margin: '0 0 8px' }}>Chưa cấp giấy.</p>} columns={[
        { key: 'code', label: 'Số' },
        { key: 'doc_type', label: 'Loại', render: (x) => (x.doc_type === 'sick_leave' ? 'Giấy nghỉ ốm' : 'Giấy chuyển tuyến') },
        { key: 'status', label: 'Trạng thái', render: (x) => <Tag tone={x.status === 'issued' ? 'ok' : 'bad'}>{x.status === 'issued' ? 'Đã cấp' : 'Đã hủy'}</Tag> },
        { key: 'act', label: '', render: (x) => (
          <>
            <a href={`${A}/documents/${x.id}/print`} target="_blank" rel="noopener"><Icon name="printer" size={14} /> In</a>
            {x.status === 'issued' && (
              <>
                {' '}<Button variant="ghost" icon="key" iconSize={14} onClick={() => sign(x)}>Ký số (mô phỏng)</Button>
                {' '}<Button variant="ghost" icon="x" iconSize={14} onClick={() => cancel(x)}>Hủy</Button>
              </>
            )}
          </>
        ) },
      ]} />
      {hasDx ? (
        <details>
          <summary><b><Icon name="plus" size={14} /> Cấp giấy mới</b></summary>
          <IssueForm type="sick_leave" title="Giấy nghỉ ốm" encId={encId} refresh={refresh} submitText="Cấp giấy nghỉ ốm">
            <Field label="Từ ngày"><input name="from_date" type="date" required /></Field>
            <Field label="Đến ngày"><input name="to_date" type="date" required /></Field>
            <Field label="Đơn vị làm việc"><input name="employer" required /></Field>
            <Field label="Ghi chú" style={{ gridColumn: '1/-1' }}><input name="note" /></Field>
          </IssueForm>
          <IssueForm type="referral" title="Giấy chuyển tuyến" encId={encId} refresh={refresh} submitText="Cấp giấy chuyển tuyến">
            <Field label="Nơi chuyển đến"><input name="to_facility" required /></Field>
            <Field label="Mã cơ sở nhận (BHYT, 5 số)"><input name="to_facility_code" maxLength={5} /></Field>
            <Field label="Phương tiện"><input name="transport" /></Field>
            <Field label="Lý do chuyển tuyến" style={{ gridColumn: '1/-1' }}><input name="reason" required /></Field>
            <Field label="Tóm tắt (tự điền từ bệnh án nếu bỏ trống)" style={{ gridColumn: '1/-1' }}><textarea name="summary" rows={2} /></Field>
          </IssueForm>
        </details>
      ) : <p className="muted" style={{ margin: 0 }}>Cần có chẩn đoán chính trước khi cấp giấy.</p>}
    </Card>
  );
}

// ---- Tệp đính kèm: tải lên theo từng phần (base64) như trang cũ
const partB64 = async (blob) => String(await readAsDataUrl(blob)).split(',')[1];

// Ảnh xem được ngay trên trình xem tích hợp (DICOM, JPG, PNG, WebP, GIF)
const VIEWABLE = /(^|\.)(dcm|jpe?g|png|webp|gif)$/i;

export function AttachCard({ encId, attachments, refresh }) {
  const [file, setFile] = useState(null);
  const [view, setView] = useState(null);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const upload = async () => {
    if (!file) { toast('Chọn tệp trước', true); return; }
    setBusy(true);
    try {
      const init = await api(`${A}/encounters/${encId}/attachments`, 'POST', { name: file.name, size: file.size });
      for (let n = 0; n < init.parts; n++) {
        setProgress(`Đang tải ${n + 1}/${init.parts}…`);
        await api(`${A}/attachments/${init.id}/parts/${n}`, 'PUT', { data: await partB64(file.slice(n * init.part_size, (n + 1) * init.part_size)) });
      }
      await api(`${A}/attachments/${init.id}/complete`, 'POST', {});
      toast('Đã tải lên');
      refresh();
    } catch (e) { if (!e.status) toast(e.message || 'Không tải lên được', true); } finally { setBusy(false); setProgress(''); }
  };
  const del = async (a) => {
    const reason = await promptBox('Lý do xóa tệp:', { required: true });
    if (!reason) return;
    try { await api(`${A}/attachments/${a.id}/delete`, 'POST', { reason }); refresh(); } catch { /* toast */ }
  };
  return (
    <Card title="Tệp đính kèm" icon="upload">
      <Table rows={attachments} empty={<p className="muted" style={{ margin: '0 0 8px' }}>Chưa có tệp.</p>} columns={[
        { key: 'name', label: 'Tên tệp' },
        { key: 'size', label: 'Dung lượng', num: true, render: (a) => `${(a.size / 1048576).toFixed(2)} MB` },
        { key: 'act', label: '', render: (a) => (
          <>
            {VIEWABLE.test(a.ext || a.name || '') && (
              <Button variant="ghost" icon="eye" iconSize={14} onClick={() => setView(view === a.id ? null : a.id)}>{view === a.id ? 'Đóng ảnh' : 'Xem ảnh'}</Button>
            )}{' '}
            <a href={`${A}/attachments/${a.id}/download`}><Icon name="download" size={14} /> Tải về</a>{' '}
            <Button variant="ghost" icon="trash" iconSize={14} onClick={() => del(a)}>Xóa</Button>
          </>
        ) },
      ]} />
      {view != null && <ImageViewer key={view} attId={view} />}
      <div className="toolbar">
        <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.dcm,.txt,.csv,.docx,.xlsx" aria-label="Chọn tệp đính kèm" onChange={(ev) => setFile(ev.target.files[0] || null)} />
        <Button icon="upload" busy={busy} onClick={upload}>Tải lên</Button>
        <span className="muted">{progress}</span>
      </div>
      <p className="muted" style={{ margin: 0 }}>Tối đa 20 MB. Định dạng: PDF, ảnh, DICOM, văn bản, Word, Excel. Tệp được mã hóa khi lưu; mỗi lần xem/tải được ghi nhật ký.</p>
    </Card>
  );
}
