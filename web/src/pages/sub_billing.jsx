// Thuê bao và thanh toán (chủ phòng khám): gói, mức dùng, hóa đơn + VietQR, yêu cầu nâng gói, DPA, xuất dữ liệu / chấm dứt, quyền hỗ trợ.
import { useState } from 'react';
import { api, clinic } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { date, money, today } from '../lib/format.js';
import { saveFile } from '../lib/download.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, toast } from '../ui/index.js';

const STATUS = { trial: ['Dùng thử', 'warn'], active: ['Đang hoạt động', 'ok'], grace: ['Ân hạn thanh toán', 'warn'], restricted: ['Hạn chế do quá hạn', 'bad'], read_only: ['Chỉ đọc do quá hạn', 'bad'], suspended: ['Tạm khóa', 'bad'] };
const NOTE = {
  grace: 'Đã quá hạn thanh toán: vẫn dùng đủ tính năng trong thời gian ân hạn. Vui lòng thanh toán hóa đơn.',
  restricted: 'Quá hạn: tạm khóa báo cáo và phần tạo mới của CRM, đối tác, API. Tiếp đón, khám, kê đơn, phát thuốc, thu tiền vẫn dùng được.',
  read_only: 'Quá hạn lâu: phòng khám chỉ xem và xuất dữ liệu được. Dữ liệu y tế không bị xóa.',
};
const KIND = { new: 'Kỳ đầu', renewal: 'Gia hạn', upgrade: 'Nâng gói/mua thêm', service: 'Dịch vụ', sms: 'Dịch vụ SMS' };
const TERM = { requested: 'Nền tảng đã bắt đầu chấm dứt hợp đồng: hãy xuất dữ liệu', export_ready: 'Đã xuất dữ liệu: xác nhận đã nhận để hoàn tất', confirmed: 'Bạn đã xác nhận nhận dữ liệu' };

const invTag = (i) => (i.status === 'paid' ? <Tag tone="ok">Đã thanh toán</Tag> : i.status === 'void' ? <Tag>Đã hủy</Tag> : i.overdue ? <Tag tone="bad">Quá hạn</Tag> : <Tag tone="warn">Chờ thanh toán</Tag>);
const reqLabel = (p) => [p.plan_code && 'Gói ' + p.plan_code, p.extra_regions != null && `Khu vực mua thêm: ${p.extra_regions}`, p.extra_users != null && `Tài khoản mua thêm: ${p.extra_users}`, p.extra_partners != null && `Đối tác mua thêm: ${p.extra_partners}`, p.voucher_code && `Voucher: ${p.voucher_code}`].filter(Boolean).join(', ');

export default function SubBilling() {
  const st = useApi('/api/sub/overview');
  return (
    <div data-page="sub_billing">
      <Async state={st}>
        {(ov) => (ov.standalone ? <Card><Empty text={ov.message} icon="info" /></Card> : <Body ov={ov} reload={st.reload} />)}
      </Async>
    </div>
  );
}

function Body({ ov, reload }) {
  const t = ov.tenant, plan = ov.plan, L = ov.limits;
  const stt = STATUS[t.status] || [t.status, ''];
  const meter = (label, used, lim) => ({ label, used, lim });
  const meters = [meter('Tài khoản nhân viên', ov.usage.users, L.users), meter('Khu vực', ov.usage.regions, L.regions), meter('Tài khoản đối tác', ov.usage.partners, L.partners)];
  return (
    <>
      {NOTE[t.status] && <div className="card warn"><Icon name="alert-triangle" size={16} /> {NOTE[t.status]}</div>}
      <Stats>
        <Stat label="Gói hiện tại" value={plan.name} />
        <Stat label="Trạng thái" value={<Tag tone={stt[1]}>{stt[0]}</Tag>} />
        <Stat label={t.plan_code === 'trial' ? 'Hết dùng thử' : 'Hết kỳ thanh toán'} value={(t.plan_code === 'trial' ? t.trial_ends_at : t.period_end) || '-'} />
        <Stat label="Chu kỳ" value={ov.subscription.cycle === 'year' ? 'Năm' : 'Tháng'} />
      </Stats>
      <Card title="Giới hạn và mức dùng">
        <Table rowKey="label" rows={meters} columns={[
          { key: 'label', label: 'Mục' },
          { key: 'used', label: 'Đang dùng', num: true },
          { key: 'lim', label: 'Giới hạn', num: true, render: (m) => (m.lim == null ? 'Không giới hạn' : m.lim) },
          { key: 'st', label: '', render: (m) => (m.lim != null && m.used >= m.lim ? <Tag tone="bad">Đã đủ</Tag> : m.lim != null && m.used >= m.lim * 0.8 ? <Tag tone="warn">Sắp đủ</Tag> : <Tag tone="ok">Còn chỗ</Tag>) },
        ]} />
        <p className="muted">Tính năng của gói: {(plan.features || []).join(', ') || '-'}</p>
      </Card>
      <Invoices invoices={ov.invoices} reload={reload} />
      <UpgradeRequest ov={ov} reload={reload} />
      <Dpa compliance={ov.compliance} />
      <ExportTerm tm={ov.termination} retention={ov.retention_contract} reload={reload} />
      <SupportGrants grants={ov.grants} reload={reload} />
    </>
  );
}

function Invoices({ invoices, reload }) {
  const [det, setDet] = useState(null);
  const [open] = useAction(async (id) => setDet(await api('/api/sub/invoices/' + id)));
  const refreshInv = async (id) => {
    setDet(await api('/api/sub/invoices/' + id));
    if (reload) reload();
  };
  return (
    <Card title="Hóa đơn thuê bao">
      <Table rows={invoices} empty={<Empty text="Chưa có hóa đơn" icon="receipt" />} columns={[
        { key: 'number', label: 'Số' },
        { key: 'kind', label: 'Loại', render: (i) => KIND[i.kind] || i.kind },
        { key: 'period', label: 'Kỳ', render: (i) => `${i.period_start || ''} → ${i.period_end || ''}` },
        { key: 'total', label: 'Tổng', num: true, render: (i) => money(i.total) },
        { key: 'due_date', label: 'Hạn' },
        { key: 'st', label: 'Trạng thái', render: (i) => (
          <>
            {invTag(i)}
            {i.voucher_code && <> <Tag tone="ok">{i.voucher_code}</Tag></>}
            {i.status === 'unpaid' && i.owner_confirmed_at && <> <Tag tone="warn">Đã gửi xác nhận CK</Tag></>}
          </>
        ) },
        { key: 'act', label: '', render: (i) => <Button variant="ghost" icon={i.status === 'unpaid' ? 'qr' : 'eye'} onClick={() => open(i.id)}>{i.status === 'unpaid' ? 'Thanh toán' : 'Xem'}</Button> },
      ]} />
      {det && <InvoiceDetail i={det} onRefresh={() => refreshInv(det.id)} />}
    </Card>
  );
}

function InvoiceDetail({ i, onRefresh }) {
  const [voucherCode, setVoucherCode] = useState('');
  const [confirmRef, setConfirmRef] = useState('');
  const [applyVoucher, applying] = useAction(async () => {
    const r = await api(`/api/sub/invoices/${i.id}/apply-voucher`, 'POST', { voucher_code: voucherCode });
    setVoucherCode('');
    toast(r.auto_paid ? 'Đã áp mã giảm về 0 ₫ — gói đã được kích hoạt ngay!' : `Đã áp mã ${r.voucher_code}, giảm ${money(r.discount_amount)}`);
    return r;
  }, { after: onRefresh });
  const [confirmTransfer, confirming] = useAction(async () => {
    const r = await api(`/api/sub/invoices/${i.id}/confirm-transfer`, 'POST', { reference: confirmRef });
    setConfirmRef('');
    toast('Đã gửi xác nhận chuyển khoản tới quản trị nền tảng.');
    return r;
  }, { after: onRefresh });
  return (
    <>
      <hr />
      <h3>Hóa đơn {i.number} {invTag({ ...i, overdue: i.status === 'unpaid' && i.due_date < today() })}</h3>
      <div className="qr-inv">
        <div style={{ flex: 1, minWidth: 260 }}>
          <table>
            <tbody>
              {i.lines.map((l, n) => <tr key={n}><td>{l.desc}{l.vat_rate ? ` (VAT ${l.vat_rate}%)` : ''}</td><td className="num">{money(l.amount)}</td></tr>)}
              <tr><td>Cộng</td><td className="num">{money(i.subtotal)}</td></tr>
              <tr><td>Thuế GTGT{i.vat_label ? ' - ' + i.vat_label : ''}</td><td className="num">{money(i.vat_amount)}</td></tr>
              {i.voucher_code && <tr><td>Voucher <b>{i.voucher_code}</b></td><td className="num">-{money(i.discount_amount || 0)}</td></tr>}
              <tr><td><b>Tổng thanh toán</b></td><td className="num"><b>{money(i.total)}</b></td></tr>
            </tbody>
          </table>
          {i.vat_note && <p className="muted">{i.vat_note}</p>}
          {i.status === 'unpaid' && (
            <>
              {!i.voucher_code && (
                <div className="toolbar" style={{ marginTop: 8 }}>
                  <input value={voucherCode} onChange={(e) => setVoucherCode(e.target.value)} placeholder="Nhập mã giảm giá (voucher)" />
                  <Button icon="tag" busy={applying} disabled={!voucherCode.trim()} onClick={() => applyVoucher()}>Áp mã</Button>
                </div>
              )}
              <dl className="kv">
                <dt>Chuyển khoản tới</dt><dd>{i.bank.name}</dd>
                <dt>Số tài khoản</dt><dd>{i.bank.account} (BIN {i.bank.bin})</dd>
                <dt>Nội dung</dt><dd><b>{i.bank.content}</b></dd>
                <dt>Số tiền</dt><dd><b>{money(i.total)}</b></dd>
              </dl>
              {i.owner_confirmed_at ? (
                <p className="warn"><Icon name="check" size={16} /> Bạn đã xác nhận chuyển khoản lúc {date(i.owner_confirmed_at)} ({i.owner_confirm_ref || ''}). Nền tảng sẽ đối chiếu và kích hoạt.</p>
              ) : (
                <div className="toolbar" style={{ marginTop: 8 }}>
                  <input value={confirmRef} onChange={(e) => setConfirmRef(e.target.value)} placeholder="Mã giao dịch (tùy chọn)" />
                  <Button variant="pri" icon="check" busy={confirming} onClick={() => confirmTransfer()}>Xác nhận đã chuyển khoản trực tiếp</Button>
                </div>
              )}
              <p className="muted"><Icon name="info" size={14} /> Quét mã VietQR bằng ứng dụng ngân hàng hoặc bấm xác nhận trực tiếp sau khi chuyển khoản.</p>
            </>
          )}
        </div>
        {/* SVG do máy chủ tạo (core/qr.js), không chứa dữ liệu người dùng nhập */}
        {i.qr_svg && <div><div className="qr" dangerouslySetInnerHTML={{ __html: i.qr_svg }} /><p className="muted">Quét bằng ứng dụng ngân hàng</p></div>}
      </div>
    </>
  );
}

function UpgradeRequest({ ov, reload }) {
  const t = ov.tenant;
  const [send, busy] = useAction(async (body) => api('/api/sub/requests', 'POST', body), { ok: 'Đã gửi yêu cầu', after: reload });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, o = formData(f), body = { kind: 'upgrade', note: o.note };
    for (const k of ['plan_code', 'cycle', 'voucher_code']) if (o[k]) body[k] = o[k];
    for (const k of ['extra_regions', 'extra_users', 'extra_partners']) if (o[k] != null) body[k] = o[k];
    if (!o.plan_code && body.extra_regions == null && body.extra_users == null && body.extra_partners == null) { toast('Chọn gói hoặc số lượng mua thêm', true); return; }
    if (await send(body)) f.reset();
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>Yêu cầu nâng gói / mua thêm</h3>
      <FormGrid>
        <Field label="Gói muốn dùng">
          <Select name="plan_code" placeholder="Giữ gói hiện tại" options={ov.plans.filter((p) => p.code !== 'trial').map((p) => [p.code, `${p.name}: ${money(p.price_month)}/tháng`])} />
        </Field>
        <Field label="Chu kỳ"><Select name="cycle" placeholder="Giữ nguyên" options={[['month', 'Theo tháng'], ['year', 'Theo năm (giảm 2 tháng)']]} /></Field>
        <Field label="Mã giảm giá (voucher)"><input name="voucher_code" maxLength={30} placeholder="Tùy chọn, VD: GIAM50" /></Field>
        <Field label="Tổng khu vực mua thêm"><input name="extra_regions" type="number" min="0" placeholder={t.extra_regions} /></Field>
        <Field label="Tổng tài khoản mua thêm"><input name="extra_users" type="number" min="0" placeholder={t.extra_users} /></Field>
        <Field label="Tổng đối tác mua thêm"><input name="extra_partners" type="number" min="0" placeholder={t.extra_partners} /></Field>
      </FormGrid>
      <Field className="muted" label="Ghi chú"><input name="note" maxLength={300} style={{ width: '100%' }} /></Field>
      <p className="muted">Nền tảng sẽ xem xét, lập hóa đơn (nâng giữa kỳ tính theo số ngày còn lại) và áp dụng sau khi bạn thanh toán.</p>
      <Button variant="pri" type="submit" icon="check" busy={busy}>Gửi yêu cầu</Button>
      {ov.requests.length > 0 && (
        <div className="gap-top">
          <Table rows={ov.requests} columns={[
            { key: 'created_at', label: 'Lúc', render: (r) => date(r.created_at) },
            { key: 'req', label: 'Yêu cầu', render: (r) => reqLabel(r.payload) + (r.note ? ' - ' + r.note : '') },
            { key: 'status', label: 'Trạng thái', render: (r) => (
              <>{r.status === 'open' ? <Tag tone="warn">Chờ xử lý</Tag> : r.status === 'done' ? <Tag tone="ok">Đã duyệt</Tag> : <Tag tone="bad">Từ chối</Tag>} {r.handled_note || ''}</>
            ) },
          ]} />
        </div>
      )}
    </form>
  );
}

function Dpa({ compliance }) {
  const st = useApi('/api/sub/dpa');
  const [agree, setAgree] = useState(false);
  const [accept, busy] = useAction(async (version) => {
    if (!agree) { toast('Hãy tích đồng ý', true); return undefined; }
    return api('/api/sub/dpa/accept', 'POST', { version, agree: true });
  }, { ok: 'Đã chấp nhận', after: st.reload });
  return (
    <Card title="Thỏa thuận xử lý dữ liệu (DPA)" icon="shield">
      <p className="muted">
        Phòng khám là bên kiểm soát dữ liệu, nền tảng là bên xử lý.{' '}
        {compliance && `Máy chủ và bản sao lưu đặt tại ${compliance.data_residency === 'VN' ? 'Việt Nam' : compliance.data_residency}. Nền tảng báo sự cố dữ liệu cho bạn trong ${compliance.breach_notice_hours} giờ.`}
      </p>
      <Async state={st}>
        {(dp) => (
          <>
            {dp.accepted
              ? <p><Tag tone="ok">Đã chấp nhận</Tag> phiên bản {dp.document.version} bởi {dp.last.accepted_by_name || dp.last.accepted_by} lúc {date(dp.last.accepted_at)}</p>
              : <p className="warn"><Icon name="alert-triangle" size={16} /> Chưa chấp nhận phiên bản {dp.document?.version || ''}. Cần chấp nhận trước khi nhập dữ liệu người bệnh.</p>}
            <details open={!dp.accepted}>
              <summary>Xem nội dung ({dp.document?.terms.length || 0} mục)</summary>
              {(dp.document?.terms || []).map((x, n) => <p key={n}><b>{x.title}.</b> {x.text}</p>)}
              <p className="muted">{dp.document?.draft || ''}</p>
            </details>
            {!dp.accepted && (
              <>
                <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> Tôi đại diện phòng khám đồng ý thỏa thuận này</label>
                <Button variant="pri" className="gap-top" icon="check" busy={busy} onClick={() => accept(dp.document.version)}>Chấp nhận</Button>
              </>
            )}
          </>
        )}
      </Async>
    </Card>
  );
}

function ExportTerm({ tm, retention, reload }) {
  const [manifest, setManifest] = useState(null);
  const [mk, mkBusy] = useAction(async () => { setManifest(await api('/api/sub/export', 'POST')); if (tm) reload(); });
  const [dl, dlBusy] = useAction(async () => {
    const r = await fetch('/api/sub/export/data', { headers: { 'X-Requested-With': 'clinic', 'X-Clinic': clinic() }, credentials: 'same-origin' });
    if (!r.ok) { toast('Không tải được', true); return; }
    saveFile('xuat-du-lieu.json', await r.blob());
  });
  const [confirm, confirming] = useAction(async (o) => api('/api/sub/termination/confirm', 'POST', o), { ok: 'Đã xác nhận', after: reload });
  return (
    <Card title="Xuất dữ liệu và chấm dứt hợp đồng" icon="download">
      <p className="muted">Bạn luôn xuất được dữ liệu của phòng khám, kể cả khi quá hạn thanh toán. Không có dữ liệu y tế nào bị xóa vì nợ phí.</p>
      <div className="toolbar">
        <Button icon="list-ordered" busy={mkBusy} onClick={() => mk()}>Tạo bản kê và mã băm</Button>
        <Button variant="pri" icon="download" busy={dlBusy} onClick={() => dl()}>Tải dữ liệu (JSON)</Button>
      </div>
      {manifest && <p>Đã tạo bản kê: <b>{manifest.total_rows}</b> dòng, {manifest.tables.length} bảng. SHA-256: <code>{manifest.sha256}</code></p>}
      {tm && (
        <>
          <hr />
          <p className="warn">
            <Icon name="alert-triangle" size={16} /> {TERM[tm.status] || tm.status}. Sau {tm.window_end} {retention ? '(có hợp đồng lưu trữ riêng: không xóa)' : 'nền tảng xóa dữ liệu và hủy khóa mã hóa'}. Nghĩa vụ lưu bệnh án thuộc phòng khám.
          </p>
          {tm.status === 'export_ready' && (
            <form onSubmit={(e) => { e.preventDefault(); confirm(formData(e.currentTarget)); }}>
              <FormGrid>
                <Field label="Phương án lưu trữ bệnh án sau khi chấm dứt" style={{ gridColumn: 'span 2' }}><input name="retention_plan" required minLength={5} /></Field>
                <label className="check"><input type="checkbox" name="received" /> Tôi xác nhận đã nhận đầy đủ dữ liệu</label>
                <div><Button variant="danger" type="submit" icon="check" busy={confirming}>Xác nhận đã nhận</Button></div>
              </FormGrid>
            </form>
          )}
          {tm.status === 'confirmed' && <p>Đã xác nhận bởi {tm.confirmed_by} lúc {date(tm.confirmed_at)}.</p>}
        </>
      )}
    </Card>
  );
}

function SupportGrants({ grants, reload }) {
  const [grant, busy] = useAction(async (o) => api('/api/sub/support', 'POST', o), { ok: 'Đã cấp quyền hỗ trợ', after: reload });
  const [revoke] = useAction(async (id) => api(`/api/sub/support/${id}/revoke`, 'POST'), { ok: 'Đã thu hồi', after: reload });
  return (
    <Card title="Quyền hỗ trợ cho quản trị hệ thống">
      <p className="muted">Cấp quyền có thời hạn để nhân viên nền tảng xem CẤU HÌNH phòng khám (cài đặt, chi nhánh, khu vực, danh sách tài khoản, nhật ký thao tác). Không xem bệnh án, mật khẩu, 2FA. Mỗi lần xem đều được ghi nhật ký của phòng khám.</p>
      <form onSubmit={(e) => { e.preventDefault(); grant(formData(e.currentTarget)); }}>
        <FormGrid>
          <Field label="Số giờ (1-8)"><input name="hours" type="number" min="1" max="8" defaultValue={4} required /></Field>
          <Field label="Lý do" style={{ gridColumn: 'span 2' }}><input name="reason" required minLength={5} placeholder="VD: nhờ hỗ trợ cấu hình hóa đơn" /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="key" busy={busy}>Cấp quyền</Button></div>
        </FormGrid>
      </form>
      {grants.length > 0 && (
        <div className="gap-top">
          <Table rows={grants} columns={[
            { key: 'created_at', label: 'Cấp lúc', render: (g) => date(g.created_at) },
            { key: 'expires_at', label: 'Hết hạn', render: (g) => date(g.expires_at) },
            { key: 'reason', label: 'Lý do' },
            { key: 'used_at', label: 'Đã xem', render: (g) => (g.used_at ? date(g.used_at) : '-') },
            { key: 'act', label: '', render: (g) => (g.active ? <Button variant="danger" icon="x" onClick={() => revoke(g.id)}>Thu hồi</Button> : <Tag>{g.revoked_at ? 'Đã thu hồi' : 'Hết hạn'}</Tag>) },
          ]} />
        </div>
      )}
    </Card>
  );
}
