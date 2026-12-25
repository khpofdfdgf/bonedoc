// Tab Tài khoản: thông tin, hồ sơ người, liên kết phòng khám, hộp thư, chia sẻ (nhóm CS), bảo mật, quyền riêng tư, cài app, đăng xuất.
// Mục của nhóm khác (sharing, share_requests, access_log) chỉ hiện khi màn hình đó đã có trong bản dựng.
import screens from 'virtual:patient-screens';
import { papi, useAct } from '../lib.js';
import { pauseBeforeLogout } from '../../lib/push.js';
import { canInstall, installHelp, isStandalone, promptInstall } from '../pwa.js';
import { Badge, Btn, Icon, Item, Screen, Section, ask } from '../ui.jsx';
import '../lk/lk.css';
import PushToggle from '../wp/PushToggle.jsx';

export const tab = 'account';
const has = (k) => Object.prototype.hasOwnProperty.call(screens, k);

export default function Account({ me, profile }) {
  const [logout, busy] = useAct(async () => {
    await pauseBeforeLogout('patient');   // máy dùng chung: tài khoản đã đăng xuất không còn nhận tin đẩy trên máy này
    try { await papi('/auth/logout', 'POST', {}, { quiet: true }); } catch { /* đã hết phiên */ }
    location.hash = '#home'; location.reload();
  });
  const self = (me.profiles || []).find((p) => p.is_self);
  const links = me.links || [];
  const pending = me.pending_link_requests || 0, unread = me.unread_notifications || 0;
  const install = canInstall() && !isStandalone();
  const confirmLogout = async () => { if (await ask('Đăng xuất khỏi app trên thiết bị này?', { ok: 'Đăng xuất', title: 'Đăng xuất' })) logout(); };
  return (
    <Screen title="Tài khoản">
      <div className="pa-card lk-account">
        <span className="lk-avatar" aria-hidden="true">{(self?.full_name || '?').trim().split(/\s+/).pop()?.[0]?.toUpperCase()}</span>
        <div>
          <b>{self?.full_name}</b>
          <p className="pa-muted">{me.account?.phone_masked}</p>
        </div>
      </div>

      <Section title="Hồ sơ và phòng khám">
        <div className="pa-list">
          <Item icon="users" title="Hồ sơ của tôi và người nhà" sub={`${(me.profiles || []).length} hồ sơ`} href="#profiles" />
          <Item icon="link" title="Phòng khám đã liên kết" sub={links.length ? `${links.length} liên kết` : 'Chưa liên kết phòng khám nào'} href="#links" />
          <Item icon="qr" title="Nhận hồ sơ bằng mã của phòng khám" sub="Mã in trên phiếu hoặc đơn thuốc" href="#link_claim" />
          <Item icon="id-card" title="Mã của tôi" sub="Đưa cho nhân viên để liên kết" href="#my_code" />
          <Item icon="inbox" title="Yêu cầu liên kết từ phòng khám" right={pending ? <Badge tone="warn">{pending}</Badge> : null} href="#link_requests" />
        </div>
      </Section>

      <Section title="Ưu đãi">
        <div className="pa-list">
          <Item icon="message" title="Trợ lý AI" sub="Hỏi đáp, đặt lịch, xem thuốc" href="#ai" />
          <Item icon="stethoscope" title="Nhắn bác sĩ" sub="Trao đổi với bác sĩ của phòng khám" onClick={() => { try { localStorage.setItem('pa.ai.mode', JSON.stringify('split')); } catch { /* riêng tư */ } location.hash = '#ai'; }} />
          <Item icon="wallet" title="Ví voucher" sub="Voucher, nhập mã, hiện mã cho thu ngân quẹt" href="#vouchers" />
        </div>
      </Section>

      <Section title="Thông báo và chia sẻ">
        <div className="pa-list">
          <Item icon="bell" title="Hộp thư thông báo" right={unread ? <Badge tone="bad">{unread} mới</Badge> : null} href="#notifications" />
          <PushToggle realm="patient" />
          <Item icon="megaphone" title="Tin khuyến mãi" sub="Ngừng nhận tin khuyến mãi của từng phòng khám" href="#marketing" />
          {has('sharing') && <Item icon="shield" title="Chia sẻ giữa các phòng khám" sub="Bật/tắt, xem ai đã xem" href="#sharing" />}
          {has('share_requests') && <Item icon="eye" title="Yêu cầu xem hồ sơ" href="#share_requests" />}
          {has('access_log') && <Item icon="clock" title="Ai đã xem hồ sơ của tôi" href="#access_log" />}
        </div>
      </Section>

      <Section title="Bảo mật và dữ liệu">
        <div className="pa-list">
          <Item icon="key" title="Bảo mật và thiết bị" sub="Thiết bị đang đăng nhập" href="#security" />
          <Item icon="lock" title="Quyền riêng tư và dữ liệu của tôi" sub="Xuất dữ liệu, xóa tài khoản" href="#privacy" />
          <Item icon="file-medical" title="Điều khoản sử dụng" href="#terms" />
          <a className="pa-item tap" href="/api/platform/public/guide/go?screen=patient" target="_blank" rel="noopener"><span className="pa-item-ic"><Icon name="info" size={20} /></span><span className="pa-item-tx"><span className="pa-item-t">Hướng dẫn dùng app</span></span></a>
        </div>
      </Section>

      {install && <Btn kind="secondary" icon="download" block onClick={() => promptInstall()}>Cài app lên màn hình chính</Btn>}
      {!install && !isStandalone() && installHelp() ? <p className="pa-fine">{installHelp()}</p> : null}
      <Btn kind="ghost" icon="logout" block busy={busy} onClick={confirmLogout}>Đăng xuất</Btn>
      <p className="pa-fine">Đang xem hồ sơ: {profile?.full_name}</p>
    </Screen>
  );
}
