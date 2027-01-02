// Chi tiết phòng khám #tenant/<MÃ>: gói/trạng thái/mua thêm, thuê bao + báo giá, chủ, hỗ trợ, hóa đơn dịch vụ, DPA, chấm dứt.
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { date, money, qs } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, confirmBox, Field, FormGrid, Icon, Muted, Select, Stat, Stats, Table, Tag, toast } from '../../ui/index.js';
import { go, usePlatform } from '../ctx.js';
import { INVOICE_KIND, StatusTag } from '../common.jsx';
import Domains from './Domains.jsx';
import EmailSender from './EmailSender.jsx';
import Support from './Support.jsx';
import Termination from './Termination.jsx';

const numIn = (name, v) => <input name={name} type="number" min="0" step="1" defaultValue={v ?? 0} />;
const cyc = [['month', 'Theo tháng'], ['year', 'Theo năm (giảm 2 tháng)']];

export default function TenantDetail({ code }) {
  const enc = encodeURIComponent(code);
  const base = `/api/platform/tenants/${enc}`;
  const t = useApi(base);
  const plans = useApi('/api/platform/plans');
  const sub = useApi(`/api/platform/subscriptions/${enc}`);
  const invs = useApi(`/api/platform/invoices?tenant=${enc}`);
  const refresh = () => go('tenant', code);

  const all = [t, plans, sub, invs];
  const failed = all.find((s) => s.error && s.data === undefined);
  const ready = all.every((s) => s.data !== undefined);
  return (
    <>
      <Button variant="ghost" className="crumb" id="back" icon="arrow-left" onClick={() => go('tenants')}>Danh sách phòng khám</Button>
      {failed && <Async state={failed}>{() => null}</Async>}
      {!failed && !ready && <Async state={{ data: undefined, loading: true }}>{() => null}</Async>}
      {ready && <Body code={code} base={base} t={t.data} plans={plans.data} sub={sub.data} invs={invs.data} refresh={refresh} />}
    </>
  );
}

function Body({ code, base, t, plans, sub, invs, refresh }) {
  const { meta } = usePlatform();
  const u = t.usage;
  const sts = meta.statuses;
  return (
    <>
      <Stats>
        <Stat label="Phòng khám" value={t.code} hint={t.name} />
        <Stat label="Trạng thái" value={<StatusTag status={t.status} />} />
        <Stat label="Gói" value={t.info.plan_name} />
        <Stat label="Tài khoản / khu vực / đối tác" value={u ? `${u.users} / ${u.regions} / ${u.partners}` : '-'} />
      </Stats>
      <EditForm t={t} plans={plans} sts={sts} base={base} refresh={refresh} />
      <SubscriptionCard t={t} plans={plans} sub={sub} invs={invs} code={code} refresh={refresh} />
      <OwnerCard owner={u?.owner} base={base} />
      <Domains code={code} />
      <EmailSender code={code} />
      <Support base={base} />
      <ServiceInvoice code={code} refresh={refresh} />
      <Dpa base={base} />
      <Card title="Chấm dứt hợp đồng và bàn giao dữ liệu"><Termination code={code} base={base} sub={sub} refresh={refresh} /></Card>
    </>
  );
}

function EditForm({ t, plans, sts, base, refresh }) {
  const [save, busy] = useAction(async (e) => {
    const b = formData(e.currentTarget);
    if (b.status === 'closed' && t.status !== 'closed' && !(await confirmBox('Chấm dứt phòng khám này? Phòng khám sẽ không đăng nhập được.', { danger: true, okText: 'Chấm dứt' }))) return undefined;
    await api(base, 'PUT', b);
    toast('Đã lưu');
    return true;
  }, { after: (r) => { if (r) refresh(); } });
  const txt = (label, name, v, type) => <Field label={label}><input name={name} type={type} defaultValue={v || ''} /></Field>;
  return (
    <form className="card" id="ef" onSubmit={(e) => { e.preventDefault(); save(e); }}>
      <h3>Gói, trạng thái, mua thêm</h3>
      <FormGrid>
        {txt('Tên', 'name', t.name)}
        <Field label="Gói"><Select name="plan_code" defaultValue={t.plan_code} options={plans.map((p) => [p.code, p.name])} /></Field>
        <Field label="Trạng thái"><Select name="status" defaultValue={t.status} options={Object.entries(sts)} /></Field>
        <Field label="Mua thêm khu vực">{numIn('extra_regions', t.extra_regions)}</Field>
        <Field label="Mua thêm tài khoản nhân viên">{numIn('extra_users', t.extra_users)}</Field>
        <Field label="Mua thêm tài khoản đối tác">{numIn('extra_partners', t.extra_partners)}</Field>
        <Field label="Thêm dung lượng mã Kiosk (KB)">{numIn('extra_kiosk_code_kb', t.extra_kiosk_code_kb)}</Field>
        {txt('Hết dùng thử', 'trial_ends_at', t.trial_ends_at, 'date')}
        {txt('Hết kỳ thuê bao', 'period_end', t.period_end, 'date')}
        {txt('Mã số thuế', 'tax_code', t.tax_code)}
        {txt('Liên hệ', 'contact_name', t.contact_name)}
        {txt('Điện thoại', 'contact_phone', t.contact_phone)}
        {txt('Email', 'contact_email', t.contact_email)}
        {txt('Địa chỉ', 'address', t.address)}
        {txt('Ghi chú', 'note', t.note)}
      </FormGrid>
      <Muted>Trạng thái do tác vụ hằng ngày tự chuyển theo hạn thanh toán; đặt tay chỉ khi cần (tạm khóa, chấm dứt).</Muted>
      <Button variant="pri" type="submit" icon="save" busy={busy}>Lưu</Button>
    </form>
  );
}

function SubscriptionCard({ t, plans, sub, invs, code, refresh }) {
  const enc = encodeURIComponent(code);
  const sf = useRef(null);
  const qf = useRef(null);
  const [out, setOut] = useState(null);   // { qt, inv }
  const [saveSub, savingSub] = useAction(async (e) => {
    const b = formData(e.currentTarget);
    for (const k of ['start_date', 'end_date']) if (!b[k]) delete b[k];
    await api(`/api/platform/subscriptions/${enc}`, 'PUT', b);
  }, { ok: 'Đã lưu thuê bao', after: refresh });
  const [quote, quoting] = useAction(async () => setOut({ qt: await api(`/api/platform/subscriptions/${enc}/quote` + qs(formData(qf.current))) }));
  const [change, changing] = useAction(async () => {
    const r = await api(`/api/platform/subscriptions/${enc}/change`, 'POST', formData(qf.current));
    setOut({ qt: r.quote, inv: r.invoice });
    return r;
  }, { ok: (r) => (r.invoice ? 'Đã lập hóa đơn' : 'Đã áp dụng') });
  const [renew, renewing] = useAction(() => api(`/api/platform/subscriptions/${enc}/renew`, 'POST'), { ok: (r) => 'Đã lập hóa đơn ' + r.number, after: refresh });
  const STATUS = { paid: 'Đã thu', unpaid: 'Chưa thu', void: 'Đã hủy' };
  const cols = [
    { key: 'number', label: 'Số' },
    { key: 'kind', label: 'Loại', render: (i) => INVOICE_KIND[i.kind] || i.kind },
    { key: 'period', label: 'Kỳ', render: (i) => `${i.period_start || ''} → ${i.period_end || ''}` },
    { key: 'total', label: 'Tổng', num: true, render: (i) => money(i.total) },
    { key: 'status', label: 'Trạng thái', render: (i) => <Tag tone={i.status === 'paid' ? 'ok' : i.status === 'void' ? undefined : i.overdue ? 'bad' : 'warn'}>{i.status === 'unpaid' && i.overdue ? 'Quá hạn' : STATUS[i.status]}</Tag> },
    { key: 'due_date', label: 'Hạn' },
  ];
  return (
    <Card title="Thuê bao và hóa đơn">
      <form id="sf" ref={sf} className="form-grid" onSubmit={(e) => { e.preventDefault(); saveSub(e); }}>
        <Field label="Chu kỳ"><Select name="cycle" defaultValue={sub.cycle} options={cyc} /></Field>
        <Field label="Ngày bắt đầu kỳ"><input name="start_date" type="date" defaultValue={sub.start_date || ''} /></Field>
        <Field label="Ngày kết thúc kỳ"><input name="end_date" type="date" defaultValue={sub.end_date || ''} /></Field>
        <label className="chips"><span><input type="checkbox" name="auto_renew" defaultChecked={!!sub.auto_renew} /> Tự lập hóa đơn gia hạn</span></label>
        <div style={{ alignSelf: 'end' }}><Button variant="ghost" type="submit" icon="save" busy={savingSub}>Lưu thuê bao</Button></div>
      </form>
      <hr />
      <form id="qf" ref={qf} className="form-grid" onSubmit={(e) => e.preventDefault()}>
        <Field label="Gói mới"><Select name="plan_code" defaultValue={t.plan_code === 'trial' ? 'basic' : t.plan_code} options={plans.filter((p) => p.active && p.code !== 'trial').map((p) => [p.code, p.name])} /></Field>
        <Field label="Chu kỳ"><Select name="cycle" options={[['month', 'Theo tháng'], ['year', 'Theo năm']]} /></Field>
        <Field label="Mã giảm giá (voucher)"><input name="voucher_code" placeholder="Tùy chọn, VD: GIAM50" /></Field>
        <Field label="Khu vực mua thêm">{numIn('extra_regions', t.extra_regions)}</Field>
        <Field label="Tài khoản nhân viên mua thêm">{numIn('extra_users', t.extra_users)}</Field>
        <Field label="Tài khoản đối tác mua thêm">{numIn('extra_partners', t.extra_partners)}</Field>
      </form>
      <div className="toolbar">
        <Button id="qq" icon="search" busy={quoting} onClick={() => quote()}>Xem báo giá</Button>
        <Button id="qc" variant="pri" icon="receipt" busy={changing} onClick={() => change()}>Lập hóa đơn (đổi gói/mua thêm)</Button>
        <Button id="qr" icon="refresh" busy={renewing} onClick={() => renew()}>Lập hóa đơn gia hạn kỳ kế</Button>
      </div>
      {out && <QuoteBox qt={out.qt} inv={out.inv} />}
      {invs.length > 0 && <Table rows={invs.slice(0, 8)} columns={cols} />}
    </Card>
  );
}

function QuoteBox({ qt, inv }) {
  return (
    <div className="card" id="qout">
      <h3>{inv ? 'Đã lập hóa đơn ' + inv.number : 'Báo giá'} ({qt.mode === 'prorate' ? 'nâng gói giữa kỳ theo ngày còn lại' : `kỳ mới ${qt.period_start} → ${qt.period_end}`})</h3>
      {qt.voucher_error && <p className="warn"><Icon name="alert-triangle" size={16} /> {qt.voucher_error}</p>}
      {qt.clamped_to_zero && <p className="muted"><Tag tone="ok">0 ₫</Tag> Voucher vượt/bằng giá trị đơn, tự động làm tròn về 0 đồng và kích hoạt ngay.</p>}
      {qt.lines.length ? (
        <table><tbody>
          {qt.lines.map((l, i) => <tr key={i}><td>{l.desc}</td><td className="num">{money(l.amount)}</td></tr>)}
          <tr><td><b>Cộng (chưa VAT)</b></td><td className="num"><b>{money(qt.subtotal)}</b></td></tr>
        </tbody></table>
      ) : <p className="muted">Không phát sinh phí.</p>}
      {qt.note && <p className="muted">{qt.note}</p>}
      {inv && <p className="muted">Thay đổi gói áp dụng khi hóa đơn được thanh toán. Tổng cộng VAT: <b>{money(inv.total)}</b>.</p>}
    </div>
  );
}

function OwnerCard({ owner, base }) {
  const [out, setOut] = useState(null);
  const [reset, resetting] = useAction(async (e) => {
    const body = formData(e.currentTarget);
    if (!(await confirmBox('Cấp mật khẩu tạm và tắt 2FA của chủ? Mọi phiên của chủ bị đăng xuất.', { danger: true, okText: 'Cấp mật khẩu tạm' }))) return;
    setOut({ kind: 'reset', r: await api(base + '/owner/reset', 'POST', body) });
  });
  const [transfer, transferring] = useAction(async (e) => {
    const body = formData(e.currentTarget);
    if (!(await confirmBox('Chuyển chủ phòng khám? Chủ cũ mất quyền chủ ngay.', { danger: true, okText: 'Chuyển chủ' }))) return;
    setOut({ kind: 'transfer', r: await api(base + '/owner/transfer', 'POST', body) });
    toast('Đã chuyển chủ');
  });
  return (
    <Card title="Chủ phòng khám">
      {owner
        ? <dl className="kv"><dt>Tài khoản</dt><dd>{owner.username} ({owner.full_name})</dd><dt>2FA</dt><dd>{owner.totp_enabled ? 'Đang bật' : 'Chưa bật'}</dd></dl>
        : <p className="warn">Phòng khám chưa có tài khoản chủ.</p>}
      <div className="form-grid">
        <form id="rf" className="spaced" onSubmit={(e) => { e.preventDefault(); reset(e); }}>
          <b>Khôi phục chủ (quên mật khẩu / mất 2FA)</b>
          <Field label="Cách đã xác minh chủ phòng khám (bắt buộc)"><textarea name="verification" required placeholder="VD: gọi số đăng ký, đối chiếu CCCD và giấy phép..." /></Field>
          <Button variant="danger" type="submit" icon="key" busy={resetting}>Cấp mật khẩu tạm, tắt 2FA</Button>
        </form>
        <form id="tf" className="spaced" onSubmit={(e) => { e.preventDefault(); transfer(e); }}>
          <b>Chuyển chủ sang nhân viên đang có</b>
          <Field label="Tên đăng nhập của chủ mới"><input name="username" required /></Field>
          <Field label="Lý do và căn cứ (bắt buộc)"><textarea name="reason" required /></Field>
          <Button variant="danger" type="submit" icon="users" busy={transferring}>Chuyển chủ</Button>
        </form>
      </div>
      <div id="rout">
        {out?.kind === 'reset' && (
          <div className="secret-box" role="alert"><b>Đã khôi phục tài khoản chủ</b><br />Tài khoản: <b>{out.r.username}</b>
            {out.r.temp_password && <><br />Mật khẩu tạm: <code>{out.r.temp_password}</code><br /><span className="muted">Chỉ hiện một lần. Chủ phải đổi mật khẩu khi đăng nhập.</span></>}
          </div>
        )}
        {out?.kind === 'transfer' && <div className="card">Đã chuyển chủ từ <b>{out.r.from || '-'}</b> sang <b>{out.r.to}</b>.</div>}
      </div>
    </Card>
  );
}

function ServiceInvoice({ code, refresh }) {
  const [issue, busy] = useAction(async (e) => {
    const o = formData(e.currentTarget);
    return api(`/api/platform/tenants/${encodeURIComponent(code)}/invoice`, 'POST', { lines: [{ desc: o.desc, amount: o.amount, taxable: true }] });
  }, { ok: (r) => `Đã lập hóa đơn ${r.number}: ${money(r.total)} (VAT ${money(r.vat_amount)})`, after: refresh });
  return (
    <form className="card" id="vf" onSubmit={(e) => { e.preventDefault(); issue(e); }}>
      <h3>Hóa đơn dịch vụ chịu thuế (SMS, thanh toán, lưu trữ riêng, đào tạo)</h3>
      <FormGrid>
        <Field label="Nội dung"><input name="desc" required /></Field>
        <Field label="Số tiền (₫, chưa thuế)"><input name="amount" type="number" min="1" required /></Field>
        <div style={{ alignSelf: 'end' }}><Button type="submit" icon="receipt" busy={busy}>Lập hóa đơn dịch vụ</Button></div>
      </FormGrid>
      <Muted>Thuế GTGT tính theo ngày lập hóa đơn (8% đến 31/12/2026, 10% từ 01/01/2027, chỉnh ở Thuê bao &amp; hóa đơn &gt; Cấu hình). Phí thuê bao phần mềm: không chịu thuế GTGT. Cần kế toán xác nhận.</Muted>
    </form>
  );
}

function Dpa({ base }) {
  const dpa = useApi(base + '/dpa');
  return (
    <Card title="Thỏa thuận xử lý dữ liệu (DPA)">
      <div id="dpa">
        <Async state={dpa}>{(d) => (
          <>
            <p>{d.accepted ? <Tag tone="ok">Đã chấp nhận</Tag> : <Tag tone="bad">Chưa chấp nhận</Tag>} phiên bản {d.current_version}{d.accepted ? '' : ': chưa nên nhập dữ liệu người bệnh.'}</p>
            {d.acceptances.length > 0 && (
              <Table rows={d.acceptances} rowKey={(a, i) => a.version + i} columns={[
                { key: 'version', label: 'Phiên bản' },
                { key: 'accepted_at', label: 'Lúc', render: (a) => date(a.accepted_at) },
                { key: 'by', label: 'Người chấp nhận', render: (a) => `${a.accepted_by_name || ''} (${a.accepted_by})` },
              ]} />
            )}
          </>
        )}</Async>
      </div>
      <p className="muted"><Icon name="shield" size={14} /> Máy chủ và bản sao lưu đặt tại Việt Nam. Nền tảng báo sự cố dữ liệu cho phòng khám trong 24 giờ.</p>
    </Card>
  );
}
