// "Phiên đăng nhập" của chính mình: nơi đang đăng nhập (thiết bị, mạng đã che bớt, giờ), đăng xuất từng phiên hoặc mọi thiết bị khác,
// và cảnh báo đăng nhập từ thiết bị mới. Dùng chung cho nhân viên (/api/auth/sessions) và quản trị nền tảng (/api/platform/sessions).
import { raw } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Icon, Table, Tag, confirmBox, toast } from '../../ui/index.js';

export function SessionsPanel({ base = '/api/auth/sessions', onBack, onSeen, id = 'sessions' }) {
  const st = useApi(base);
  const [revoke, busyRevoke] = useAction(async (s) => {
    if (!(await confirmBox(s.current ? 'Đăng xuất khỏi thiết bị này?' : `Đăng xuất phiên trên ${s.device}?`, { title: 'Đăng xuất phiên', okText: 'Đăng xuất' }))) return;
    const { ok, data } = await raw(base + '/revoke', 'POST', { id: s.id });
    if (!ok) { toast(data.error || 'Không đăng xuất được', true); st.reload(); return; }
    toast(s.current ? 'Đã đăng xuất' : 'Đã đăng xuất phiên trên ' + s.device);
    st.reload();
  });
  const [others, busyOthers] = useAction(async () => {
    if (!(await confirmBox('Đăng xuất mọi thiết bị khác? Thiết bị này vẫn giữ nguyên.', { title: 'Đăng xuất mọi thiết bị khác', okText: 'Đăng xuất' }))) return;
    const { ok, data } = await raw(base + '/revoke-others', 'POST', {});
    if (!ok) { toast(data.error || 'Không đăng xuất được', true); return; }
    toast(data.count ? `Đã đăng xuất ${data.count} thiết bị khác` : 'Không có thiết bị khác đang đăng nhập');
    st.reload();
  });
  const [seen] = useAction(async () => { await raw(base + '/alerts/read', 'POST', {}); st.reload(); onSeen?.(); });
  return (
    <div id={id}>
      <Async state={st}>{(d) => {
        const unread = d.alerts.filter((a) => !a.read_at);
        const others_n = d.sessions.filter((s) => !s.current).length;
        return (
          <>
            {unread.length > 0 && (
              <Card title="Đăng nhập từ thiết bị mới" icon="bell" id="login-alerts">
                {unread.map((a) => (
                  <p key={a.id} className="warn" role="alert" data-alert>
                    <b>{date(a.at)}</b>: có đăng nhập từ <b>{a.device}</b>, mạng {a.network}. Nếu không phải bạn, hãy đổi mật khẩu ngay{a.emailed ? ' (đã gửi email báo cho bạn)' : ''}.
                  </p>
                ))}
                <Button variant="ghost" icon="check" data-a="seen" onClick={() => seen()}>Đã xem, là tôi</Button>
              </Card>
            )}
            <Card title="Phiên đăng nhập" icon="shield">
              <p className="muted">Các thiết bị đang đăng nhập vào tài khoản của bạn. Thấy thiết bị lạ thì đăng xuất nó và đổi mật khẩu.</p>
              <Table rows={d.sessions} empty="Không có phiên nào" columns={[
                { key: 'device', label: 'Thiết bị', render: (s) => <><b>{s.device}</b>{s.current && <> <Tag tone="ok">Thiết bị này</Tag></>}{s.via === 'qr' && <> <Tag>Mã QR</Tag></>}</> },
                { key: 'ip', label: 'Mạng', render: (s) => <span data-f="ip">{s.ip}</span> },
                { key: 'created_at', label: 'Đăng nhập lúc', render: (s) => date(s.created_at) },
                { key: 'last_seen', label: 'Hoạt động gần nhất', render: (s) => date(s.last_seen) },
                { key: 'act', label: '', render: (s) => <Button variant="ghost" icon="logout" data-a="revoke" disabled={busyRevoke} onClick={() => revoke(s)}>{s.current ? 'Đăng xuất' : 'Đăng xuất phiên này'}</Button> },
              ]} />
              <div className="gap-top inline">
                <Button variant="danger" icon="logout" id="revoke-others" disabled={!others_n || busyOthers} onClick={() => others()}>Đăng xuất mọi thiết bị khác</Button>
                {onBack && <Button variant="ghost" icon="arrow-left" id="sessions-back" onClick={onBack}>Quay lại</Button>}
              </div>
            </Card>
            {d.alerts.length > 0 && (
              <Card title="Đăng nhập thiết bị mới gần đây" icon="bell">
                <Table rows={d.alerts} columns={[
                  { key: 'at', label: 'Lúc', render: (a) => date(a.at) },
                  { key: 'device', label: 'Thiết bị' },
                  { key: 'network', label: 'Mạng' },
                  { key: 'emailed', label: 'Email báo', render: (a) => (a.emailed ? 'Đã gửi' : '') },
                ]} />
              </Card>
            )}
          </>
        );
      }}</Async>
      <p className="muted"><Icon name="info" size={14} /> Hết 8 giờ hoặc 30 phút không thao tác, phiên tự đăng xuất.</p>
    </div>
  );
}
