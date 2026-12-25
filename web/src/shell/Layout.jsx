// Khung sau đăng nhập: thanh bên (menu theo nhóm), thanh trên (phòng khám, người dùng, 2FA, đổi mật khẩu, thoát),
// tiêu đề trang, vùng nội dung. Giữ đúng id/lớp của giao diện cũ (#side #nav #top #who #pagehead #main) để dùng lại CSS.
import { useEffect, useMemo, useState } from 'react';
import { api, raw } from '../lib/api.js';
import { go, href, useRoute } from '../lib/router.js';
import { useStored } from '../lib/hooks.js';
import { makeSession, SessionContext } from '../lib/session.js';
import { Icon, Logo, Loading, toast } from '../ui/index.js';
import { organize } from './organize.js';
import PageHost from './PageHost.jsx';
import { AuthCard, BackupCodes, ContactForm, PasswordForm, TotpManage, TotpSetup } from './auth/index.jsx';
import { SessionsPanel } from './auth/Sessions.jsx';
import { AiPopup } from '../ai/AiPopup.jsx';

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

const STATUS = { grace: 'Ân hạn', restricted: 'Hạn chế', read_only: 'Chỉ đọc' };

export default function Layout({ me, reload, onLogout, onPassword }) {
  const groups = useMemo(() => organize(me.menu || []), [me.menu]);
  const items = useMemo(() => groups.flatMap((g) => g.items.map((m) => ({ ...m, groupLabel: g.label }))), [groups]);
  const route = useRoute();
  const narrow = useMedia('(max-width: 899px)');
  const [stored, setStored] = useStored('clinic.nav.collapsed', 0);
  const collapsed = !narrow && !!stored;
  const [drawer, setDrawer] = useState(false);
  const [panel, setPanel] = useState(null);   // 'password' | '2fa' | 'contact' | 'sessions' | null
  const sessRoute = route.key === 'phien-dang-nhap';   // đường dẫn #phien-dang-nhap (trong thư báo thiết bị lạ) mở thẳng Phiên đăng nhập
  const item = items.find((m) => m.key === route.key) || null;

  // Địa chỉ trống/không hợp lệ -> mục đầu tiên (không thêm lịch sử)
  useEffect(() => {
    if (!item && items.length && !sessRoute) { history.replaceState(null, '', href(items[0].key)); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  }, [item, items, sessRoute]);
  useEffect(() => { setPanel(sessRoute ? 'sessions' : null); setDrawer(false); }, [route.key, route.nonce]);   // eslint-disable-line react-hooks/exhaustive-deps -- chỉ khi đổi trang
  useEffect(() => { document.body.classList.remove('bare'); return () => { document.body.classList.add('bare'); document.body.classList.remove('collapsed', 'drawer-open'); }; }, []);
  useEffect(() => { document.body.classList.toggle('collapsed', collapsed); }, [collapsed]);
  useEffect(() => { document.body.classList.toggle('drawer-open', narrow && drawer); }, [narrow, drawer]);
  useEffect(() => { if (!narrow) setDrawer(false); }, [narrow]);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') setDrawer(false); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  useEffect(() => {
    const t = panel === 'password' ? 'Đổi mật khẩu' : panel === '2fa' ? 'Bảo mật (2FA)' : panel === 'contact' ? 'Email, số điện thoại đăng nhập' : panel === 'sessions' ? 'Phiên đăng nhập' : item?.label;
    document.title = t ? t + ' - Phòng khám' : 'Phòng khám';
  }, [panel, item]);

  const session = useMemo(() => makeSession(me, { items, go, reload, logout: onLogout }), [me, items, reload, onLogout]);
  const menuTitle = narrow ? 'Mở menu' : collapsed ? 'Mở rộng menu' : 'Thu gọn menu';
  const shown = (me.user.roles || []).filter((r) => !(me.user.kind === 'owner' && r === 'admin'));
  const t = me.tenant;
  const open = (p) => { if (p === 'sessions') go('phien-dang-nhap'); else setPanel(p); setDrawer(false); };
  const closeSessions = () => { setPanel(null); if (sessRoute && items.length) go(items[0].key); };

  let content;
  if (panel === 'password') {
    content = <AuthCard inline><PasswordForm username={me.user.username} onSubmit={onPassword} onCancel={() => setPanel(null)} /></AuthCard>;
  } else if (panel === '2fa') {
    content = <TwoFactorPanel onBack={() => setPanel(null)} onDone={() => { setPanel(null); reload(); }} />;
  } else if (panel === 'contact') {
    content = <ContactPanel onBack={() => setPanel(null)} />;
  } else if (panel === 'sessions') {
    content = <SessionsPanel onBack={closeSessions} onSeen={reload} />;
  } else if (item) {
    content = <PageHost key={item.key + ':' + route.nonce} item={item} params={route.params} />;
  } else if (!items.length) {
    content = <div className="card">Tài khoản chưa được phân quyền mục nào.</div>;
  } else content = <Loading />;

  return (
    <SessionContext.Provider value={session}>
      <aside id="side">
        <div className="brand"><span id="brand-logo"><Logo size={30} /></span><span className="brand-name">Phòng khám</span></div>
        <nav id="nav" aria-label="Menu chính">
          {groups.map((g) => (
            <div className="nav-group" role="group" aria-label={g.label} key={g.id}>
              <div className="nav-title">{g.label}</div>
              {g.items.map((m) => {
                const on = !panel && item?.key === m.key;
                return (
                  <button key={m.key} type="button" data-k={m.key} data-label={m.label} className={on ? 'on' : undefined} aria-current={on ? 'page' : undefined}
                    title={collapsed ? m.label : undefined} onClick={() => { setPanel(null); setDrawer(false); go(m.key); }}>
                    <Icon name={m.icon} size={20} /><span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
      <div id="scrim" onClick={() => setDrawer(false)} />
      <div id="shell">
        <header id="top">
          <button id="menu-btn" className="ghost btn-icon" type="button" aria-controls="side" aria-expanded={narrow ? drawer : undefined} aria-label={menuTitle} title={menuTitle}
            onClick={() => (narrow ? setDrawer((d) => !d) : setStored(collapsed ? 0 : 1))}>
            <Icon name="menu" size={20} />
          </button>
          <span id="who">
            {t && <span className="role clinic" title={`${t.name} · gói ${t.plan_name || t.plan_code}`}><Icon name="building" size={14} /> {t.code}</span>}
            {t && STATUS[t.status] && <span className="role bad" title="Phòng khám quá hạn thanh toán"><Icon name="alert-triangle" size={14} /> {STATUS[t.status]}</span>}
            <span className="who-name"><Icon name="user" size={16} /><span>{me.user.full_name}</span></span>
            <span className="roles">{shown.map((r) => <span className="role" key={r}>{me.roles?.[r] || r}</span>)}</span>
            <button id="hd" type="button" className="ghost btn-icon" data-href={`/api/platform/public/guide/go${item ? '?menu=' + encodeURIComponent(item.key) : ''}`} onClick={(e) => window.open(e.currentTarget.dataset.href, '_blank', 'noopener')} title="Hướng dẫn" aria-label="Hướng dẫn"><b aria-hidden="true">?</b></button>
            <button id="sec" type="button" className="ghost btn-icon" title="Bảo mật (2FA)" aria-label="Bảo mật (2FA)" onClick={() => open('2fa')}><Icon name="shield" /></button>
            {me.user.kind !== 'partner' && <button id="ct" type="button" className="ghost btn-icon" title="Email, số điện thoại đăng nhập" aria-label="Email, số điện thoại đăng nhập" onClick={() => open('contact')}><Icon name="id-card" /></button>}
            <button id="ses" type="button" className="ghost btn-icon" title="Phiên đăng nhập" aria-label="Phiên đăng nhập" onClick={() => open('sessions')}><Icon name="globe" />{me.login_alerts > 0 && <span className="role bad" aria-label="Có cảnh báo">{me.login_alerts}</span>}</button>
            <button id="pw" type="button" className="ghost btn-icon" title="Đổi mật khẩu" aria-label="Đổi mật khẩu" onClick={() => open('password')}><Icon name="key" /></button>
            <button id="lo" type="button" className="ghost btn-icon" title="Thoát" aria-label="Thoát" onClick={onLogout}><Icon name="logout" /></button>
          </span>
        </header>
        <div id="pagehead">{!panel && item && <>
          <span className="ph-icon"><Icon name={item.icon} size={22} /></span>
          <div><h2>{item.label}</h2><div className="ph-group">{item.groupLabel}</div></div>
        </>}</div>
        <main id="main">
          {me.login_alerts > 0 && panel !== 'sessions' && (
            <div className="card warn" id="login-alert-banner" role="alert">
              Có đăng nhập vào tài khoản của bạn từ thiết bị mới. Nếu không phải bạn, hãy đổi mật khẩu ngay.{' '}
              <button type="button" className="link" onClick={() => open('sessions')}>Xem phiên đăng nhập</button>
            </div>
          )}
          {content}
        </main>
      </div>
      {item?.key !== 'ai' && <AiPopup request={api} userId={me.user.id} onAction={(a) => { if (a?.type === 'navigate' && a.page) go(a.page); }} />}
    </SessionContext.Provider>
  );
}

// Email / SĐT đăng nhập của chính mình (máy chủ: GET / POST /api/auth/contact, đổi cần mật khẩu hiện tại).
function ContactPanel({ onBack }) {
  const [cur, setCur] = useState(null);
  useEffect(() => {
    let live = true;
    api('/api/auth/contact').then((x) => { if (live) setCur(x); }).catch(() => { if (live) onBack(); });
    return () => { live = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- tải một lần khi mở
  return (
    <AuthCard inline>
      {!cur ? <Loading /> : <ContactForm initial={cur} onCancel={onBack} onSubmit={async (o) => {
        const { ok, data } = await raw('/api/auth/contact', 'POST', o);
        if (!ok) return { error: data.error || 'Không lưu được', field: data.field };
        toast('Đã lưu email, số điện thoại đăng nhập'); onBack(); return {};
      }} />}
    </AuthCard>
  );
}

// Bảo mật 2FA khi đã đăng nhập (không bắt buộc): bật, tạo lại mã dự phòng, tắt.
function TwoFactorPanel({ onBack, onDone }) {
  const [st, setSt] = useState(null);
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const s = await api('/api/auth/2fa');
      if (!live) return;
      setSt(s);
      if (!s.enabled) { const x = await api('/api/auth/2fa/setup', 'POST'); if (live) setSetup(x); }
    })().catch(() => {});
    return () => { live = false; };
  }, []);
  let inner;
  if (codes) inner = <BackupCodes codes={codes.list} onDone={() => { toast(codes.fresh ? 'Đã bật xác thực 2 lớp' : 'Đã tạo mã dự phòng mới'); onDone(); }} />;
  else if (!st) inner = <Loading />;
  else if (st.enabled) {
    inner = <TotpManage status={st} onBack={onBack}
      onRegenerate={async (code) => { const { ok, data } = await raw('/api/auth/2fa/backup-codes', 'POST', { code }); if (!ok) return { error: data.error }; setCodes({ list: data.backup_codes, fresh: false }); return {}; }}
      onDisable={async (code, password) => { const { ok, data } = await raw('/api/auth/2fa/disable', 'POST', { code, password }); if (!ok) return { error: data.error }; toast('Đã tắt 2FA'); onDone(); return {}; }} />;
  } else if (!setup) inner = <Loading />;
  else {
    inner = <TotpSetup setup={setup} onBack={onBack}
      onEnable={async (code) => { const { ok, data } = await raw('/api/auth/2fa/enable', 'POST', { code }); if (!ok) return { error: data.error || 'Mã không đúng' }; setCodes({ list: data.backup_codes, fresh: true }); return {}; }} />;
  }
  return <AuthCard inline>{inner}</AuthCard>;
}
