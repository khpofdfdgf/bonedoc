// Tài khoản admin hệ thống: đổi mật khẩu, bật 2FA bằng QR (cổng nền tảng chưa có API tắt 2FA hay tạo lại mã dự phòng), phiên đăng nhập và cảnh báo thiết bị mới.
import { useEffect, useState } from 'react';
import { raw } from '../../lib/api.js';
import { Icon, Loading, Stat, Stats, toast } from '../../ui/index.js';
import { BackupCodes, PasswordForm, TotpSetup } from '../../shell/auth/index.jsx';
import { SessionsPanel } from '../../shell/auth/Sessions.jsx';
import { usePlatform } from '../ctx.js';

export default function Account() {
  const { admin, reload } = usePlatform();
  const [pwKey, setPwKey] = useState(0);
  const changePassword = async (old_password, new_password) => {
    const { ok, data } = await raw('/api/platform/password', 'POST', { old_password, new_password });
    if (!ok) return { error: data.error || 'Không đổi được mật khẩu', field: data.field || 'old_password' };
    toast('Đã đổi mật khẩu');
    setPwKey((k) => k + 1);   // xóa các ô vừa nhập
    return {};
  };
  return (
    <>
      <Stats>
        <Stat label="Tài khoản" value={admin.username} />
        <Stat label="Xác thực 2 lớp" value={admin.totp_enabled ? 'Đang bật' : 'Chưa bật'} />
      </Stats>
      <div className="grid">
        <div id="pw"><PasswordForm key={pwKey} username={admin.username} onSubmit={changePassword} /></div>
        <div id="tw">{admin.totp_enabled
          ? <div className="card login"><h3 className="inline"><Icon name="shield" /> Xác thực 2 lớp đang bật</h3><p className="muted">Tài khoản này đã bật 2FA.</p></div>
          : <Enable2fa onDone={reload} />}</div>
      </div>
      <SessionsPanel base="/api/platform/sessions" onSeen={reload} />
    </>
  );
}

function Enable2fa({ onDone }) {
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    raw('/api/platform/2fa/setup', 'POST').then(({ ok, data }) => (ok ? setSetup(data) : setErr(data.error || 'Không tạo được mã 2FA')), () => setErr('Không kết nối được máy chủ'));
  }, []);
  if (codes) return <BackupCodes codes={codes} onDone={() => { toast('Đã bật xác thực 2 lớp'); onDone(); }} />;
  if (err) return <div className="card warn">{err}</div>;
  if (!setup) return <Loading />;
  return <TotpSetup setup={setup}
    onEnable={async (code) => { const { ok, data } = await raw('/api/platform/2fa/enable', 'POST', { code }); if (!ok) return { error: data.error || 'Mã không đúng' }; setCodes(data.backup_codes); return {}; }} />;
}
