// Gốc giao diện phòng khám: máy trạng thái đăng nhập -> (OTP) -> (đổi mật khẩu bắt buộc) -> (bật 2FA bắt buộc) -> khung.
// Đăng nhập = mã phòng khám + tên + mật khẩu (+ mã 2FA).
import { useCallback, useEffect, useRef, useState } from 'react';
import { clinic, onAuthEvent, raw, setClinic } from '../lib/api.js';
import { AskHost, Loading, Toaster, toast } from '../ui/index.js';
import { AuthCard, BackupCodes, LoginForm, OtpForm, PasswordForm, TotpSetup } from './auth/index.jsx';
import { QrLogin } from './auth/QrLogin.jsx';
import Layout from './Layout.jsx';

const q = (code) => (code ? '?clinic=' + encodeURIComponent(code) : '');

// Main: khung sau đăng nhập (mặc định Layout của bản máy tính; app nhân viên trên điện thoại /m truyền khung riêng).
export default function App({ Main = Layout } = {}) {
  const [view, setView] = useState({ name: 'boot' });
  const [me, setMe] = useState(null);
  const loginName = useRef('');

  const boot = useCallback(async () => {
    let r;
    try { r = await raw('/api/me'); } catch { setView({ name: 'login', error: 'Không kết nối được máy chủ' }); return; }
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    if (r.status === 403 && d.must_change_password) { setView({ name: 'password' }); return; }
    if (r.status === 403 && d.must_setup_2fa) { setView({ name: 'setup2fa' }); return; }
    if (!r.ok) { setMe(null); setView({ name: 'login' }); return; }
    if (d.user.must_change_password) { loginName.current = d.user.username; setView({ name: 'password' }); return; }
    if (d.must_setup_2fa) { setView({ name: 'setup2fa' }); return; }
    setMe(d);
    setView({ name: 'main' });
  }, []);

  useEffect(() => { boot(); }, [boot]);
  // API trả 401 / 403 bắt buộc đổi mật khẩu / bắt buộc 2FA ở bất kỳ trang nào
  useEffect(() => onAuthEvent(({ type }) => {
    if (type === 'login') { setMe(null); setView({ name: 'login' }); }
    else if (type === 'password') setView({ name: 'password' });
    else if (type === '2fa') setView({ name: 'setup2fa' });
  }), []);
  useEffect(() => { if (view.name !== 'main') { document.body.classList.add('bare'); document.title = 'Phòng khám'; } }, [view.name]);

  const logout = useCallback(async () => {
    try { await raw('/api/auth/logout', 'POST'); } catch { /* đã hết phiên */ }
    setMe(null);
    setView({ name: 'login' });
  }, []);
  const afterLogin = (d) => (d.must_change_password ? setView({ name: 'password' }) : boot());

  const login = async ({ clinic: code, username, password }) => {
    setClinic(code);
    loginName.current = username;
    const { ok, data } = await raw('/api/auth/login' + q(code), 'POST', { username, password });
    if (!ok) return data.need_clinic && !code ? { error: 'Nhập mã phòng khám', field: 'clinic' } : { error: data.error || 'Không đăng nhập được' };
    if (data.need_otp) { setView({ name: 'otp', challenge: data.challenge, code }); return {}; }
    afterLogin(data);
    return {};
  };
  const otp = async (code) => {
    const { ok, status, data } = await raw('/api/auth/login/otp' + q(view.code), 'POST', { challenge: view.challenge, code });
    if (!ok) return { error: data.error || 'Mã không đúng', restart: status === 401 && !data.field };
    afterLogin(data);
    return {};
  };
  const changePassword = useCallback(async (old_password, new_password) => {
    const { status, ok, data } = await raw('/api/auth/password', 'POST', { old_password, new_password });
    if (status === 401) { setView({ name: 'login' }); return {}; }
    if (!ok) return { error: data.error || 'Không đổi được mật khẩu', field: data.field || 'old_password' };
    toast('Đã đổi mật khẩu');
    boot();
    return {};
  }, [boot]);

  let screen;
  if (view.name === 'main' && me) {
    screen = <Main me={me} reload={boot} onLogout={logout} onPassword={changePassword} />;
  } else {
    let inner;
    if (view.name === 'boot') inner = <Loading />;
    else if (view.name === 'otp') inner = <OtpForm onSubmit={otp} onBack={() => setView({ name: 'login' })} />;
    else if (view.name === 'password') inner = <PasswordForm forced username={loginName.current} onSubmit={changePassword} onCancel={logout} />;
    else if (view.name === 'setup2fa') inner = <ForcedTwoFactor onLogout={logout} onDone={boot} />;
    else {
      inner = <LoginForm withClinic defaultClinic={clinic()} onSubmit={login}
        footer={<>
          {/* Đăng nhập bằng mã QR: dùng app nhân viên trên điện thoại đã đăng nhập (chỉ có ở bản máy tính; /m chạy trên chính điện thoại) */}
          {Main === Layout && <div className="gap-top"><QrLogin getClinic={() => document.getElementById('lf_c')?.value} onApproved={afterLogin} /></div>}
          <p className="muted gap-top">Quản trị hệ thống: <a href="/platform">cổng quản trị nền tảng</a></p>
        </>} />;
    }
    screen = <div id="shell"><main id="main"><AuthCard>{view.error && <div className="card warn">{view.error}</div>}{inner}</AuthCard></main></div>;
  }
  return <>{screen}<Toaster /><AskHost /></>;
}

// Bắt buộc bật 2FA (chủ, quản trị khu vực, đối tác mua thuốc khi chạy thật) trước khi làm việc.
function ForcedTwoFactor({ onLogout, onDone }) {
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    raw('/api/auth/2fa/setup', 'POST').then(({ ok, data }) => (ok ? setSetup(data) : setErr(data.error || 'Không tạo được mã 2FA')), () => setErr('Không kết nối được máy chủ'));
  }, []);
  if (codes) return <BackupCodes codes={codes} onDone={() => { toast('Đã bật xác thực 2 lớp'); onDone(); }} />;
  if (err) return <div className="card warn">{err}</div>;
  if (!setup) return <Loading />;
  return <TotpSetup forced setup={setup} onBack={onLogout}
    onEnable={async (code) => { const { ok, data } = await raw('/api/auth/2fa/enable', 'POST', { code }); if (!ok) return { error: data.error || 'Mã không đúng' }; setCodes(data.backup_codes); return {}; }} />;
}
