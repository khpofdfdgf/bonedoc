// Khung sau đăng nhập của cổng nền tảng. Giữ id/lớp: #side #nav #top #who #pagehead #main, nút menu #nav button[data-k].
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import pages from 'virtual:platform-pages';
import { ErrorBoundary, Icon, Loading, Logo } from '../ui/index.js';
import { go, GUIDE_HOME, navFor, PlatformContext, useRoute } from './ctx.js';

const cache = new Map();
const lazyOf = (key) => {
  if (!cache.has(key)) cache.set(key, lazy(pages[key]));
  return cache.get(key);
};
const hasPage = (key) => Object.prototype.hasOwnProperty.call(pages, key);

function useMedia(q) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setM(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [q]);
  return m;
}

export default function Layout({ me, reload, onLogout }) {
  const route = useRoute();
  const narrow = useMedia('(max-width: 899px)');
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const navKey = route.key === 'tenant' ? 'tenants' : route.key;
  const nav = useMemo(() => navFor(me.admin), [me.admin]);
  const item = nav.find((n) => n[0] === navKey) || null;
  const ctx = useMemo(() => ({ admin: me.admin, meta: { features: me.features || {}, statuses: me.statuses || {}, adminRoles: me.admin_roles || {} }, reload }), [me, reload]);

  useEffect(() => { document.body.classList.remove('bare'); return () => { document.body.classList.add('bare'); document.body.classList.remove('collapsed', 'drawer-open'); }; }, []);
  useEffect(() => { document.body.classList.toggle('collapsed', !narrow && collapsed); }, [narrow, collapsed]);
  useEffect(() => { document.body.classList.toggle('drawer-open', narrow && drawer); }, [narrow, drawer]);
  useEffect(() => { if (!narrow) setDrawer(false); }, [narrow]);
  useEffect(() => { setDrawer(false); }, [route.key, route.arg]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') setDrawer(false); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  useEffect(() => { document.title = (item ? item[1] : 'Quản trị') + ' - Nền tảng'; }, [item]);

  const menuTitle = narrow ? 'Mở menu' : collapsed ? 'Mở rộng menu' : 'Thu gọn menu';
  let content;
  if (item && hasPage(navKey)) {
    const Page = lazyOf(navKey);
    content = (
      <ErrorBoundary key={route.key + ':' + route.arg + ':' + route.nonce}>
        <Suspense fallback={<Loading />}>
          <div data-page={navKey}><Page params={{ code: route.key === 'tenant' ? route.arg : null }} item={item} /></div>
        </Suspense>
      </ErrorBoundary>
    );
  } else content = <div className="card">Chưa có giao diện cho mục này ({route.key}).</div>;

  return (
    <PlatformContext.Provider value={ctx}>
      <aside id="side">
        <div className="brand"><span id="brand-logo"><Logo size={30} /></span><span className="brand-name">Quản trị nền tảng</span></div>
        <nav id="nav" aria-label="Menu quản trị nền tảng">
          <div className="nav-group"><div className="nav-title">Quản trị hệ thống</div>
            {nav.map(([k, label, ic]) => {
              const on = navKey === k;
              return (
                <button key={k} type="button" data-k={k} data-label={label} className={on ? 'on' : undefined} aria-current={on ? 'page' : undefined}
                  title={collapsed && !narrow ? label : undefined} onClick={() => { setDrawer(false); go(k); }}>
                  <Icon name={ic} size={18} /><span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </aside>
      <div id="scrim" onClick={() => setDrawer(false)} />
      <div id="shell">
        <header id="top">
          <button id="menu-btn" className="ghost btn-icon" type="button" aria-controls="side" aria-expanded={narrow ? drawer : undefined} aria-label={menuTitle} title={menuTitle}
            onClick={() => (narrow ? setDrawer((d) => !d) : setCollapsed((c) => !c))}>
            <Icon name="menu" size={20} />
          </button>
          <span id="who">
            <span className="who-name"><Icon name="user" size={16} /> {me.admin.full_name || me.admin.username}</span>
            <span className="roles"><span className="role clinic"><Icon name="shield" size={14} /> {me.admin.role === 'super' ? 'Admin hệ thống' : (me.admin_roles?.[me.admin.role] || 'Quản lý')}</span></span>
            <button id="hd" type="button" className="ghost btn-icon" data-href="/api/platform/public/guide/go?screen=platform" onClick={() => go('guide', GUIDE_HOME)} title="Hướng dẫn" aria-label="Hướng dẫn"><b aria-hidden="true">?</b></button>
            <button id="lo" type="button" className="ghost" onClick={onLogout}><Icon name="logout" size={16} /> Thoát</button>
          </span>
        </header>
        <div id="pagehead">{item && <>
          <span className="ph-icon"><Icon name={item[2]} size={22} /></span>
          <div><h2>{item[1]}</h2><div className="ph-group">Quản trị hệ thống</div></div>
        </>}</div>
        <main id="main">
          {me.login_alerts > 0 && navKey !== 'account' && (
            <div className="card warn" id="login-alert-banner" role="alert">
              Có đăng nhập vào tài khoản của bạn từ thiết bị mới. Nếu không phải bạn, hãy đổi mật khẩu ngay.{' '}
              <button type="button" className="link" onClick={() => go('account')}>Xem phiên đăng nhập</button>
            </div>
          )}
          {content}
        </main>
      </div>
    </PlatformContext.Provider>
  );
}
