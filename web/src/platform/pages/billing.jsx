// Thuê bao & hóa đơn: hóa đơn thuê bao (VietQR thử, thu tay), yêu cầu của chủ, nhắc thanh toán, cấu hình (VAT, ngân hàng, hạn).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { downloadUrl } from '../../lib/download.js';
import { formData } from '../../lib/form.js';
import { date, money, qs } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Muted, promptBox, Select, Table, Tabs, Tag, Toolbar, toast } from '../../ui/index.js';
import { INVOICE_KIND as KIND0, InvoiceTag, upperCode } from '../common.jsx';

const INVOICE_KIND = { ...KIND0, service: 'Dịch vụ', sms: 'Dịch vụ SMS' };

const TABS = [
  { key: 'invoices', label: 'Hóa đơn', icon: 'receipt' }, { key: 'requests', label: 'Yêu cầu của chủ', icon: 'message' },
  { key: 'sms', label: 'Hóa đơn SMS', icon: 'message' }, { key: 'reminders', label: 'Nhắc thanh toán', icon: 'bell' }, { key: 'config', label: 'Cấu hình', icon: 'settings' },
];

export default function Billing() {
  const [tab, setTab] = useState('invoices');
  return (
    <>
      <Tabs className="sub-tabs" tabs={TABS} value={tab} onChange={setTab} />
      <div id="tb">
        {tab === 'invoices' && <Invoices />}
        {tab === 'requests' && <Requests />}
        {tab === 'sms' && <SmsInvoices />}
        {tab === 'reminders' && <Reminders />}
        {tab === 'config' && <Config />}
      </div>
    </>
  );
}

function Invoices() {
  const [status, setStatus] = useState('');
  const [tenant, setTenant] = useState('');
  const [draft, setDraft] = useState('');
  const [openId, setOpenId] = useState(null);
  const rows = useApi('/api/platform/invoices' + qs({ status, tenant }));
  const [exp, exporting] = useAction(() => downloadUrl('/api/platform/billing/export?type=invoices', 'hoa-don.csv'));
  const cols = [
    { key: 'number', label: 'Số' }, { key: 'tenant_code', label: 'Phòng khám' },
    { key: 'kind', label: 'Loại', render: (i) => INVOICE_KIND[i.kind] || i.kind },
    { key: 'period', label: 'Kỳ', render: (i) => `${i.period_start || ''} → ${i.period_end || ''}` },
    { key: 'total', label: 'Tổng', num: true, render: (i) => money(i.total) },
    { key: 'due_date', label: 'Hạn' },
    { key: 'st', label: 'Trạng thái', render: (i) => <InvoiceTag inv={i} /> },
    { key: 'act', label: '', render: (i) => <Button variant="ghost" icon="eye" data-id={i.id} onClick={() => setOpenId(i.id)}>Xem</Button> },
  ];
  return (
    <>
      <Toolbar>
        <label>Trạng thái <Select id="fs" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Tất cả"
          options={[['unpaid', 'Chưa thu'], ['overdue', 'Quá hạn'], ['paid', 'Đã thu'], ['void', 'Đã hủy']]} /></label>
        <label>Phòng khám <input id="ft" value={draft} placeholder="Mã" onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setTenant(upperCode(draft))} onKeyDown={(e) => { if (e.key === 'Enter') setTenant(upperCode(draft)); }} /></label>
        <span className="grow" />
        <Button variant="ghost" id="exp" icon="download" busy={exporting} onClick={() => exp()}>Xuất CSV</Button>
      </Toolbar>
      <div className="card">
        <Async state={rows}>{(list) => <Table rows={list} columns={cols} empty={<Empty text="Chưa có hóa đơn" icon="receipt" />} />}</Async>
      </div>
      {openId != null && <InvoiceDetail key={openId} id={openId} onChange={rows.reload} />}
    </>
  );
}

function InvoiceDetail({ id, onChange }) {
  const st = useApi('/api/platform/invoices/' + id);
  const [pay, paying] = useAction(async (e) => { await api(`/api/platform/invoices/${id}/pay`, 'POST', formData(e.currentTarget)); }, { ok: 'Đã ghi thu', after: () => { st.reload(); onChange(); } });
  const [voidInv, voiding] = useAction(async () => {
    const reason = await promptBox('Lý do hủy hóa đơn (bắt buộc):', { required: true, danger: true });
    if (reason == null) return false;
    await api(`/api/platform/invoices/${id}/void`, 'POST', { reason });
    toast('Đã hủy');
    return true;
  }, { after: (r) => { if (r) { st.reload(); onChange(); } } });
  return (
    <div id="idet"><Async state={st}>{(i) => (
      <div className="card">
        <h3>Hóa đơn {i.number} <InvoiceTag inv={i} /></h3>
        <div className="qr-inv">
          <div style={{ flex: 1, minWidth: 260 }}>
            <dl className="kv"><dt>Phòng khám</dt><dd>{i.tenant_code}</dd><dt>Ngày lập / hạn</dt><dd>{i.issue_date} / {i.due_date}</dd><dt>Kỳ</dt><dd>{i.period_start || ''} → {i.period_end || ''}</dd></dl>
            <table><tbody>
              {i.lines.map((l, k) => <tr key={k}><td>{l.desc} <span className="muted">{l.vat_rate ? 'VAT ' + l.vat_rate + '%' : 'Không chịu thuế GTGT'}</span></td><td className="num">{money(l.amount)}</td></tr>)}
              <tr><td>Cộng</td><td className="num">{money(i.subtotal)}</td></tr>
              <tr><td>Thuế GTGT{i.vat_label ? ' (KCT: ' + i.vat_label + ')' : ''}</td><td className="num">{money(i.vat_amount)}</td></tr>
              <tr><td><b>Tổng thanh toán</b></td><td className="num"><b>{money(i.total)}</b></td></tr>
            </tbody></table>
            {i.vat_note && <p className="warn"><Icon name="alert-triangle" size={16} /> {i.vat_note}</p>}
            {i.payments.length > 0 && <p className="muted">Đã thu {date(i.payments[0].paid_at)} ({i.payments[0].method}), tham chiếu {i.payments[0].reference}, ghi bởi {i.payments[0].recorded_by}.</p>}
          </div>
          {i.qr_svg && i.status === 'unpaid' && (
            <div>
              {/* SVG VietQR do máy chủ tạo (core/qr.js), không chứa dữ liệu người dùng nhập */}
              <div className="qr" dangerouslySetInnerHTML={{ __html: i.qr_svg }} />
              <p className="muted">VietQR (chế độ thử, chưa nối ngân hàng)</p>
            </div>
          )}
        </div>
        {i.status === 'unpaid' && (
          <form id="pf" className="form-grid" onSubmit={(e) => { e.preventDefault(); pay(e); }}>
            <Field label="Mã giao dịch / chứng từ đã đối chiếu (bắt buộc)"><input name="reference" required /></Field>
            <Field label="Ghi chú"><input name="note" /></Field>
            <div style={{ alignSelf: 'end' }}>
              <Button variant="pri" type="submit" icon="check" busy={paying}>Đánh dấu đã thu (thu tay)</Button>{' '}
              <Button variant="danger" id="vd" icon="x" busy={voiding} onClick={() => voidInv()}>Hủy hóa đơn</Button>
            </div>
          </form>
        )}
      </div>
    )}</Async></div>
  );
}

function Requests() {
  const rows = useApi('/api/platform/billing/requests');
  const [resolve] = useAction(async (r, action) => {
    let note = '';
    if (action === 'reject') { note = await promptBox('Lý do từ chối:', { required: true }); if (note == null) return false; }
    await api(`/api/platform/billing/requests/${r.id}/resolve`, 'POST', { action, note });
    toast('Đã xử lý');
    return true;
  }, { after: (ok) => { if (ok) rows.reload(); } });
  const cols = [
    { key: 'created_at', label: 'Lúc', render: (r) => date(r.created_at) },
    { key: 'tenant_code', label: 'Phòng khám' },
    { key: 'payload', label: 'Yêu cầu', render: (r) => Object.entries(r.payload || {}).map(([k, v]) => `${k}=${v}`).join(', ') },
    { key: 'note', label: 'Ghi chú', render: (r) => r.note || '' },
    { key: 'status', label: 'Trạng thái', render: (r) => (r.status === 'open' ? <Tag tone="warn">Chờ xử lý</Tag> : <Tag tone={r.status === 'done' ? 'ok' : undefined}>{r.status === 'done' ? 'Đã duyệt' : 'Từ chối'}</Tag>) },
    { key: 'act', label: '', render: (r) => (r.status === 'open' ? <>
      <Button variant="pri" icon="check" data-a="approve" onClick={() => resolve(r, 'approve')}>Duyệt, lập hóa đơn</Button>{' '}
      <Button variant="ghost" icon="x" data-a="reject" onClick={() => resolve(r, 'reject')}>Từ chối</Button></> : null) },
  ];
  return <div className="card"><Async state={rows}>{(list) => <Table rows={list} columns={cols} empty={<Empty text="Chưa có yêu cầu" icon="message" />} />}</Async></div>;
}

// Hóa đơn dịch vụ SMS theo tháng: xem trước số đoạn và thành tiền, lập cho một hoặc mọi phòng khám (chỉ tháng đã kết thúc).
function SmsInvoices() {
  const [month, setMonth] = useState('');
  const prev = useApi('/api/platform/billing/sms' + qs({ month }));
  const [issue, issuing] = useAction(async (code) => {
    const r = await api('/api/platform/billing/sms/invoice', 'POST', { month: prev.data.month, tenant: code || undefined });
    toast(r.issued.length ? `Đã lập ${r.issued.length} hóa đơn SMS` : 'Không có hóa đơn nào cần lập');
    return true;
  }, { after: () => prev.reload() });
  const REASON = { already: 'Đã lập', zero: 'Không có tin', no_sms: 'Chưa có cổng SMS', no_price: 'Chưa đặt đơn giá' };
  const cols = [
    { key: 'tenant_code', label: 'Phòng khám', render: (x) => `${x.tenant_code} ${x.name || ''}` },
    { key: 'segments', label: 'Số đoạn', num: true, render: (x) => x.segments.toLocaleString('vi-VN') },
    { key: 'amount', label: 'Thành tiền (chưa thuế)', num: true, render: (x) => money(x.amount) },
    { key: 'st', label: 'Trạng thái', render: (x) => (x.reason ? <Tag tone={x.reason === 'already' ? 'ok' : undefined}>{REASON[x.reason]}</Tag> : <Tag tone="warn">Chờ lập</Tag>) },
    { key: 'act', label: '', render: (x) => (!x.reason && prev.data?.ended ? <Button variant="ghost" icon="receipt" data-code={x.tenant_code} onClick={() => issue(x.tenant_code)}>Lập</Button> : null) },
  ];
  return (
    <div className="card">
      <Toolbar>
        <label>Tháng <input id="sm" type="month" value={month || prev.data?.month || ''} onChange={(e) => setMonth(e.target.value)} /></label>
        <span className="grow" />
        <Button variant="pri" id="smsall" icon="receipt" busy={issuing} disabled={!prev.data?.ended} onClick={() => issue()}>Lập hóa đơn SMS tháng {prev.data?.month ? prev.data.month.split('-').reverse().join('/') : '...'} (mọi phòng khám)</Button>
      </Toolbar>
      <Muted>Số đoạn tin đã gửi / đã nhận (không tính mô phỏng, tin lỗi) x đơn giá {prev.data ? money(prev.data.unit_price) : ''} một đoạn (đặt ở tab Cấu hình; cần chủ phần mềm quyết định giá). Dòng chịu thuế GTGT theo ngày lập. Mỗi phòng khám + tháng chỉ lập một lần; đầu tháng hệ thống tự lập tháng trước.</Muted>
      <Async state={prev}>{(d) => (
        <>
          {!d.ended && <p className="warn">Tháng này chưa kết thúc: chỉ xem trước, chưa lập được.</p>}
          <Table rows={d.items} columns={cols} empty={<Empty text="Chưa có phòng khám" icon="receipt" />} />
          <p>Tổng: <b>{d.total_segments.toLocaleString('vi-VN')}</b> đoạn, <b>{money(d.total_amount)}</b> chưa thuế.</p>
        </>
      )}</Async>
    </div>
  );
}

function Reminders() {
  const rows = useApi('/api/platform/billing/reminders');
  const cols = [
    { key: 'sent_at', label: 'Lúc', render: (r) => date(r.sent_at) }, { key: 'tenant_code', label: 'Phòng khám' }, { key: 'ref', label: 'Tham chiếu' },
    { key: 'days_before', label: 'Mốc', render: (r) => `${r.days_before} ngày` }, { key: 'recipient', label: 'Gửi tới', render: (r) => r.recipient || '-' }, { key: 'message', label: 'Nội dung' },
  ];
  return (
    <div className="card">
      <Muted>Nhắc trước hạn 7, 3, 1 ngày. Chế độ thử: nội dung ghi vào bảng này, chưa gửi email/SMS/Zalo (cần đăng ký nhà cung cấp).</Muted>
      <Async state={rows}>{(list) => <Table rows={list} columns={cols} empty={<Empty text="Chưa có nhắc nào" icon="bell" />} />}</Async>
    </div>
  );
}

function Config() {
  const cfg = useApi('/api/platform/billing/config');
  return <Async state={cfg}>{(c) => <ConfigForm c={c} />}</Async>;
}

function ConfigForm({ c }) {
  const [run, setRun] = useState(null);
  const [save, saving] = useAction((e) => api('/api/platform/billing/config', 'PUT', formData(e.currentTarget)), { ok: 'Đã lưu' });
  const [runNow, running] = useAction(async () => setRun(await api('/api/platform/billing/run', 'POST', {})));
  const [bank, banking] = useAction((e) => api('/api/platform/billing/bank-notify', 'POST', formData(e.currentTarget)), { ok: (r) => 'Đã ghi thu ' + r.number });
  const f = (k, label, type = 'text') => <Field label={label}><input name={k} type={type} defaultValue={c[k] ?? ''} /></Field>;
  return (
    <>
      <form className="card" id="cf" onSubmit={(e) => { e.preventDefault(); save(e); }}>
        <h3>Cấu hình thuê bao</h3>
        <FormGrid>
          <Field label="Thuế GTGT phí phần mềm"><Select name="vat_software_status" defaultValue={c.vat_software_status} options={[['not_subject', 'Không chịu thuế GTGT'], ['rate', 'Tính theo thuế suất bên dưới']]} /></Field>
          {f('vat_rate', 'Thuế suất phí phần mềm (%) khi chọn "tính theo"', 'number')}
          {f('vat_other_rate', 'Thuế suất dòng dịch vụ chịu thuế (%) đến hết ngày giảm thuế', 'number')}
          {f('vat_rate_after', 'Thuế suất sau ngày giảm thuế (%)', 'number')}
          {f('vat_reduction_end_date', 'Ngày hết giảm thuế', 'date')}
          <Field label="Ghi chú thuế (hiện trên hóa đơn khi VAT = 0)" style={{ gridColumn: 'span 2' }}><input name="vat_note" defaultValue={c.vat_note ?? ''} /></Field>
          {f('addon_region_month', 'Mua thêm 1 khu vực (₫/tháng)', 'number')}
          {f('addon_users_pack_month', 'Gói tài khoản nhân viên (₫/tháng)', 'number')}
          {f('addon_users_pack_size', 'Số tài khoản mỗi gói', 'number')}
          {f('addon_partners_pack_month', 'Gói tài khoản đối tác (₫/tháng)', 'number')}
          {f('addon_partners_pack_size', 'Số đối tác mỗi gói', 'number')}<span />
          {f('sms_segment_price', 'Đơn giá một đoạn SMS (₫, chưa thuế; cần chủ phần mềm quyết định)', 'number')}<span />
          {f('due_days', 'Hạn thanh toán sau khi lập (ngày)', 'number')}
          {f('invoice_lead_days', 'Lập hóa đơn gia hạn trước (ngày)', 'number')}<span />
          {f('grace_days', 'Ân hạn (ngày sau hạn)', 'number')}
          {f('readonly_days', 'Chuyển chỉ đọc sau (ngày sau hạn)', 'number')}
          {f('suspension_notice_days', 'Báo trước khi chỉ đọc (ngày)', 'number')}
          {f('export_window_days', 'Cửa sổ xuất dữ liệu khi chấm dứt (ngày, tối thiểu ' + c.export_window_days_min + ')', 'number')}
          {f('bank_bin', 'BIN ngân hàng nhận (6 số)')}
          {f('bank_account', 'Số tài khoản nhận')}
          {f('bank_account_name', 'Tên tài khoản nhận')}
        </FormGrid>
        <Muted>Máy chủ và sao lưu đặt tại Việt Nam; sự cố dữ liệu báo phòng khám trong 24 giờ; xuất dữ liệu luôn được phép, kể cả quá hạn. Chế độ ngân hàng: {c.bank_mode} (không gọi mạng). Dùng thật cần đăng ký dịch vụ ngân hàng/VietQR và hóa đơn điện tử; thuế suất cần kế toán xác nhận.</Muted>
        <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cấu hình</Button>
      </form>
      <Card title="Tác vụ hằng ngày">
        <Muted>Tự chạy mỗi ngày: lập hóa đơn gia hạn, nhắc thanh toán, chuyển trạng thái trial → ân hạn → hạn chế → chỉ đọc. Có thể chạy tay.</Muted>
        <Button id="run" icon="refresh" busy={running} onClick={() => runNow()}>Chạy ngay</Button>
        <div id="rr">{run && <>
          <p>Đổi trạng thái: <b>{run.status_changes.length}</b>, hóa đơn mới: <b>{run.invoices.length}</b>, hóa đơn SMS: <b>{(run.sms_invoices || []).length}</b>, nhắc: <b>{run.reminders.length}</b>.</p>
          {run.status_changes.map((x, i) => <div key={i}>{x.code}: {x.from} → {x.to}</div>)}
        </>}</div>
      </Card>
      <form className="card" id="bn" onSubmit={(e) => { e.preventDefault(); bank(e); }}>
        <h3>Mô phỏng thông báo chuyển khoản</h3>
        <FormGrid>
          <Field label="Nội dung chuyển khoản"><input name="content" placeholder="PK001 TB2026000001" required /></Field>
          <Field label="Số tiền"><input name="amount" type="number" required /></Field>
          <div style={{ alignSelf: 'end' }}><Button type="submit" icon="banknote" busy={banking}>Khớp và ghi thu</Button></div>
        </FormGrid>
      </form>
    </>
  );
}
