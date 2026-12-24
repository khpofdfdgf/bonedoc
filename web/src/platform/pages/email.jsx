// Trang "Gửi email" của admin hệ thống: cấu hình cách gửi (SMTP / cổng riêng) ngay trên giao diện, trạng thái cổng thư, giới hạn, mẫu thư,
// gửi thử, nhật ký. API /api/platform/email/{config,status,log,test}. Xem docs/modules/email.md.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { date, num, qs, thisMonth } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import GatewayConfig from '../GatewayConfig.jsx';
import { Async, Button, Card, Empty, Field, Muted, Select, Table, Tag, Toolbar, toast } from '../../ui/index.js';

const STATUS = { mock: 'Mô phỏng', queued: 'Đang chờ', sent: 'Đã gửi', delivered: 'Đã nhận', failed: 'Lỗi', expired: 'Quá hạn' };
const STATUS_TONE = { mock: undefined, queued: 'warn', sent: 'ok', delivered: 'ok', failed: 'bad', expired: 'bad' };
const EMAIL_KIND = { otp: 'Mã xác thực', notice: 'Thông báo' };
const SMTP_SECURE = { tls: 'TLS (cổng 465)', starttls: 'STARTTLS' };

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Đã chép'); } catch { toast('Không chép được, hãy chọn và chép tay', true); }
}

function EmailStatus({ s }) {
  return (
    <Card title="Trạng thái cổng email" icon="message" id="em-status">
      <p>
        Nhà cung cấp: <b data-em="provider">{s.label}</b>{' '}
        {s.live ? <Tag tone="ok" data-em="mode">Đang chạy thật</Tag> : <Tag tone="warn" data-em="mode">Mô phỏng (không gửi thật)</Tag>}
      </p>
      {s.unknown_provider && <p className="warn" role="alert">Giá trị EMAIL_PROVIDER không đúng. Chọn một trong: {s.providers.map((p) => p.key).join(', ')}.</p>}
      {s.blocked && <p className="warn" role="alert">Đang chạy thật mà chưa cấu hình nhà cung cấp: mọi thư sẽ bị từ chối (503).</p>}
      {s.missing?.length > 0 && <p data-em="missing">Còn thiếu (điền ở khung Cấu hình): {s.missing.map((m) => <code key={m}>{m} </code>)}</p>}
      <p>Địa chỉ gửi: <b data-em="from">{s.from ? `${s.from_name} <${s.from}>` : 'chưa đặt (EMAIL_FROM)'}</b></p>
      <p data-em="clinic-from">Thư của phòng khám: <b>{s.clinic_from}</b> <span className="muted">({'{clinic}'} = tên phòng khám; mỗi phòng khám một tên, cùng địa chỉ trên)</span></p>
      {s.smtp && (
        <p data-em="smtp">
          Máy chủ thư (SMTP): <code>{s.smtp.host || 'chưa đặt'}</code> cổng <code>{s.smtp.port}</code>, mã hóa {SMTP_SECURE[s.smtp.secure] || s.smtp.secure}, {s.smtp.auth ? 'có' : 'không'} tài khoản đăng nhập.
        </p>
      )}
      <p>24 giờ qua: <b>{num(s.last_24h.otp)}</b> thư mã xác thực, <b>{num(s.last_24h.other)}</b> thư khác.</p>
      <p className="muted">Nhà cung cấp có thể chọn: {s.providers.map((p) => `${p.key} (${p.label})`).join('; ')}. Mật khẩu và khóa điền ở khung Cấu hình, lưu mã hóa.</p>
    </Card>
  );
}

function EmailLimits({ l }) {
  return (
    <Card title="Giới hạn chống lạm dụng (email)" icon="shield" id="em-limits">
      <Table rows={[
        { k: 'Toàn hệ thống mỗi ngày', v: l.daily_max, env: 'EMAIL_DAILY_MAX' },
        { k: 'Thư mã xác thực mỗi ngày', v: l.otp_daily_max, env: 'EMAIL_OTP_DAILY_MAX' },
        { k: 'Mỗi phòng khám mỗi ngày', v: l.tenant_daily_max, env: 'EMAIL_TENANT_DAILY_MAX' },
        { k: 'Mỗi địa chỉ trong 10 phút', v: l.addr_10min_max, env: 'EMAIL_ADDR_10MIN_MAX' },
        { k: 'Mỗi địa chỉ mỗi ngày', v: l.addr_day_max, env: 'EMAIL_ADDR_DAY_MAX' },
      ]} rowKey="env" columns={[{ key: 'k', label: 'Giới hạn' }, { key: 'v', label: 'Tối đa', num: true, render: (r) => num(r.v) }, { key: 'env', label: 'Tên khóa', render: (r) => <code>{r.env}</code> }]} />
    </Card>
  );
}

function EmailTemplates({ list }) {
  return (
    <Card title="Mẫu thư" icon="invoice" id="em-templates">
      <Muted>Thư chỉ gửi theo các mẫu này, không ghi thông tin sức khỏe. {'{code}'}, {'{minutes}'}... là chỗ điền giá trị.</Muted>
      <Table rows={list} rowKey="key" columns={[
        { key: 'key', label: 'Khóa', render: (t) => <code>{t.key}</code> },
        { key: 'kind', label: 'Loại', render: (t) => EMAIL_KIND[t.kind] || t.kind },
        { key: 'label', label: 'Dùng cho' },
        { key: 'subject', label: 'Tiêu đề', render: (t) => <code>{t.subject}</code> },
        { key: 'text', label: 'Nội dung', render: (t) => <code style={{ whiteSpace: 'pre-wrap' }}>{t.text}</code> },
      ]} />
    </Card>
  );
}

function EmailTest({ onSent }) {
  const [email, setEmail] = useState('');
  const [res, setRes] = useState(null);
  const [send, busy] = useAction(async () => { const r = await api('/api/platform/email/test', 'POST', { email }); setRes(r); return r; },
    { ok: (r) => (r.mock ? 'Đã ghi thư thử (mô phỏng, không gửi thật)' : 'Đã đưa thư thử vào hàng gửi'), after: onSent });
  return (
    <Card title="Gửi thử email" icon="message" id="em-test">
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <Field label="Email nhận"><input id="em-test-email" type="email" inputMode="email" maxLength={120} placeholder="ten@congty.vn" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Button variant="pri" type="submit" icon="message" id="em-test-send" busy={busy}>Gửi thư thử</Button>
      </form>
      {res && <p id="em-test-out" role="status">{res.mock ? 'Mô phỏng: thư đã ghi nhật ký, chưa gửi thật.' : 'Đã đưa vào hàng gửi.'}</p>}
    </Card>
  );
}

function EmailLog({ reloadKey }) {
  const [f, setF] = useState({ status: '', kind: '' });
  const [applied, setApplied] = useState(f);
  const list = useApi('/api/platform/email/log' + qs({ ...applied, _: reloadKey }));
  return (
    <Card title="Nhật ký gửi email" icon="log" id="em-log" actions={<Button variant="ghost" icon="refresh" id="em-log-reload" onClick={() => list.reload()}>Tải lại</Button>}>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setApplied({ ...f }); }}>
        <Field label="Trạng thái"><Select id="em-ls" placeholder="Tất cả" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={STATUS} /></Field>
        <Field label="Loại"><Select id="em-lk" placeholder="Tất cả" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={{ otp: 'Mã xác thực', notice: 'Thông báo' }} /></Field>
        <Button type="submit" id="em-lf" icon="search">Lọc</Button>
      </form>
      <Async state={list}>{(d) => (
        <Table rows={d.items} empty={<Empty text="Chưa có thư nào" icon="inbox" />} columns={[
          { key: 'created_at', label: 'Lúc', render: (r) => date(r.created_at) },
          { key: 'tenant_code', label: 'Phòng khám', render: (r) => r.tenant_code || 'Hệ thống' },
          { key: 'template', label: 'Mẫu', render: (r) => (r.template ? <code>{r.template}</code> : '-') },
          { key: 'email', label: 'Địa chỉ nhận' },
          { key: 'status', label: 'Trạng thái', render: (r) => <><Tag tone={STATUS_TONE[r.status]}>{STATUS[r.status] || r.status}</Tag>{r.error && <><br /><span className="muted">{r.error}</span></>}</> },
          { key: 'provider', label: 'Nhà cung cấp' },
        ]} />
      )}</Async>
    </Card>
  );
}

export default function Email() {
  const st = useApi('/api/platform/email/status');
  const [tick, setTick] = useState(0);
  return (
    <div id="em-tab">
      <Async state={st}>{(s) => (
        <>
          <EmailStatus s={s} />
          <GatewayConfig channel="email" onSaved={st.reload} />
          <EmailLimits l={s.limits} />
          <EmailTemplates list={s.templates} />
        </>
      )}</Async>
      <EmailTest onSent={() => setTick((n) => n + 1)} />
      <EmailLog reloadKey={tick} />
    </div>
  );
}
