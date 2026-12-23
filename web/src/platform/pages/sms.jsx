// Trang "Gửi SMS" của admin hệ thống: cấu hình nhà cung cấp ngay trên giao diện, trạng thái cổng, mẫu tin để đăng ký với nhà cung cấp,
// gửi thử, nhật ký, thống kê tháng theo phòng khám. API /api/platform/sms/{config,status,log,usage,test}. Xem docs/modules/sms.md.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { date, num, qs, thisMonth } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import GatewayConfig from '../GatewayConfig.jsx';
import { Async, Button, Card, Empty, Field, Muted, Select, Table, Tag, Toolbar, toast } from '../../ui/index.js';

const STATUS = { mock: 'Mô phỏng', queued: 'Đang chờ', sent: 'Đã gửi', delivered: 'Đã nhận', failed: 'Lỗi', expired: 'Quá hạn' };
const STATUS_TONE = { mock: undefined, queued: 'warn', sent: 'ok', delivered: 'ok', failed: 'bad', expired: 'bad' };
const KIND = { otp: 'Mã xác thực', notice: 'Chăm sóc khách hàng', ads: 'Quảng cáo' };

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Đã chép'); } catch { toast('Không chép được, hãy chọn và chép tay', true); }
}

// Kênh Zalo ZNS: token OA (tự làm mới), mẫu chưa khai báo mã Zalo, nút kiểm tra kết nối.
function ZaloCard({ z, onChecked }) {
  const [check, busy] = useAction(() => api('/api/platform/sms/zalo/check', 'POST', {}), { ok: () => 'Kết nối Zalo được. Đã làm mới token.', after: onChecked });
  const t = z.token;
  return (
    <Card title="Kết nối Zalo" icon="message" id="zalo-status">
      <p>
        Token Zalo OA:{' '}
        {t ? (t.ok ? <Tag tone="ok" data-zalo="token">Dùng được</Tag> : <Tag tone="bad" data-zalo="token">Lỗi</Tag>) : <Tag tone="warn" data-zalo="token">Chưa lấy</Tag>}
        {t?.ok && t.access_exp && <span className="muted"> Hết hạn lúc {date(t.access_exp)}, hệ thống tự làm mới.</span>}
      </p>
      {t?.error && <p className="warn" role="alert" data-zalo="error">{t.error}</p>}
      {z.dev && <p><Tag>Chế độ thử của Zalo: chỉ gửi tới số quản trị app Zalo</Tag></p>}
      {z.bad?.length > 0 && <p className="warn" role="alert">Mã mẫu không đọc được: {z.bad.map((b) => <code key={b}>{b} </code>)}</p>}
      <p className="muted" data-zalo="unmapped">
        Mẫu chưa có mã Zalo thì không gửi được (báo lỗi, không chuyển sang SMS): {z.unmapped.length ? z.unmapped.map((k) => <code key={k}>{k} </code>) : 'không có'}.
      </p>
      <Button variant="ghost" icon="refresh" id="zalo-check" busy={busy} onClick={() => check()}>Kiểm tra kết nối Zalo</Button>
    </Card>
  );
}

function StatusCard({ s }) {
  return (
    <Card title="Trạng thái cổng gửi tin" icon="message" id="sms-status">
      <p>
        Nhà cung cấp: <b data-sms="provider">{s.label}</b>{' '}
        {s.live ? <Tag tone="ok" data-sms="mode">Đang chạy thật</Tag> : <Tag tone="warn" data-sms="mode">Mô phỏng (không gửi thật)</Tag>}
        {s.sandbox && <> <Tag>Chế độ thử của nhà cung cấp</Tag></>}
      </p>
      {s.unknown_provider && <p className="warn" role="alert">Giá trị SMS_PROVIDER không đúng. Chọn một trong: {s.providers.map((p) => p.key).join(', ')}.</p>}
      {s.blocked && <p className="warn" role="alert">Đang chạy thật mà chưa cấu hình nhà cung cấp: mọi tin sẽ bị từ chối (503).</p>}
      {s.missing?.length > 0 && <p data-sms="missing">Còn thiếu (điền ở khung Cấu hình): {s.missing.map((m) => <code key={m}>{m} </code>)}</p>}
      {s.channel === 'zalo' ? (
        <p data-sms="channel">Tin gửi qua <b>Zalo</b> tới tài khoản Zalo của số điện thoại. Không gửi SMS.</p>
      ) : (
        <>
          <p>Brandname: <b>{s.brandname || 'chưa đặt'}</b></p>
          <p>
            Địa chỉ nhận trạng thái tin (DLR):{' '}
            {s.callback_url ? (
              <>
                <code data-sms="callback" style={{ wordBreak: 'break-all' }}>{s.callback_url}</code>{' '}
                <Button variant="ghost" icon="clipboard-list" id="sms-copy" onClick={() => copy(s.callback_url)}>Chép</Button>
                <br /><span className="muted">Nhà cung cấp gọi bằng {s.dlr_method || '?'}. Dán vào cấu hình nhà cung cấp.</span>
              </>
            ) : <span className="muted">Chưa có. {s.provider === 'mock' ? 'Chỉ cần khi chạy thật.' : 'Đặt biến PUBLIC_URL (địa chỉ gốc của máy chủ, https) để có địa chỉ này.'}</span>}
          </p>
        </>
      )}
      <p className="muted">Nhà cung cấp có thể chọn: {s.providers.map((p) => `${p.key} (${p.label})`).join('; ')}. Khóa điền ở khung Cấu hình, lưu mã hóa.</p>
    </Card>
  );
}

function Limits({ l }) {
  return (
    <Card title="Giới hạn chống lạm dụng" icon="shield" id="sms-limits">
      <Table rows={[
        { k: 'Toàn hệ thống mỗi ngày', v: l.daily_max, env: 'SMS_DAILY_MAX' },
        { k: 'Mỗi phòng khám mỗi ngày', v: l.tenant_daily_max, env: 'SMS_TENANT_DAILY_MAX' },
        { k: 'Mỗi số điện thoại trong 10 phút', v: l.phone_10min_max, env: 'SMS_PHONE_10MIN_MAX' },
        { k: 'Mỗi số điện thoại mỗi ngày', v: l.phone_day_max, env: 'SMS_PHONE_DAY_MAX' },
        { k: 'Tin quảng cáo mỗi người mỗi ngày', v: l.ads_phone_day_max, env: 'SMS_ADS_PHONE_DAY_MAX' },
      ]} rowKey="env" columns={[{ key: 'k', label: 'Giới hạn' }, { key: 'v', label: 'Tối đa', num: true, render: (r) => num(r.v) }, { key: 'env', label: 'Tên khóa', render: (r) => <code>{r.env}</code> }]} />
    </Card>
  );
}

function Templates({ list, zalo }) {
  return (
    <Card title="Mẫu tin" icon="invoice" id="sms-templates">
      {zalo ? (
        <Muted>Zalo: tạo mẫu ZNS trên tài khoản Zalo của bạn, đặt tham số đúng tên trong ngoặc (vd. {'{code}'}, {'{minutes}'}), chờ Zalo duyệt. Rồi ghi khóa=mã mẫu vào ô "Zalo: mã mẫu ZNS".</Muted>
      ) : (
        <Muted>Khi dùng brandname chăm sóc khách hàng, nhà mạng yêu cầu đăng ký đúng nội dung từng mẫu. {'{code}'}, {'{minutes}'}... là chỗ điền giá trị.</Muted>
      )}
      <Table rows={list} rowKey="key" columns={[
        { key: 'key', label: 'Khóa', render: (t) => <code>{t.key}</code> },
        { key: 'kind', label: 'Loại', render: (t) => KIND[t.kind] || t.kind },
        { key: 'label', label: 'Dùng cho' },
        { key: 'text', label: zalo ? 'Nội dung mẫu (tham số trong ngoặc)' : 'Nội dung để đăng ký', render: (t) => <code style={{ whiteSpace: 'pre-wrap' }}>{t.text}</code> },
        ...(zalo ? [{ key: 'zalo_id', label: 'Mã mẫu Zalo', render: (t) => (t.zalo_id ? <code data-zalo-id={t.key}>{t.zalo_id}</code> : <Tag tone="warn">chưa có</Tag>) }] : []),
      ]} />
    </Card>
  );
}

function TestSend({ onSent }) {
  const [phone, setPhone] = useState('');
  const [res, setRes] = useState(null);
  const [send, busy] = useAction(async () => { const r = await api('/api/platform/sms/test', 'POST', { phone }); setRes(r); return r; },
    { ok: (r) => (r.mock ? 'Đã ghi tin thử (mô phỏng, không gửi thật)' : 'Đã đưa tin thử vào hàng gửi'), after: onSent });
  return (
    <Card title="Gửi thử" icon="message" id="sms-test">
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <Field label="Số điện thoại nhận"><input id="sms-test-phone" type="tel" inputMode="tel" maxLength={20} placeholder="0901234567" value={phone} onChange={(e) => setPhone(e.target.value)} required /></Field>
        <Button variant="pri" type="submit" icon="message" id="sms-test-send" busy={busy}>Gửi tin thử</Button>
      </form>
      {res && <p id="sms-test-out" role="status">{res.mock ? 'Mô phỏng: tin đã ghi nhật ký, chưa gửi thật.' : 'Đã đưa vào hàng gửi.'} Số đoạn: {res.segments}.</p>}
    </Card>
  );
}

function Log({ reloadKey }) {
  const [f, setF] = useState({ tenant: '', status: '', kind: '' });
  const [applied, setApplied] = useState(f);
  const list = useApi('/api/platform/sms/log' + qs({ ...applied, _: reloadKey }));
  return (
    <Card title="Nhật ký gửi" icon="log" id="sms-log" actions={<Button variant="ghost" icon="refresh" id="sms-log-reload" onClick={() => list.reload()}>Tải lại</Button>}>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setApplied({ ...f, tenant: f.tenant.trim() }); }}>
        <Field label="Phòng khám"><input id="sms-lt" maxLength={12} placeholder="Mã, ví dụ PK002" value={f.tenant} onChange={(e) => setF({ ...f, tenant: e.target.value })} /></Field>
        <Field label="Trạng thái"><Select id="sms-ls" placeholder="Tất cả" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={STATUS} /></Field>
        <Field label="Loại"><Select id="sms-lk" placeholder="Tất cả" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={KIND} /></Field>
        <Button type="submit" id="sms-lf" icon="search">Lọc</Button>
      </form>
      <Async state={list}>{(d) => (
        <Table rows={d.items} empty={<Empty text="Chưa có tin nào" icon="inbox" />} columns={[
          { key: 'created_at', label: 'Lúc', render: (r) => date(r.created_at) },
          { key: 'tenant_code', label: 'Phòng khám', render: (r) => r.tenant_code || 'Hệ thống' },
          { key: 'kind', label: 'Loại', render: (r) => KIND[r.kind] || r.kind },
          { key: 'template', label: 'Mẫu', render: (r) => (r.template ? <code>{r.template}</code> : 'Tự soạn') },
          { key: 'phone', label: 'Số nhận' },
          { key: 'segments', label: 'Đoạn', num: true },
          { key: 'status', label: 'Trạng thái', render: (r) => <><Tag tone={STATUS_TONE[r.status]}>{STATUS[r.status] || r.status}</Tag>{r.error && <><br /><span className="muted">{r.error}</span></>}</> },
          { key: 'provider', label: 'Nhà cung cấp' },
        ]} />
      )}</Async>
    </Card>
  );
}

function Usage({ reloadKey }) {
  const [month, setMonth] = useState(thisMonth());
  const st = useApi('/api/platform/sms/usage' + qs({ month, _: reloadKey }));
  return (
    <Card title="Thống kê theo tháng" icon="chart" id="sms-usage">
      <Toolbar>
        <Field label="Tháng"><input id="sms-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field>
      </Toolbar>
      <Async state={st}>{(d) => (
        <>
          <Table rows={d.items} rowKey={(r) => r.tenant_code || '-'} empty={<Empty text={`Tháng ${d.month} chưa có tin nào`} icon="inbox" />} columns={[
            { key: 'tenant_code', label: 'Phòng khám', render: (r) => r.tenant_code || 'Hệ thống' },
            { key: 'messages', label: 'Tin', num: true, render: (r) => num(r.messages) },
            { key: 'segments', label: 'Đoạn', num: true, render: (r) => num(r.segments) },
            { key: 'delivered', label: 'Đã nhận', num: true, render: (r) => num(r.delivered) },
            { key: 'failed', label: 'Lỗi', num: true, render: (r) => num(r.failed) },
            { key: 'billable_segments', label: 'Tính cước (đoạn)', num: true, render: (r) => num(r.billable_segments) },
          ]} />
          <Muted>Tính cước = số đoạn của tin đã gửi hoặc đã nhận. Tin mô phỏng, lỗi và quá hạn không tính. Giờ Việt Nam.</Muted>
        </>
      )}</Async>
    </Card>
  );
}

export default function Sms() {
  const st = useApi('/api/platform/sms/status');
  const [tick, setTick] = useState(0);
  return (
    <>
      <Async state={st}>{(s) => (
        <>
          <StatusCard s={s} />
          {s.zalo && <ZaloCard z={s.zalo} onChecked={st.reload} />}
          <GatewayConfig channel="sms" onSaved={st.reload} />
          <Limits l={s.limits} />
          <Templates list={s.templates} zalo={s.channel === 'zalo'} />
        </>
      )}</Async>
      <TestSend onSent={() => setTick((n) => n + 1)} />
      <Log reloadKey={tick} />
      <Usage reloadKey={tick} />
    </>
  );
}
