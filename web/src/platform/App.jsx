// Gốc cổng quản trị nền tảng: đăng nhập sysadmin -> (OTP) -> (đổi mật khẩu bắt buộc) -> (bật 2FA bắt buộc) -> khung.
import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthEvent, raw } from '../lib/api.js';
import { AskHost, Loading, Toaster, toast } from '../ui/index.js';
import { AuthCard, BackupCodes, LoginForm, OtpForm, PasswordForm, TotpSetup } from '../shell/auth/index.jsx';
import Layout from './Layout.jsx';

const BRAND = 'Quản trị nền tảng';

export default function App() {
  const [view, setView] = useState({ name: 'boot' });
  const [me, setMe] = useState(null);
  const loginName = useRef('sysadmin');

  const boot = useCallback(async () => {
    let r;
    try { r = await raw('/api/platform/me'); } catch { setView({ name: 'login', error: 'Không kết nối được máy chủ' }); return; }
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    if (r.status === 403 && d.must_change_password) { setView({ name: 'password' }); return; }
    if (r.status === 403 && d.must_setup_2fa) { setView({ name: 'setup2fa' }); return; }
    if (!r.ok) { setMe(null); setView({ name: 'login' }); return; }
    loginName.current = d.admin.username;
    if (d.admin.must_change_password) { setView({ name: 'password' }); return; }
    if (d.must_setup_2fa) { setView({ name: 'setup2fa' }); return; }
    setMe(d);
    setView({ name: 'main' });
  }, []);

  useEffect(() => { boot(); }, [boot]);
  useEffect(() => onAuthEvent(({ type }) => {
    if (type === 'login') { setMe(null); setView({ name: 'login' }); }
    else if (type === 'password') setView({ name: 'password' });
    else if (type === '2fa') setView({ name: 'setup2fa' });
  }), []);
  useEffect(() => { if (view.name !== 'main') { document.body.classList.add('bare'); document.title = BRAND; } }, [view.name]);

  const logout = useCallback(async () => {
    try { await raw('/api/platform/logout', 'POST'); } catch { /* hết phiên */ }
    setMe(null);
    location.hash = '';
    setView({ name: 'login' });
  }, []);

  const login = async ({ username, password }) => {
    loginName.current = username;
    const { ok, data } = await raw('/api/platform/login', 'POST', { username, password });
    if (!ok) return { error: data.error || 'Không đăng nhập được' };
    if (data.need_otp) { setView({ name: 'otp', challenge: data.challenge }); return {}; }
    boot();
    return {};
  };
  const otp = async (code) => {
    const { ok, status, data } = await raw('/api/platform/login/otp', 'POST', { challenge: view.challenge, code });
    if (!ok) return { error: data.error || 'Mã không đúng', restart: status === 401 && !data.field };
    boot();
    return {};
  };
  const changePassword = useCallback(async (old_password, new_password) => {
    const { status, ok, data } = await raw('/api/platform/password', 'POST', { old_password, new_password });
    if (status === 401) { setView({ name: 'login' }); return {}; }
    if (!ok) return { error: data.error || 'Không đổi được mật khẩu', field: data.field || 'old_password' };
    toast('Đã đổi mật khẩu');
    boot();
    return {};
  }, [boot]);

  let screen;
  if (view.name === 'main' && me) {
    screen = <Layout me={me} reload={boot} onLogout={logout} onPassword={changePassword} />;
  } else {
    let inner;
    if (view.name === 'boot') inner = <Loading />;
    else if (view.name === 'otp') inner = <OtpForm onSubmit={otp} onBack={() => setView({ name: 'login' })} />;
    else if (view.name === 'password') inner = <PasswordForm forced username={loginName.current} onSubmit={changePassword} onCancel={logout} />;
    else if (view.name === 'setup2fa') inner = <ForcedTwoFactor onLogout={logout} onDone={boot} />;
    else {
      inner = <LoginForm title="Đăng nhập quản trị hệ thống" icon="lock" onSubmit={login}
        footer={<p className="muted gap-top">Phòng khám đăng nhập tại <a href="/quan-ly">trang phòng khám</a></p>} />;
    }
    screen = <div id="shell"><main id="main"><AuthCard brand={BRAND}>{view.error && <div className="card warn">{view.error}</div>}{inner}</AuthCard></main></div>;
  }
  return <>{screen}<Toaster /><AskHost /></>;
}

// Bật 2FA bắt buộc (cổng quản trị luôn yêu cầu) trước khi làm việc.
function ForcedTwoFactor({ onLogout, onDone }) {
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    raw('/api/platform/2fa/setup', 'POST').then(({ ok, data }) => (ok ? setSetup(data) : setErr(data.error || 'Không tạo được mã 2FA')), () => setErr('Không kết nối được máy chủ'));
  }, []);
  if (codes) return <BackupCodes codes={codes} onDone={() => { toast('Đã bật xác thực 2 lớp'); onDone(); }} />;
  if (err) return <div className="card warn">{err}</div>;
  if (!setup) return <Loading />;
  return <TotpSetup forced setup={setup} onBack={onLogout} forcedNote="Cổng quản trị bắt buộc dùng xác thực 2 lớp."
    onEnable={async (code) => { const { ok, data } = await raw('/api/platform/2fa/enable', 'POST', { code }); if (!ok) return { error: data.error || 'Mã không đúng' }; setCodes(data.backup_codes); return {}; }} />;
}
