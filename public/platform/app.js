// Cổng quản trị nền tảng (/platform). Khung riêng, không dùng public/core.js (đó là khung của phòng khám).
// Mỗi trang: public/platform/<tệp>.js gọi P.view('<khóa>', async (el, P, arg) => {...}). Không dùng onclick nội tuyến (CSP).
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const I = window.AppIcons || { paths: {}, DEFAULT: 'info' };
  const views = {};
  const NAV = [
    ['tenants', 'Phòng khám', 'building'], ['billing', 'Thuê bao & hóa đơn', 'receipt'], ['plans', 'Gói cước', 'package'],
    ['report', 'Báo cáo doanh thu', 'chart'], ['audit', 'Nhật ký nền tảng', 'log'], ['account', 'Tài khoản & 2FA', 'key'],
  ];
  const FILES = { tenant: 'tenants' };   // trang chi tiết nằm chung tệp với danh sách
  const P = {
    admin: null, meta: { features: {}, statuses: {} }, current: null,
    view(key, fn) { views[key] = fn; },
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    money: (n) => (Number(n) || 0).toLocaleString('vi-VN') + ' ₫',
    date: (s) => (s ? String(s).replace('T', ' ').slice(0, 16) : ''),
    icon(name, size = 18) {
      const d = Object.prototype.hasOwnProperty.call(I.paths, name) ? I.paths[name] : I.paths[I.DEFAULT] || '';
      return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
    },
    empty: (text, icon = 'inbox') => `<div class="empty">${P.icon(icon, 32)}<p>${P.esc(text)}</p></div>`,
    form(f) {
      const o = {};
      for (const el of f.elements) {
        if (!el.name || el.disabled) continue;
        if (el.type === 'checkbox') o[el.name] = el.checked;
        else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value);
        else o[el.name] = el.value;
      }
      return o;
    },
    toast(msg, err) {
      let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.append(t); }
      t.innerHTML = P.icon(err ? 'alert-triangle' : 'circle-check', 18) + '<span></span>';
      t.lastChild.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'flex';
      clearTimeout(t._h); t._h = setTimeout(() => { t.style.display = 'none'; }, err ? 6000 : 2500);
    },
    statusTag(st) {
      const cls = { active: 'ok', trial: 'warn', grace: 'warn', restricted: 'bad', read_only: 'bad', suspended: 'bad', closed: '' }[st] ?? '';
      return `<span class="tag ${cls}">${P.esc(P.meta.statuses[st] || st)}</span>`;
    },
    async raw(url, method = 'GET', body) {
      const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const type = r.headers.get('content-type') || '';
      return { status: r.status, ok: r.ok, data: type.includes('json') ? await r.json() : await r.text() };
    },
    async api(url, method = 'GET', body) {
      const { status, ok, data } = await P.raw(url, method, body);
      if (status === 401) { showLogin(); throw new Error('Chưa đăng nhập'); }
      if (status === 403 && data.must_change_password) { showChangePassword(true); throw new Error(data.error); }
      if (status === 403 && data.must_setup_2fa) { show2fa(document.body, true); throw new Error(data.error); }
      if (!ok) { P.toast(data.error || 'Lỗi', true); throw new Error(data.error); }
      return data;
    },
    // Tải tệp văn bản (CSV) do API trả { filename, csv }.
    download(filename, text, type = 'text/csv;charset=utf-8') {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = filename;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
    go(key, arg) { const h = arg ? `${key}/${encodeURIComponent(arg)}` : key; if (location.hash.slice(1) === h) route(); else location.hash = h; },
    renderPassword: (target, forced) => renderPassword(target, forced),
    render2fa: (target, forced) => show2fa(target, forced),
  };
  window.P = P;

  function chrome(on) { document.body.classList.toggle('bare', !on); }
  function closeDrawer() { document.body.classList.remove('drawer-open'); $('#menu-btn')?.setAttribute('aria-expanded', 'false'); }
  function authCard(inner) {
    chrome(false); closeDrawer(); $('#nav').innerHTML = ''; $('#who').innerHTML = ''; $('#pagehead').innerHTML = ''; P.current = null;
    document.title = 'Quản trị nền tảng';
    $('#main').innerHTML = `<div class="auth"><div class="auth-brand">${logo(48)}<div><div class="auth-name">Quản trị nền tảng</div></div></div>${inner}</div>`;
  }
  const logo = (s) => `<svg class="logo" width="${s}" height="${s}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><rect width="48" height="48" rx="12" fill="var(--brand)"/><path d="M20 10h8v10h10v8H28v10h-8V28H10v-8h10z" fill="#fff"/></svg>`;

  // ---- Đăng nhập (2 bước khi bật 2FA)
  function showLogin() {
    authCard(`<form class="card login" id="lf" novalidate><h3>${P.icon('lock', 18)} Đăng nhập quản trị hệ thống</h3>
      <label for="lf_u">Tên đăng nhập</label><input id="lf_u" name="username" autocomplete="username" required>
      <label for="lf_p">Mật khẩu</label><input id="lf_p" name="password" type="password" autocomplete="current-password" required>
      <div id="lf_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${P.icon('user', 16)} Đăng nhập</button>
      <p class="muted gap-top">Phòng khám đăng nhập tại <a href="/">trang phòng khám</a></p></form>`);
    const f = $('#lf'), err = $('#lf_err');
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const o = P.form(f);
      if (!o.username || !o.password) { err.textContent = 'Nhập tên đăng nhập và mật khẩu'; return; }
      const { ok, data } = await P.raw('/api/platform/login', 'POST', o);
      if (!ok) { err.textContent = data.error || 'Không đăng nhập được'; return; }
      if (data.need_otp) return showOtp(data.challenge);
      boot();
    });
    $('#lf_u').focus();
  }
  function showOtp(challenge) {
    authCard(`<form class="card login" id="of" novalidate><h3>${P.icon('shield', 18)} Xác thực 2 lớp</h3>
      <p class="muted">Nhập mã 6 số trong ứng dụng xác thực. Mất điện thoại thì nhập một mã dự phòng.</p>
      <label for="of_c">Mã xác thực</label><input id="of_c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="11">
      <div id="of_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${P.icon('check', 16)} Xác nhận</button>
      <button type="button" id="of_back" class="block gap-top">${P.icon('arrow-left', 16)} Đăng nhập lại</button></form>`);
    const f = $('#of'), err = $('#of_err');
    $('#of_back').addEventListener('click', showLogin);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { ok, status, data } = await P.raw('/api/platform/login/otp', 'POST', { challenge, code: f.elements.code.value.trim() });
      if (!ok) { err.textContent = data.error || 'Mã không đúng'; if (status === 401 && !data.field) setTimeout(showLogin, 1500); return; }
      boot();
    });
    $('#of_c').focus();
  }

  // ---- Đổi mật khẩu (forced: bắt buộc lần đầu; không forced: trong trang Tài khoản)
  function renderPassword(target, forced) {
    const html = `<form class="card login" id="pf" novalidate><h3>${P.icon('key', 18)} Đổi mật khẩu</h3>
      ${forced ? '<p class="muted">Đặt mật khẩu mới trước khi dùng cổng quản trị.</p>' : ''}
      <label for="pf_old">Mật khẩu hiện tại</label><input id="pf_old" name="old_password" type="password" autocomplete="current-password">
      <label for="pf_new">Mật khẩu mới (từ 10 ký tự, có chữ và số)</label><input id="pf_new" name="new_password" type="password" autocomplete="new-password">
      <label for="pf_new2">Nhập lại mật khẩu mới</label><input id="pf_new2" name="confirm" type="password" autocomplete="new-password">
      <div id="pf_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${P.icon('save', 16)} Lưu mật khẩu mới</button></form>`;
    if (forced) authCard(html); else target.innerHTML = html;
    const f = $('#pf'), err = $('#pf_err');
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const o = P.form(f);
      if (o.new_password !== o.confirm) { err.textContent = 'Hai lần nhập mật khẩu mới chưa giống nhau'; return; }
      const { ok, data } = await P.raw('/api/platform/password', 'POST', { old_password: o.old_password, new_password: o.new_password });
      if (!ok) { err.textContent = data.error || 'Không đổi được'; return; }
      P.toast('Đã đổi mật khẩu'); boot();
    });
  }
  const showChangePassword = (forced) => renderPassword(null, forced);

  // ---- Bật 2FA bằng mã QR (TOTP) + mã dự phòng
  async function show2fa(target, forced) {
    const me = (await P.raw('/api/platform/me')).data;
    if (me.admin?.totp_enabled) { const h = `<div class="card login"><h3>${P.icon('shield', 18)} Xác thực 2 lớp đang bật</h3><p class="muted">Tài khoản này đã bật 2FA.</p></div>`; if (forced) authCard(h); else target.innerHTML = h; return; }
    const { ok, data: s } = await P.raw('/api/platform/2fa/setup', 'POST');
    if (!ok) { P.toast(s.error || 'Không tạo được mã 2FA', true); return; }
    const html = `<form class="card login" id="tf" novalidate><h3>${P.icon('shield', 18)} Bật xác thực 2 lớp</h3>
      ${forced ? '<p class="muted">Cổng quản trị bắt buộc dùng xác thực 2 lớp.</p>' : ''}
      <ol class="muted steps"><li>Cài Google Authenticator hoặc Microsoft Authenticator.</li><li>Quét mã QR, hoặc nhập khóa bằng tay.</li><li>Nhập mã 6 số hiện ra.</li></ol>
      <div class="qr" id="tf_qr"></div>
      <p class="muted">Khóa: <code class="secret">${P.esc(s.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
      <label for="tf_c">Mã 6 số</label><input id="tf_c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6">
      <div id="tf_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${P.icon('check', 16)} Bật 2FA</button></form>`;
    if (forced) authCard(html); else target.innerHTML = html;
    $('#tf_qr').innerHTML = s.qr_svg;   // SVG do máy chủ tạo từ core/qr.js
    const f = $('#tf'), err = $('#tf_err');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await P.raw('/api/platform/2fa/enable', 'POST', { code: f.elements.code.value.trim() });
      if (!r.ok) { err.textContent = r.data.error || 'Mã không đúng'; return; }
      const h = `<div class="card login"><h3>${P.icon('key', 18)} Mã dự phòng</h3><p>Mỗi mã dùng một lần khi không có điện thoại. Lưu ở nơi an toàn. Mã chỉ hiện lần này.</p>
        <ul class="codes">${r.data.backup_codes.map(c => `<li><code>${P.esc(c)}</code></li>`).join('')}</ul>
        <button type="button" id="bc_ok" class="pri block">${P.icon('check', 16)} Tôi đã lưu mã</button></div>`;
      if (forced) authCard(h); else target.innerHTML = h;
      $('#bc_ok').addEventListener('click', () => { P.toast('Đã bật xác thực 2 lớp'); boot(); });
    });
    $('#tf_c').focus();
  }

  // ---- Khung và điều hướng
  function shell() {
    chrome(true);
    $('#brand-logo').innerHTML = logo(30);
    $('#menu-btn').innerHTML = P.icon('menu', 20);
    $('#nav').innerHTML = `<div class="nav-group"><div class="nav-title">Quản trị hệ thống</div>${NAV.map(([k, label, ic]) => `<button type="button" data-k="${k}">${P.icon(ic, 18)}<span>${P.esc(label)}</span></button>`).join('')}</div>`;
    $('#who').innerHTML = `<span class="who-name">${P.icon('user', 16)} ${P.esc(P.admin.full_name || P.admin.username)}</span><span class="roles"><span class="role clinic">${P.icon('shield', 14)} Admin hệ thống</span></span>
      <button type="button" id="lo" class="ghost">${P.icon('logout', 16)} Thoát</button>`;
    $('#nav').onclick = (e) => { const b = e.target.closest('button[data-k]'); if (b) { P.go(b.dataset.k); closeDrawer(); } };
    $('#lo').onclick = async () => { try { await P.raw('/api/platform/logout', 'POST'); } catch { /* hết phiên */ } P.admin = null; location.hash = ''; showLogin(); };
    const mb = $('#menu-btn');
    mb.onclick = () => { const on = document.body.classList.toggle('drawer-open'); mb.setAttribute('aria-expanded', String(on)); };
    $('#scrim').onclick = closeDrawer;
  }
  async function route() {
    if (!P.admin) return;
    const [key0, ...rest] = (location.hash.slice(1) || 'tenants').split('/');
    const key = key0 || 'tenants', arg = rest.length ? decodeURIComponent(rest.join('/')) : null;
    const navKey = key === 'tenant' ? 'tenants' : key, it = NAV.find(n => n[0] === navKey);
    P.current = key;
    document.querySelectorAll('#nav button').forEach(b => { const on = b.dataset.k === navKey; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $('#pagehead').innerHTML = it ? `<span class="ph-icon">${P.icon(it[2], 22)}</span><div><h2>${P.esc(it[1])}</h2><div class="ph-group">Quản trị hệ thống</div></div>` : '';
    document.title = (it ? it[1] : 'Quản trị') + ' - Nền tảng';
    const el = $('#main'); el.innerHTML = '<p class="muted">Đang tải…</p>';
    if (!views[key]) {
      await new Promise((ok, no) => { const s = document.createElement('script'); s.src = `/platform/${FILES[key] || key}.js`; s.onload = ok; s.onerror = no; document.body.append(s); })
        .catch(() => { el.innerHTML = `<div class="card">Chưa có giao diện cho mục này (${P.esc(key)}).</div>`; });
      if (!views[key]) return;
    }
    try { await views[key](el, P, arg); } catch (e) { console.error(e); if (el.textContent === 'Đang tải…') el.innerHTML = `<div class="card warn">${P.esc(e.message)}</div>`; }
  }
  async function boot() {
    const r = await P.raw('/api/platform/me');
    if (r.status === 401) return showLogin();
    if (r.status === 403 && r.data.must_change_password) return showChangePassword(true);
    if (r.status === 403 && r.data.must_setup_2fa) return show2fa(document.body, true);
    if (!r.ok) return showLogin();
    P.admin = r.data.admin; P.meta = { features: r.data.features, statuses: r.data.statuses };
    if (r.data.admin.must_change_password) return showChangePassword(true);
    if (r.data.must_setup_2fa) return show2fa(document.body, true);
    shell(); route();
  }
  window.addEventListener('hashchange', route);
  boot();
})();
