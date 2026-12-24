// An ninh (admin): sự kiện an ninh (quét luật), cảnh báo chưa xử lý, báo cáo 2FA.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { date } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Field, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import { joinStates } from './admin/common.jsx';

const KIND = { bulk_read: 'Đọc hàng loạt hồ sơ', bulk_export: 'Xuất dữ liệu lớn', login_failed: 'Đăng nhập sai nhiều lần', admin_new_ip: 'Quản trị đăng nhập từ IP lạ' };
const SEV = { high: ['bad', 'Cao'], medium: ['warn', 'Trung bình'], low: [undefined, 'Thấp'] };
const Sev = ({ s }) => (SEV[s] ? <Tag tone={SEV[s][0]}>{SEV[s][1]}</Tag> : s);

// Cài đặt đăng nhập của phòng khám: cảnh báo đăng nhập từ thiết bị mới, đăng nhập máy tính bằng mã QR (chủ phòng khám đổi; mặc định bật).
function LoginSettings({ owner }) {
  const st = useApi('/api/adm/security/login-settings');
  const [save, saving] = useAction(async (patch) => { await api('/api/adm/security/login-settings', 'POST', patch); toast('Đã lưu'); }, { after: () => st.reload() });
  return (
    <Card title="Đăng nhập: cảnh báo và mã QR" icon="lock" id="login-settings">
      <Async state={st}>{(s) => (
        <>
          <label className="check"><input type="checkbox" id="ls-alert" checked={s.login_alert} disabled={!owner || saving} onChange={(e) => save({ login_alert: e.target.checked })} />
            {' '}Báo khi có đăng nhập từ thiết bị mới (trong phần mềm, và qua email nếu tài khoản có email và hệ thống đã cấu hình gửi email)</label>
          <label className="check"><input type="checkbox" id="ls-qr" checked={s.qr_login} disabled={!owner || saving} onChange={(e) => save({ qr_login: e.target.checked })} />
            {' '}Cho đăng nhập máy tính bằng mã QR (quét bằng app nhân viên trên điện thoại đã đăng nhập)</label>
          {!owner && <p className="muted">Chỉ chủ phòng khám đổi được các cài đặt này.</p>}
        </>
      )}</Async>
    </Card>
  );
}

export default function AdmSecurity() {
  const { roles: roleNames, user } = useSession();
  const [status, setStatus] = useState('open');
  const events = useApi('/api/adm/security/events' + (status ? '?status=' + status : ''));
  const alerts = useApi('/api/adm/alerts?open=1');
  const tfa = useApi('/api/adm/security/2fa-report');
  const st = joinStates(events, alerts, tfa);
  const reload = st.reload;
  const [scan, scanning] = useAction(async () => {
    const r = await api('/api/adm/security/scan', 'POST', {});
    toast(r.created ? `Phát hiện ${r.created} sự kiện mới` : 'Không có sự kiện mới');
  }, { after: reload });

  return (
    <Async state={st}>
      {([ev, al, t]) => {
        const secAlerts = al.filter((a) => !a.acked_at);
        return (
          <>
            <Stats>
              <Stat label="Sự kiện đang mở" value={ev.items.filter((x) => x.status === 'open').length} />
              <Stat label="Cảnh báo chưa xử lý" value={secAlerts.length} />
              <Stat label="Tài khoản bắt buộc 2FA chưa bật" value={t.required_without_2fa} />
              <Stat label="Tài khoản đã bật 2FA" value={`${t.enabled}/${t.total_accounts}`} />
            </Stats>
            <LoginSettings owner={!!user.owner} />
            <Card title="Sự kiện an ninh" icon="shield">
              <Toolbar>
                <Field label="Trạng thái">
                  <Select value={status} onChange={(e) => setStatus(e.target.value)} options={[['open', 'Đang mở'], ['resolved', 'Đã xử lý'], ['', 'Tất cả']]} />
                </Field>
                <Button variant="pri" icon="shield" onClick={() => scan()} busy={scanning}>Quét ngay</Button>
              </Toolbar>
              <Events items={ev.items} status={status} onDone={reload} />
              <p className="muted">Quy tắc: đọc nhiều hơn 50 hồ sơ bệnh nhân khác nhau trong 10 phút; xuất từ 1000 bản ghi hoặc từ 5 lần trong 10 phút; sai mật khẩu từ 5 lần trong 10 phút (theo IP hoặc tài khoản); quản trị đăng nhập từ IP chưa từng thấy. Trang tự quét tối đa mỗi phút một lần.</p>
            </Card>
            <Card title="Cảnh báo chưa xử lý" icon="bell">
              <Alerts items={secAlerts} onDone={reload} />
            </Card>
            <Card title="Báo cáo xác thực hai lớp (2FA)" icon="lock">
              <Table rowKey="username" empty="Mọi tài khoản trong phạm vi đã bật 2FA" emptyIcon="lock" rows={t.without_2fa} columns={[
                { key: 'username', label: 'Tài khoản' },
                { key: 'full_name', label: 'Họ tên' },
                { key: 'roles', label: 'Vai trò', render: (u) => <>{u.roles.map((r) => roleNames?.[r] || r).join(', ')}{u.partner_type && <span className="muted"> ({u.partner_type})</span>}</> },
                { key: 'required', label: 'Bắt buộc 2FA', render: (u) => (u.required ? <><Tag tone="bad">Bắt buộc</Tag> <span className="muted">{u.reasons.join(', ')}</span></> : <Tag>Khuyến nghị</Tag>) },
                { key: 'core', label: 'Lõi đã cưỡng chế', render: (u) => (u.core_enforced ? <Tag tone="ok">Có</Tag> : <Tag tone="warn">Chưa</Tag>) },
              ]} />
              <p className="muted">{t.note} Cài đặt bắt buộc toàn hệ thống (security.require_2fa): {t.require_2fa_setting ? 'đang bật' : 'đang tắt'}.</p>
            </Card>
          </>
        );
      }}
    </Async>
  );
}

function Events({ items, status, onDone }) {
  const [resolve] = useAction(async (x) => {
    const note = await promptBox('Ghi chú xử lý sự kiện (đã kiểm tra gì, kết luận):', { required: true, multiline: true, title: 'Xử lý sự kiện' });
    if (!note) return;
    await api(`/api/adm/security/events/${x.id}/resolve`, 'POST', { note });
    toast('Đã đóng sự kiện');
    onDone();
  });
  return (
    <Table rows={items} empty={status === 'open' ? 'Không có sự kiện an ninh đang mở' : 'Chưa có sự kiện'} emptyIcon="shield" columns={[
      { key: 'at', label: 'Thời điểm', render: (x) => date(x.window_end || x.created_at) },
      { key: 'kind', label: 'Loại', render: (x) => KIND[x.kind] || x.kind },
      { key: 'severity', label: 'Mức', render: (x) => <Sev s={x.severity} /> },
      { key: 'who', label: 'Người dùng / IP', render: (x) => <>{x.full_name || x.username || ''} <span className="muted">{x.ip || ''}</span></> },
      { key: 'message', label: 'Mô tả' },
      { key: 'status', label: 'Trạng thái', render: (x) => (x.status === 'open' ? <Tag tone="warn">Đang mở</Tag> : <><Tag tone="ok">Đã xử lý</Tag><div className="muted">{x.resolve_note || ''}</div></>) },
      { key: 'act', label: '', render: (x) => (x.status === 'open' ? <Button variant="ghost" icon="check" data-a="resolve" onClick={() => resolve(x)}>Xử lý</Button> : null) },
    ]} />
  );
}

function Alerts({ items, onDone }) {
  const [ack] = useAction(async (a) => { await api(`/api/adm/alerts/${a.id}/ack`, 'POST', {}); toast('Đã xác nhận cảnh báo'); onDone(); });
  return (
    <Table rows={items} empty="Không có cảnh báo chưa xử lý" emptyIcon="bell" columns={[
      { key: 'created_at', label: 'Thời điểm', render: (x) => date(x.created_at) },
      { key: 'kind', label: 'Loại' },
      { key: 'severity', label: 'Mức', render: (a) => <Sev s={a.severity} /> },
      { key: 'message', label: 'Nội dung' },
      { key: 'delivery', label: 'Kênh gửi', className: 'muted' },
      { key: 'act', label: '', render: (a) => <Button variant="ghost" icon="check" data-a="ack" onClick={() => ack(a)}>Đã xử lý</Button> },
    ]} />
  );
}
