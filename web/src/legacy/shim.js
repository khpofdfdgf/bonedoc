// TẠM THỜI: cho trang giao diện cũ (public/modules/<khóa>.js) chạy trong khung React khi trang đó chưa có
// bản React (web/src/pages/<khóa>.jsx). Cung cấp window.App giống public/core.js. Xóa khi mọi trang đã chuyển.
import { api, raw, clinic, lookupUsers } from '../lib/api.js';
import { esc, money, date, today } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { go } from '../lib/router.js';
import { toast } from '../ui/toast.js';
import { paths, DEFAULT } from '../ui/icons.js';
import { organize } from '../shell/organize.js';

const views = {};
const loading = {};

function icon(name, size = 18) {
  const d = Object.prototype.hasOwnProperty.call(paths, name) ? paths[name] : paths[DEFAULT] || '';
  const s = Math.max(8, Math.min(96, Number(size) || 18));
  return `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
}

export function installShim(session) {
  const App = window.App || (window.App = {});
  Object.assign(App, {
    user: session.user, menu: session.menu, roles: session.roles, tenant: session.tenant, scope: session.scope,
    partnerTypes: session.partnerTypes, items: session.items,
    view(key, fn) { views[key] = fn; },
    esc, money, date, today, form: formData, toast, clinic, raw, lookupUsers, icon, organize,
    api,
    hasRole: (r) => session.hasRole(r),
    go: (key) => go(key),
    empty: (text, ic = 'inbox') => `<div class="empty">${icon(ic, 32)}<p>${esc(text)}</p></div>`,
    logo: (size = 40) => `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><rect width="48" height="48" rx="12" fill="var(--brand)"/><path d="M20 10h8v10h10v8H28v10h-8V28H10v-8h10z" fill="#fff"/></svg>`,
  });
  window.AppIcons = window.AppIcons || { paths, DEFAULT };
  return App;
}

export function setCurrent(key) { if (window.App) window.App.current = key; }

// Nạp /modules/<khóa>.js một lần, trả hàm view(el, App) hoặc null.
export function loadLegacy(key) {
  if (views[key]) return Promise.resolve(views[key]);
  if (!loading[key]) {
    loading[key] = new Promise((ok) => {
      const s = document.createElement('script');
      s.src = `/modules/${key}.js`;
      s.onload = () => ok(views[key] || null);
      s.onerror = () => { delete loading[key]; s.remove(); ok(null); };
      document.body.append(s);
    });
  }
  return loading[key];
}
