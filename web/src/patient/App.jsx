// Khung app bệnh nhân (/app): đăng nhập OTP -> hoàn tất đăng ký -> các màn hình + thanh tab dưới.
//
// MÀN HÌNH: web/src/patient/screens/<khóa>.jsx, mở bằng #<khóa>?thamso (tự đăng ký, xem vite.config.js).
//   export default function X({ params, me, profile, reloadMe }) { ... }   // params: tham số trên địa chỉ
//   export const tab = 'records';   // (tùy chọn) tab dưới được tô sáng khi mở màn hình này; mặc định theo khóa
// Hồ sơ đang chọn (bản thân/người nhà): useProfile() hoặc props.profile. Đổi ở thanh hồ sơ phía trên.
// Thẻ trang chủ: web/src/patient/cards/<khóa>.jsx (xem screens/home.jsx).
import { useCallback, useEffect, useMemo, useState } from 'react';
import screens from 'virtual:patient-screens';
import { onAuthEvent } from '../lib/api.js';
import { pauseBeforeLogout } from '../lib/push.js';
import { ErrorBoundary } from '../ui/Async.jsx';
import { Toaster } from '../ui/Toaster.jsx';
import { Icon } from '../ui/Icon.jsx';
import { PatientCtx, papi, useRoute, useStored, setParams, cx } from './lib.js';
import { AskHost, Empty, Sheet, Spinner, Item } from './ui.jsx';
import Login from './Login.jsx';
import Onboard from './Onboard.jsx';
import ElevateHost from './Elevate.jsx';
import { AiPopup } from '../ai/AiPopup.jsx';

export const TABS = [
  { key: 'home', label: 'Trang chủ', icon: 'home' },
  { key: 'book', label: 'Đặt khám', icon: 'calendar-plus' },
  { key: 'records', label: 'Hồ sơ', icon: 'file-medical' },
  { key: 'meds', label: 'Thuốc', icon: 'pill' },
  { key: 'account', label: 'Tài khoản', icon: 'user' },
];

const mods = new Map();   // khóa -> module đã nạp
function useScreen(key) {
  const [m, setM] = useState(() => mods.get(key) || null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    setErr(null);
    if (mods.has(key)) { setM(mods.get(key)); return undefined; }
    setM(null);
    const load = screens[key];
    if (!load) return undefined;
    let live = true;
    load().then((x) => { mods.set(key, x); if (live) setM(x); }, (e) => { if (live) setErr(e); });
    return () => { live = false; };
  }, [key]);
  return { mod: m, missing: !screens[key], err };
}

function Main({ me, reloadMe }) {
  const route = useRoute();
  const key = route.key || 'home';
  const { mod, missing, err } = useScreen(key);
  const [pid, setPid] = useStored('pa_profile', null);
  const [pick, setPick] = useState(false);
  const profiles = me.profiles || [];
  // Địa chỉ có profile_id (vd. bấm thông báo của người nhà): mở đúng hồ sơ đó và nhớ lựa chọn.
  const routePid = Number(route.params.profile_id) || null;
  const fromRoute = routePid ? profiles.find((p) => p.id === routePid) : null;
  useEffect(() => { if (fromRoute && fromRoute.id !== pid) setPid(fromRoute.id); }, [fromRoute, pid, setPid]);
  const profile = fromRoute || profiles.find((p) => p.id === pid) || profiles.find((p) => p.is_self) || profiles[0] || null;
  const ctx = useMemo(() => ({ me, reloadMe, profile, profiles, setProfileId: setPid }), [me, reloadMe, profile, profiles, setPid]);
  const tab = mod?.tab || (TABS.some((t) => t.key === key) ? key : null);
  const Screen = mod?.default;

  return (
    <PatientCtx.Provider value={ctx}>
      <div className="pa-app">
        {profiles.length > 1 && (
          <button type="button" className="pa-profilebar" onClick={() => setPick(true)} aria-label="Đổi hồ sơ đang xem">
            <Icon name="users" size={16} />
            <span>Hồ sơ: <b>{profile?.full_name}</b>{profile && !profile.is_self ? ` (${profile.relation_label})` : ''}</span>
            <Icon name="chevron-down" size={16} />
          </button>
        )}
        <main className="pa-main" data-screen={key}>
          {missing ? <Empty icon="info" title="Chưa có màn hình này" text={`Màn hình "${key}" đang được xây dựng.`} />
            : err ? <Empty icon="alert-triangle" title="Không tải được màn hình" text="Kiểm tra mạng rồi tải lại trang." />
              : !Screen ? <Spinner />
                : (
                  <ErrorBoundary key={key + ':' + route.nonce}>
                    <Screen params={route.params} me={me} profile={profile} reloadMe={reloadMe} />
                  </ErrorBoundary>
                )}
        </main>
        <nav className="pa-tabs" aria-label="Điều hướng chính">
          <span className="pa-brand" aria-hidden="true">Bonedoc</span>
          {TABS.map((t) => (
            <a key={t.key} href={'#' + t.key} className={cx('pa-tab', tab === t.key && 'on')} aria-current={tab === t.key ? 'page' : undefined}>
              <Icon name={t.icon} size={22} />
              <span>{t.label}</span>
              {t.key === 'account' && me.unread_notifications > 0 ? <i className="pa-dot" aria-label={`${me.unread_notifications} thông báo chưa đọc`} /> : null}
            </a>
          ))}
        </nav>
        <AiPopup patient profileId={profile?.id} request={papi} onAction={(a) => { if (a?.type === 'navigate' && a.page) location.hash = '#' + a.page; }} hidden={key === 'ai'} />
        <Sheet open={pick} title="Xem hồ sơ của" onClose={() => setPick(false)}>
          {profiles.map((p) => (
            <Item key={p.id} icon={p.is_self ? 'user' : 'users'} title={p.full_name} sub={p.relation_label + (p.dob ? ' · ' + String(p.dob).slice(0, 4) : '')}
              right={p.id === profile?.id ? <Icon name="check" size={18} /> : null}
              onClick={() => { setPid(p.id); setPick(false); if (route.params.profile_id) setParams({ ...route.params, profile_id: undefined }); }} />
          ))}
          <Item icon="user-plus" title="Thêm hồ sơ người nhà" href="#profiles" />
        </Sheet>
      </div>
    </PatientCtx.Provider>
  );
}

export default function App() {
  const [me, setMe] = useState(undefined);   // undefined: đang tải; false: chưa đăng nhập
  const reloadMe = useCallback(async () => {
    try { setMe(await papi('/me', 'GET', undefined, { quiet: true })); }
    catch (e) { setMe(e.status === 401 ? false : (m) => (m === undefined ? false : m)); }
  }, []);
  useEffect(() => { reloadMe(); }, [reloadMe]);
  useEffect(() => onAuthEvent((ev) => { if (ev.type === 'login') setMe(false); else if (ev.type === 'onboard') reloadMe(); }), [reloadMe]);
  const logout = async () => {
    await pauseBeforeLogout('patient');   // máy dùng chung: tài khoản đã đăng xuất không còn nhận tin đẩy trên máy này
    try { await papi('/auth/logout', 'POST', {}, { quiet: true }); } catch { /* đã hết phiên */ }
    setMe(false);
  };

  let body;
  if (me === undefined) body = <Spinner label="Đang mở app..." />;
  else if (me === false) body = <Login onDone={reloadMe} />;
  else if (me.need_onboarding) body = <Onboard me={me} onDone={reloadMe} onLogout={logout} />;
  else body = <Main me={me} reloadMe={reloadMe} />;
  return (
    <>
      {body}
      <ElevateHost />
      <AskHost />
      <Toaster />
    </>
  );
}
