// "Phiên đăng nhập" trong Tôi (điện thoại): các thiết bị đang đăng nhập tài khoản này, đăng xuất từng thiết bị hoặc mọi thiết bị khác,
// cảnh báo đăng nhập từ thiết bị mới. API: /api/auth/sessions (core/sessions.js). Thông báo đẩy "Đăng nhập từ thiết bị mới" mở thẳng màn này.
import { api, date, toast, useApi } from '../lib.js';
import { Badge, Btn, Card, Empty, Item, Load, Screen, Section, ask } from '../ui.js';

export const tab = 'me';

export default function MeSessions() {
  const st = useApi('/api/auth/sessions');
  const revoke = async (s) => {
    if (!(await ask(s.current ? 'Đăng xuất khỏi thiết bị này?' : `Đăng xuất phiên trên ${s.device}?`, { title: 'Đăng xuất phiên', ok: 'Đăng xuất', cancel: 'Giữ lại' }))) return;
    try { await api('/api/auth/sessions/revoke', 'POST', { id: s.id }); toast('Đã đăng xuất'); st.reload(); } catch { st.reload(); }
  };
  const others = async () => {
    if (!(await ask('Đăng xuất mọi thiết bị khác? Điện thoại này vẫn giữ nguyên.', { title: 'Đăng xuất thiết bị khác', ok: 'Đăng xuất', cancel: 'Giữ lại' }))) return;
    const r = await api('/api/auth/sessions/revoke-others', 'POST', {});
    toast(r.count ? `Đã đăng xuất ${r.count} thiết bị khác` : 'Không có thiết bị khác'); st.reload();
  };
  const seen = async () => { await api('/api/auth/sessions/alerts/read', 'POST', {}); st.reload(); };
  return (
    <Screen title="Phiên đăng nhập" back="me">
      <Load s={st}>
        {(d) => {
          const unread = d.alerts.filter((a) => !a.read_at);
          return (
            <>
              {unread.length ? (
                <Section title="Đăng nhập từ thiết bị mới">
                  {unread.map((a) => <Card tone="warn" key={a.id} data-alert><p style={{ margin: 0 }}><b>{date(a.at)}</b>: {a.device}, mạng {a.network}. Nếu không phải bạn, hãy đổi mật khẩu ngay.</p></Card>)}
                  <Btn kind="secondary" icon="check" onClick={seen}>Đã xem, là tôi</Btn>
                </Section>
              ) : null}
              <Section title="Đang đăng nhập">
                {d.sessions.length ? (
                  <div className="pa-list">
                    {d.sessions.map((s) => (
                      <Item key={s.id} icon={/Android|iPhone|iPad/.test(s.device) ? 'phone' : 'panel-left'} title={s.device}
                        sub={`Mạng ${s.ip} · đăng nhập ${date(s.created_at)} · hoạt động ${date(s.last_seen)}`}
                        right={s.current ? <Badge tone="ok">Thiết bị này</Badge> : null} onClick={() => revoke(s)} />
                    ))}
                  </div>
                ) : <Empty icon="shield" title="Không có phiên nào" />}
                <p className="pa-muted">Bấm vào một dòng để đăng xuất thiết bị đó.</p>
                <Btn kind="secondary" block icon="logout" disabled={d.sessions.filter((s) => !s.current).length === 0} onClick={others}>Đăng xuất mọi thiết bị khác</Btn>
              </Section>
            </>
          );
        }}
      </Load>
    </Screen>
  );
}