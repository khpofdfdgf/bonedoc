// Hộp thư thông báo trong app. Bấm một thông báo: đánh dấu đã đọc, nếu có đường dẫn (#...) thì mở đúng màn hình đó.
import { papi, usePapi } from '../lib.js';
import { Btn, Empty, Item, Load, Screen } from '../ui.jsx';
import { dtLocal } from '../lk/util.js';
import { optoutPromo } from './marketing.jsx';
import '../lk/lk.css';

export const tab = 'account';
// kind do máy chủ đặt: nhắc lịch / tái khám / chờ / sắp đến lượt / mã nhận thuốc / CRM (modules/reception.js, delivery, crm). Loại lạ: chuông.
const ICON = { link: 'link', link_request: 'inbox', security: 'shield', result: 'file-medical', appointment: 'calendar', followup: 'calendar-check',
  waitlist: 'calendar-clock', queue: 'queue', delivery_otp: 'truck', care: 'heart', promo: 'megaphone' };

export default function Notifications({ reloadMe }) {
  const st = usePapi('/notifications');
  const open = async (n) => {
    if (!n.read) { try { await papi('/notifications/read', 'POST', { ids: [n.id] }, { quiet: true }); await reloadMe(); } catch { /* không đánh dấu được: vẫn mở */ } }
    if (typeof n.ref === 'string' && /^#[a-z_]+(\?[\w=&%.\-]*)?$/.test(n.ref)) location.hash = n.ref; else st.reload();
  };
  const stopPromo = async (n) => { if (await optoutPromo(n.tenant_code, n.tenant_name)) st.reload(); };
  const readAll = async () => { try { await papi('/notifications/read', 'POST', {}); await reloadMe(); st.reload(); } catch { /* đã có thông báo lỗi */ } };
  return (
    <Screen title="Thông báo" back="account" actions={st.data?.unread ? <Btn kind="ghost" onClick={readAll}>Đọc hết</Btn> : null}>
      <Load s={st} empty={(d) => !d.items.length} emptyView={<Empty icon="bell" title="Chưa có thông báo" text="Thông báo về lịch khám, kết quả, liên kết hồ sơ sẽ hiện ở đây." />}>
        {(d) => (
          <div className="pa-list">
            {d.items.map((n) => (
              <div key={n.id}>
                <Item className={'lk-notif' + (n.read ? ' read' : '')} icon={ICON[n.kind] || 'bell'} title={n.title}
                  sub={[n.body, [n.tenant_name, dtLocal(n.at)].filter(Boolean).join(' · ')].filter(Boolean).join('\n')}
                  right={n.read ? null : <span className="lk-unread" aria-label="Chưa đọc" />} onClick={() => open(n)} />
                {n.kind === 'promo' && n.tenant_code ? <Btn kind="ghost" data-act="promo-optout" onClick={() => stopPromo(n)}>Không nhận tin khuyến mãi từ phòng khám này</Btn> : null}
              </div>
            ))}
          </div>
        )}
      </Load>
    </Screen>
  );
}
