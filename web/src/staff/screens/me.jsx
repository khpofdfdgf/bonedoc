// "Tôi": thông tin tài khoản, đổi app theo vai trò, thông báo đẩy, cài app, việc chờ gửi khi mất mạng, bản đầy đủ, đăng xuất.
import { useEffect, useState } from 'react';
import { useStaff, toast } from '../lib.js';
import { Btn, Item, Screen, Section, Toggle, Badge } from '../ui.js';
import { pushState, pushSupported, enablePush, disablePush, testPush } from '../../lib/push.js';
import { useOutbox } from '../../lib/outbox.js';
import { canInstall, promptInstall, isStandalone, installHelp } from '../pwa.js';
import { ownerOf, setOwner } from '../pushOwner.js';

export default function Me({ me }) {
  const { apps, app, setApp, logout } = useStaff();
  const [push, setPush] = useState('unsupported');
  const [busy, setBusy] = useState(false);
  const box = useOutbox();
  useEffect(() => { let live = true; pushState('staff').then((s) => { if (live) setPush(s); }, () => {}); return () => { live = false; }; }, []);
  const togglePush = async (on) => {
    setBusy(true);
    try {
      const ok = on ? await enablePush('staff') : await disablePush('staff');
      if (!ok && on) toast('Chưa bật được thông báo (trình duyệt chặn hoặc chưa hỗ trợ)', true);
      if (ok) setOwner(on ? ownerOf(me) : '');   // máy dùng chung: nhớ ai bật (pushOwner.js)
      setPush(await pushState('staff'));
    } finally { setBusy(false); }
  };
  // Đối tác: loại đối tác + vị trí (vd. "Chẩn đoán hình ảnh · Bác sĩ đọc phim"); nhân viên: các vai trò.
  const roles = me.user.kind === 'partner'
    ? [me.partner_types?.[me.user.partner_type] || 'Đối tác', me.partner_roles?.[me.user.partner_type]?.[me.user.partner_role]?.label].filter(Boolean).join(' · ')
    : (me.user.roles || []).map((r) => me.roles?.[r] || r).join(', ');
  return (
    <Screen title="Tôi">
      <Section title="Tài khoản">
        <div className="pa-list">
          <Item icon="user" title={me.user.full_name} sub={`${me.user.username} · ${roles}`} />
          <Item icon="building" title={me.tenant?.name || 'Phòng khám'} sub={me.tenant?.code || ''} />
        </div>
      </Section>
      {apps.length > 1 && (
        <Section title="App theo vai trò">
          <div className="pa-list">
            {apps.map((a) => <Item key={a.key} icon={a.icon} title={a.label} right={a.key === app?.key ? <Badge tone="brand">Đang dùng</Badge> : null} onClick={() => setApp(a.key)} />)}
          </div>
        </Section>
      )}
      {me.user.kind !== 'partner' && (<Section title="Nhân sự">
        <div className="pa-list">
          <Item icon="timer" title="Chấm công" sub="Quét mã QR tại quầy, xem công gần đây" href="#me_attendance" />
          <Item icon="receipt" title="Phiếu lương, hợp đồng" sub="Tải PDF của chính mình" href="#me_payslips" />
        </div>
      </Section>)}
      <Section title="Bảo mật đăng nhập">
        <div className="pa-list">
          <Item icon="shield" title="Phiên đăng nhập" sub="Thiết bị đang đăng nhập, đăng xuất từ xa" href="#me_sessions" />
          {me.user.kind !== 'partner' && <Item icon="qr" title="Quét mã đăng nhập máy tính" sub="Đăng nhập máy tính bằng điện thoại này" href="#me_qrlogin" />}
        </div>
      </Section>
      <Section title="Trên máy này">
        <div className="pa-list">
          <Toggle label="Thông báo đẩy" sub={push === 'unsupported' ? 'Trình duyệt chưa hỗ trợ (iPhone: cài app vào màn hình chính trước)' : push === 'denied' ? 'Đã bị chặn trong cài đặt trình duyệt' : 'Kết quả nguy kịch, việc mới cần làm'}
            checked={push === 'on'} disabled={busy || !pushSupported() || push === 'denied' || push === 'unsupported'} onChange={togglePush} />
          {push === 'on' && <Item icon="bell" title="Gửi thử một thông báo" onClick={async () => { if (await testPush('staff')) toast('Đã gửi thử'); }} />}
          {!isStandalone() && canInstall() && <Item icon="download" title="Cài app vào màn hình chính" onClick={() => promptInstall()} />}
          {!isStandalone() && !canInstall() && installHelp() && <Item icon="info" title="Cài app vào màn hình chính" sub={installHelp()} />}
          <Item icon="upload" title="Việc chờ gửi (mất mạng)" right={box.pending ? <Badge tone="warn">{box.pending}</Badge> : <Badge tone="ok">0</Badge>}
            onClick={box.pending ? () => box.flush() : undefined} />
          <Item icon="scan" title="Kiểm tra camera, quét mã" href="#scan" />
        </div>
      </Section>
      <Section title="Khác">
        <div className="pa-list">
          <Item icon="panel-left" title="Mở bản đầy đủ (máy tính)" sub="Mọi chức năng, đổi mật khẩu, bảo mật 2 lớp" href="/quan-ly" />
        </div>
      </Section>
      <Btn kind="secondary" block icon="logout" onClick={logout}>Đăng xuất</Btn>
    </Screen>
  );
}
