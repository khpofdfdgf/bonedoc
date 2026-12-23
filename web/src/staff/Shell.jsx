// Khung app nhân viên trên điện thoại (/m), sau khi đăng nhập (đăng nhập, 2FA, đổi mật khẩu dùng chung với bản máy tính: shell/App.jsx).
//
// MÀN HÌNH: web/src/staff/screens/<khóa>.jsx (tự đăng ký), mở bằng #<khóa>?thamso.
//   export const roles = ['doctor'];     // (tùy chọn) vai trò được mở; thiếu = mọi nhân viên
//   export const tab = 'bs_queue';       // (tùy chọn) tab dưới được tô sáng; mặc định theo khóa
//   export default function X({ params, me, session, app }) { ... }   // params: tham số trên địa chỉ
// App theo vai trò và tab dưới: apps.js. Khóa màn hình bắt đầu bằng tiền tố app (tt_, bs_, dd_, ktv_, ds_, ql_).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import screens from 'virtual:staff-screens';
import { go, href } from '../lib/router.js';
import { makeSession, SessionContext } from '../lib/session.js';
import { ErrorBoundary } from '../ui/Async.jsx';
import { Icon } from '../ui/Icon.jsx';
import { StaffCtx, useRoute, useStored, cx } from './lib.js';
import { AskHost, Empty, Item, Sheet, Spinner, ask } from './ui.js';
import { appsFor, appOfScreen } from './apps.js';
import OutboxBanner from '../ui/OutboxBanner.jsx';
import { bind as bindOutbox, clearMine, useOutbox } from '../lib/outbox.js';
import { clearAll as clearImgQueue, countAll as countImgQueue } from './cd/upq.js';
import { syncPushOwner, pauseBeforeLogout } from './pushOwner.js';

const mods = new Map();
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

export default function Shell({ me, reload, onLogout }) {
  const route = useRoute();
  const apps = useMemo(() => appsFor(me.user), [me.user]);
  const [stored, setStored] = useStored('staff.app', null);
  const [pick, setPick] = useState(false);
  // Mở liên kết của app khác (vd. #ktv_order?id=5) thì tự chuyển sang app đó nếu được dùng.
  const linked = appOfScreen(route.key);
  const app = (linked && apps.find((a) => a.key === linked.key)) || apps.find((a) => a.key === stored) || apps[0] || null;
  useEffect(() => { if (app && app.key !== stored) setStored(app.key); }, [app, stored, setStored]);
  const key = route.key || (app ? app.tabs[0].key : 'me');
  useEffect(() => { if (!route.key) { history.replaceState(null, '', href(key)); window.dispatchEvent(new HashChangeEvent('hashchange')); } }, [route.key, key]);
  useEffect(() => {
    document.body.classList.remove('bare'); document.body.classList.add('pa', 'staff');
    return () => { document.body.classList.remove('pa', 'staff'); document.body.classList.add('bare'); };
  }, []);
  const { mod, missing, err } = useScreen(key);
  // Việc chờ gửi (mất mạng) gắn với đúng người + phòng khám đang đăng nhập. Gọi trong lúc render (useMemo) để có hiệu lực
  // TRƯỚC khi màn hình con chạy effect (effect của con chạy trước effect của cha); bind() chỉ ghi nhớ, gọi lại nhiều lần vô hại.
  const clinicCode = me.tenant?.code || '';
  useMemo(() => bindOutbox({ userId: me.user.id, clinic: clinicCode }), [me.user.id, clinicCode]);
  const box = useOutbox();
  const pendingRef = useRef(0);
  pendingRef.current = box.pending;
  const imgq = me.user.kind === 'partner' && me.user.partner_type === 'imaging';   // hàng chờ ảnh CĐHA (cd/upq.js) chỉ có ở đối tác CĐHA
  const logout = useCallback(async () => {
    const n = pendingRef.current;
    const files = imgq ? await countImgQueue().catch(() => 0) : 0;
    if (n || files) {
      const what = [n ? `${n} việc` : '', files ? `${files} tệp ảnh` : ''].filter(Boolean).join(' và ');
      if (!(await ask(`Còn ${what} chưa gửi. Đăng xuất sẽ xóa chúng.`, { title: 'Còn việc chưa gửi', ok: 'Đăng xuất', cancel: 'Ở lại' }))) return;
      if (n) await clearMine();   // nháp y khoa không nằm lại trên máy dùng chung
    }
    if (imgq) await clearImgQueue().catch(() => {});   // ảnh chờ gửi (đã mã hóa) cũng không nằm lại trên máy dùng chung
    await pauseBeforeLogout();   // máy dùng chung: người đã đăng xuất không còn nhận tin đẩy trên máy này
    onLogout();
  }, [onLogout, imgq]);
  // Thông báo đẩy theo đúng người đang đăng nhập (xem pushOwner.js).
  useEffect(() => { syncPushOwner(me).catch(() => {}); }, [me.user.id, clinicCode]);   // eslint-disable-line react-hooks/exhaustive-deps
  const setApp = useCallback((k) => { const a = apps.find((x) => x.key === k); if (!a) return; setStored(k); setPick(false); go(a.tabs[0].key); }, [apps, setStored]);
  const session = useMemo(() => makeSession(me, { items: me.menu || [], go, reload, logout }), [me, reload, logout]);
  const ctx = useMemo(() => ({ me, apps, app, setApp, reload, logout }), [me, apps, app, setApp, reload, logout]);
  const allowed = !mod?.roles || mod.roles.some((r) => (me.user.roles || []).includes(r));
  const tab = mod?.tab || key;
  const Screen = mod?.default;
  useEffect(() => { document.title = (app ? app.label + ' - ' : '') + 'App nhân viên'; }, [app]);

  return (
    <SessionContext.Provider value={session}>
      <StaffCtx.Provider value={ctx}>
        <div className="pa-app st-app">
          <button type="button" className="pa-profilebar st-appbar" onClick={() => setPick(true)} aria-label="Đổi app theo vai trò">
            <Icon name={app?.icon || 'user'} size={16} />
            <span><b>{app ? app.label : 'Nhân viên'}</b> · {me.tenant?.code || ''} · {me.user.full_name}</span>
            <Icon name="chevron-down" size={16} />
          </button>
          <a className="st-help" href={`/api/platform/public/guide/go${app ? '?app=' + encodeURIComponent('m:' + app.key) : ''}`} target="_blank" rel="noopener" aria-label="Hướng dẫn" title="Hướng dẫn"><b aria-hidden="true">?</b></a>
          <OutboxBanner />
          <main className="pa-main" data-screen={key}>
            {missing ? <Empty icon="info" title="Chưa có màn hình này" text={`Màn hình "${key}" đang được xây dựng.`} />
              : err ? <Empty icon="alert-triangle" title="Không tải được màn hình" text="Kiểm tra mạng rồi tải lại trang." />
                : !Screen ? <Spinner />
                  : !allowed ? <Empty icon="lock" title="Không có quyền" text="Tài khoản này không dùng được màn hình này." />
                    : (
                      <ErrorBoundary key={key + ':' + route.nonce}>
                        <Screen params={route.params} me={me} session={session} app={app} />
                      </ErrorBoundary>
                    )}
          </main>
          {app ? (
            <nav className="pa-tabs" aria-label="Điều hướng chính">
              {app.tabs.map((t) => (
                <a key={t.key} href={'#' + t.key} className={cx('pa-tab', tab === t.key && 'on')} aria-current={tab === t.key ? 'page' : undefined}>
                  <Icon name={t.icon} size={22} /><span>{t.label}</span>
                </a>
              ))}
            </nav>
          ) : null}
          <Sheet open={pick} title="Chọn app theo vai trò" onClose={() => setPick(false)}>
            {apps.length ? apps.map((a) => (
              <Item key={a.key} icon={a.icon} title={a.label} right={a.key === app?.key ? <Icon name="check" size={18} /> : null} onClick={() => setApp(a.key)} />
            )) : <p className="pa-muted">Tài khoản này chưa có app trên điện thoại. Dùng bản đầy đủ.</p>}
            <Item icon="panel-left" title="Mở bản đầy đủ (máy tính)" href="/quan-ly" />
            <Item icon="user" title="Tôi" href="#me" />
          </Sheet>
          <AskHost />
        </div>
      </StaffCtx.Provider>
    </SessionContext.Provider>
  );
}
