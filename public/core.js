// Khung giao diện. Mỗi tab là tệp public/modules/<key>.js gọi:
//   App.view('<key>', async (el, App) => { el.innerHTML = ...; })
// Tiện ích: App.api(url, method, body), App.esc(s), App.form(formEl), App.toast(msg, isErr),
//   App.money(n), App.date(s), App.user, App.hasRole('doctor'), App.go(key), App.lookupUsers(role),
//   App.icon(name, size), App.empty(text, icon)
// Không dùng onclick="..." trong HTML (CSP chặn script nội tuyến): gắn sự kiện bằng addEventListener / el.onclick.
// Bảng icon và nhóm menu: public/icons.js (nạp trước tệp này).
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const views = {};
  const I = window.AppIcons || { paths: {}, map: {}, groups: [], DEFAULT: 'info' };
  const NAV_KEY = 'clinic.nav.collapsed';
  const narrow = () => window.matchMedia('(max-width: 899px)').matches;
  const store = {
    get() { try { return localStorage.getItem(NAV_KEY) === '1'; } catch { return false; } },
    set(v) { try { localStorage.setItem(NAV_KEY, v ? '1' : '0'); } catch { /* chế độ riêng tư */ } },
  };
  const App = {
    user: null, menu: [], roles: {}, current: null,
    view(key, fn) { views[key] = fn; if (App.current === key) App.go(key); },
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    money: (n) => (Number(n) || 0).toLocaleString('vi-VN') + ' ₫',
    date: (s) => s ? String(s).replace('T', ' ').slice(0, 16) : '',
    today: () => new Date().toLocaleDateString('sv-SE'),
    hasRole: (r) => !!App.user && App.user.roles.includes(r),   // admin không tự có quyền chuyên môn
    form(f) {
      const o = {};
      for (const el of f.elements) {
        if (!el.name || el.disabled) continue;
        if (el.type === 'checkbox') o[el.name] = el.checked;
        else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value);
        else if (el.multiple) o[el.name] = [...el.selectedOptions].map(x => x.value);
        else o[el.name] = el.value;
      }
      return o;
    },
    toast(msg, err) {
      let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.append(t); }
      t.innerHTML = App.icon(err ? 'alert-triangle' : 'circle-check', 18) + '<span></span>';
      t.lastChild.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'flex';
      clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', err ? 6000 : 2500);
    },
    // Mã phòng khám đang dùng (nhiều phòng khám): gửi kèm mọi yêu cầu qua header X-Clinic.
    clinic: () => localStorage.getItem('clinic') || '',
    async raw(url, method = 'GET', body) {   // gọi API, không tự xử lý lỗi: trả { status, data }
      const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' };
      if (App.clinic()) h['X-Clinic'] = App.clinic();
      const r = await fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const type = r.headers.get('content-type') || '';
      return { status: r.status, ok: r.ok, data: type.includes('json') ? await r.json() : await r.text() };
    },
    async api(url, method = 'GET', body) {
      const { status, ok, data } = await App.raw(url, method, body);
      if (status === 401) { showLogin(); throw new Error('Chưa đăng nhập'); }
      if (status === 403 && data.must_change_password) { showChangePassword(true); throw new Error(data.error); }
      if (status === 403 && data.must_setup_2fa) { show2fa(true); throw new Error(data.error); }
      if (status === 403 && data.need_dpa) App.toast(data.error, true);
      if (!ok) { if (!data.need_dpa) App.toast(data.error || 'Lỗi', true); const e = new Error(data.error); e.status = status; e.data = data; throw e; }
      return data;
    },
    async lookupUsers(role) { return App.api('/api/users/lookup' + (role ? '?role=' + role : '')); },
    // Hợp đồng giao diện (docs/PHASE4_BRIEF.md mục 4). Tên lạ -> icon mặc định.
    icon(name, size = 18) {
      const d = Object.prototype.hasOwnProperty.call(I.paths, name) ? I.paths[name] : I.paths[I.DEFAULT] || '';
      const s = Math.max(8, Math.min(96, Number(size) || 18));
      return `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
    },
    empty: (text, icon = 'inbox') => `<div class="empty">${App.icon(icon, 32)}<p>${App.esc(text)}</p></div>`,
    logo(size = 40) {
      return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><rect width="48" height="48" rx="12" fill="var(--brand)"/><path d="M20 10h8v10h10v8H28v10h-8V28H10v-8h10z" fill="#fff"/></svg>`;
    },
    // Sắp menu theo nhóm nghiệp vụ; mục lạ xếp theo trường module, icon mặc định.
    organize(menu) {
      const gids = I.groups.map(g => g.id), order = Object.keys(I.map);
      const info = (m) => {
        const k = I.map[m.key];
        if (k) return { gid: k[0], icon: k[1], pos: order.indexOf(m.key) };
        // Menu tự khai báo icon/nhóm ở module: { key, label, roles, icon: 'truck', group: 'delivery', order: 10 }
        const g = I.groups.find(x => x.id === m.group) || I.groups.find(x => x.modules.includes(m.module));
        return { gid: g ? g.id : 'other', icon: m.icon && I.paths[m.icon] ? m.icon : I.DEFAULT, pos: 1e5 + (Number(m.order) || 0) };
      };
      const groups = [];
      for (const g of [...I.groups, { id: 'other', label: 'Khác' }]) groups.push({ id: g.id, label: g.label, items: [] });
      menu.forEach((m, n) => { const x = info(m); groups.find(g => g.id === x.gid).items.push({ ...m, icon: x.icon, pos: x.pos, n }); });
      for (const g of groups) g.items.sort((a, b) => a.pos - b.pos || a.n - b.n);
      void gids;
      return groups.filter(g => g.items.length);
    },
    async go(key) {
      App.current = key;
      const it = App.items?.find(m => m.key === key);
      document.querySelectorAll('#nav button').forEach(b => {
        const on = b.dataset.k === key; b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
      closeDrawer();
      setTitle(it);
      const el = $('#main'); el.innerHTML = '<p class="muted">Đang tải…</p>';
      if (!views[key]) {
        await new Promise((ok, no) => { const s = document.createElement('script'); s.src = `/modules/${key}.js`; s.onload = ok; s.onerror = no; document.body.append(s); })
          .catch(() => { el.innerHTML = `<div class="card">Chưa có giao diện cho mục này (${App.esc(key)}).</div>`; });
        if (!views[key]) return;
      }
      if (location.hash.slice(1) !== key) location.hash = key;
      try { await views[key](el, App); } catch (e) { console.error(e); if (!el.innerHTML.trim() || el.textContent === 'Đang tải…') el.innerHTML = `<div class="card warn">${App.esc(e.message)}</div>`; }
    },
  };
  window.App = App;

  // ---- Khung: tiêu đề trang, thanh bên, ngăn kéo ----
  function setTitle(it) {
    const h = $('#pagehead'); if (!h) return;
    if (!it) { h.innerHTML = ''; document.title = 'Phòng khám'; return; }
    h.innerHTML = `<span class="ph-icon">${App.icon(it.icon, 22)}</span><div><h2>${App.esc(it.label)}</h2><div class="ph-group">${App.esc(it.groupLabel)}</div></div>`;
    document.title = it.label + ' - Phòng khám';
  }
  function closeDrawer() { document.body.classList.remove('drawer-open'); $('#menu-btn')?.setAttribute('aria-expanded', 'false'); }
  function applyCollapsed() {
    const c = !narrow() && store.get();
    document.body.classList.toggle('collapsed', c);
    document.querySelectorAll('#nav button').forEach(b => { if (c) b.title = b.dataset.label; else b.removeAttribute('title'); });
    const btn = $('#menu-btn'); if (btn) { btn.title = narrow() ? 'Mở menu' : (c ? 'Mở rộng menu' : 'Thu gọn menu'); btn.setAttribute('aria-label', btn.title); }
  }
  function chrome(on) { document.body.classList.toggle('bare', !on); }
  function showAuthCard(inner) {
    chrome(false); closeDrawer();
    $('#nav').innerHTML = ''; $('#who').innerHTML = ''; $('#pagehead').innerHTML = ''; App.items = []; App.current = null;
    document.title = 'Phòng khám';
    $('#main').innerHTML = `<div class="auth"><div class="auth-brand">${App.logo(48)}<div><div class="auth-name">Phòng khám</div></div></div>${inner}</div>`;
  }

  // Đăng nhập: mã phòng khám + tên + mật khẩu; tài khoản bật 2FA thì thêm bước nhập mã.
  const afterLogin = (d) => (d.must_change_password ? showChangePassword(true) : boot());
  function showLogin() {
    const clinic = App.clinic();
    showAuthCard(`<form class="card login" id="lf" novalidate><h3>Đăng nhập</h3>
      <label for="lf_c">Mã phòng khám</label>
      <input id="lf_c" name="clinic" value="${App.esc(clinic)}" placeholder="VD: PK001" autocomplete="organization" autocapitalize="characters" spellcheck="false">
      <label for="lf_u">Tên đăng nhập</label>
      <input id="lf_u" name="username" autocomplete="username" required>
      <label for="lf_p">Mật khẩu</label>
      <input id="lf_p" name="password" type="password" autocomplete="current-password" required>
      <div id="lf_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${App.icon('user', 16)} Đăng nhập</button>
      <p class="muted gap-top">Quản trị hệ thống: <a href="/platform">cổng quản trị nền tảng</a></p></form>`);
    const f = $('#lf'), err = $('#lf_err');
    f.onsubmit = async (e) => {
      e.preventDefault(); const o = App.form(f);
      const code = String(o.clinic || '').trim().toUpperCase();
      if (!o.username || !o.password) { err.textContent = 'Nhập tên đăng nhập và mật khẩu'; return; }
      if (code) localStorage.setItem('clinic', code); else localStorage.removeItem('clinic');
      App._loginName = o.username;
      const { ok, data } = await App.raw('/api/auth/login' + (code ? '?clinic=' + encodeURIComponent(code) : ''), 'POST', { username: o.username, password: o.password });
      if (!ok) { err.textContent = data.need_clinic && !code ? 'Nhập mã phòng khám' : (data.error || 'Không đăng nhập được'); (data.need_clinic && !code ? f.elements.clinic : f.elements.password).focus(); return; }
      if (data.need_otp) return showOtp(data.challenge, code);
      afterLogin(data);
    };
    (clinic ? $('#lf_u') : $('#lf_c')).focus();
  }
  function showOtp(challenge, code) {
    showAuthCard(`<form class="card login" id="of" novalidate><h3>${App.icon('shield', 18)} Xác thực 2 lớp</h3>
      <p class="muted">Mở ứng dụng xác thực (Google Authenticator, Microsoft Authenticator) và nhập mã 6 số. Mất điện thoại thì nhập một mã dự phòng.</p>
      <label for="of_c">Mã xác thực</label>
      <input id="of_c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="11">
      <div id="of_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${App.icon('check', 16)} Xác nhận</button>
      <button type="button" id="of_back" class="block gap-top">${App.icon('arrow-left', 16)} Đăng nhập lại</button></form>`);
    const f = $('#of'), err = $('#of_err');
    $('#of_back').onclick = showLogin;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const { ok, status, data } = await App.raw('/api/auth/login/otp' + (code ? '?clinic=' + encodeURIComponent(code) : ''), 'POST', { challenge, code: f.elements.code.value.trim() });
      if (!ok) { err.textContent = data.error || 'Mã không đúng'; if (status === 401 && !data.field) setTimeout(showLogin, 1500); f.elements.code.select(); return; }
      afterLogin(data);
    };
    $('#of_c').focus();
  }
  // Bật 2FA. forced = tài khoản bắt buộc 2FA (chủ, quản trị khu vực, đối tác mua thuốc khi chạy thật).
  async function show2fa(forced = false) {
    const st = forced ? { enabled: false, required: true } : await App.api('/api/auth/2fa');
    const wrap = (inner) => (forced ? showAuthCard(inner) : ($('#main').innerHTML = `<div class="auth auth-inline">${inner}</div>`));
    if (st.enabled) {
      wrap(`<form class="card login" id="tf" novalidate><h3>${App.icon('shield', 18)} Xác thực 2 lớp đang bật</h3>
        <p class="muted">Còn ${st.backup_left} mã dự phòng.${st.required ? ' Tài khoản này bắt buộc dùng 2FA.' : ''}</p>
        <label for="tf_c">Mã xác thực hiện tại</label><input id="tf_c" name="code" inputmode="numeric" maxlength="11">
        ${st.required ? '' : '<label for="tf_p">Mật khẩu (để tắt 2FA)</label><input id="tf_p" name="password" type="password" autocomplete="current-password">'}
        <div id="tf_err" class="warn pf-err" role="alert"></div>
        <button type="button" id="tf_new" class="block">${App.icon('refresh', 16)} Tạo lại mã dự phòng</button>
        ${st.required ? '' : `<button type="button" id="tf_off" class="danger block gap-top">${App.icon('x', 16)} Tắt 2FA</button>`}
        <button type="button" id="tf_back" class="ghost block gap-top">${App.icon('arrow-left', 16)} Quay lại</button></form>`);
      const f = $('#tf'), err = $('#tf_err');
      $('#tf_back').onclick = () => boot();
      $('#tf_new').onclick = async () => {
        const { ok, data } = await App.raw('/api/auth/2fa/backup-codes', 'POST', { code: f.elements.code.value.trim() });
        if (!ok) { err.textContent = data.error; return; }
        showBackupCodes(data.backup_codes, false);
      };
      const off = $('#tf_off');
      if (off) off.onclick = async () => {
        const { ok, data } = await App.raw('/api/auth/2fa/disable', 'POST', { code: f.elements.code.value.trim(), password: f.elements.password.value });
        if (!ok) { err.textContent = data.error; return; }
        App.toast('Đã tắt 2FA'); boot();
      };
      return;
    }
    const s = await App.api('/api/auth/2fa/setup', 'POST');
    wrap(`<form class="card login" id="tf" novalidate><h3>${App.icon('shield', 18)} Bật xác thực 2 lớp</h3>
      ${forced ? '<p class="muted">Tài khoản này bắt buộc dùng xác thực 2 lớp trước khi làm việc.</p>' : ''}
      <ol class="muted steps"><li>Cài ứng dụng Google Authenticator hoặc Microsoft Authenticator trên điện thoại.</li>
      <li>Quét mã QR dưới đây, hoặc nhập khóa bằng tay.</li><li>Nhập mã 6 số ứng dụng hiện ra.</li></ol>
      <div class="qr">${s.qr_svg}</div>
      <p class="muted">Khóa: <code class="secret">${App.esc(s.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
      <label for="tf_c">Mã 6 số</label><input id="tf_c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6">
      <div id="tf_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${App.icon('check', 16)} Bật 2FA</button>
      <button type="button" id="tf_back" class="block gap-top">${App.icon(forced ? 'logout' : 'arrow-left', 16)} ${forced ? 'Thoát' : 'Quay lại'}</button></form>`);
    const f = $('#tf'), err = $('#tf_err');
    $('#tf_back').onclick = async () => { if (!forced) return boot(); try { await App.raw('/api/auth/logout', 'POST'); } catch { /* hết phiên */ } showLogin(); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const { ok, data } = await App.raw('/api/auth/2fa/enable', 'POST', { code: f.elements.code.value.trim() });
      if (!ok) { err.textContent = data.error || 'Mã không đúng'; f.elements.code.select(); return; }
      showBackupCodes(data.backup_codes, forced);
    };
    $('#tf_c').focus();
  }
  function showBackupCodes(codes, forced) {
    const inner = `<div class="card login"><h3>${App.icon('key', 18)} Mã dự phòng</h3>
      <p>Mỗi mã dùng được một lần khi không có điện thoại. Lưu ở nơi an toàn. Mã chỉ hiện lần này.</p>
      <ul class="codes">${codes.map(c => `<li><code>${App.esc(c)}</code></li>`).join('')}</ul>
      <button type="button" id="bc_print" class="block">${App.icon('printer', 16)} In</button>
      <button type="button" id="bc_ok" class="pri block gap-top">${App.icon('check', 16)} Tôi đã lưu mã</button></div>`;
    if (forced) showAuthCard(inner); else $('#main').innerHTML = `<div class="auth auth-inline">${inner}</div>`;
    $('#bc_print').onclick = () => window.print();
    $('#bc_ok').onclick = () => { App.toast('Đã bật xác thực 2 lớp'); boot(); };
  }
  // Đổi mật khẩu. forced = lần đầu đăng nhập hoặc sau khi được đặt lại (không có menu, chỉ có nút Thoát).
  // Kiểm tra ngay trên trình duyệt (cùng luật với máy chủ) và báo lỗi tại đúng ô, không chỉ hiện toast.
  function showChangePassword(forced = true) {
    // Lần đầu đăng nhập: App.user có thể còn là người dùng trước, nên lấy tên vừa đăng nhập.
    const username = (forced ? App._loginName : App.user?.username) || '';
    const form = `<form class="card login" id="pf" novalidate><h3>Đổi mật khẩu</h3>
      ${forced ? '<p class="muted">Bạn cần đặt mật khẩu mới trước khi dùng phần mềm.</p>' : ''}
      <label for="pf_old">Mật khẩu hiện tại${forced ? ' (mật khẩu vừa dùng để đăng nhập)' : ''}</label>
      <input id="pf_old" name="old_password" type="password" autocomplete="current-password">
      <label for="pf_new">Mật khẩu mới</label>
      <input id="pf_new" name="new_password" type="password" autocomplete="new-password">
      <label for="pf_new2">Nhập lại mật khẩu mới</label>
      <input id="pf_new2" name="confirm" type="password" autocomplete="new-password">
      <label class="check"><input type="checkbox" id="pf_show"> Hiện mật khẩu</label>
      <ul class="rules" id="pf_rules"></ul>
      <div id="pf_err" class="warn pf-err" role="alert"></div>
      <button class="pri block">${App.icon('save', 16)} Lưu mật khẩu mới</button>
      <button type="button" id="pf_cancel" class="block gap-top">${App.icon(forced ? 'logout' : 'x', 16)} ${forced ? 'Thoát' : 'Hủy'}</button></form>`;
    if (forced) showAuthCard(form); else $('#main').innerHTML = `<div class="auth auth-inline">${form}</div>`;
    const f = $('#pf'), err = $('#pf_err'), rulesEl = $('#pf_rules');
    // [đạt?, dòng hiển thị, câu báo lỗi, ô cần sửa] — cùng luật với máy chủ (core/app.js /api/auth/password)
    const rules = (o) => [
      [o.new_password.length >= 10, 'Ít nhất 10 ký tự', 'Mật khẩu mới cần ít nhất 10 ký tự', 'new_password'],
      [/[a-z]/i.test(o.new_password) && /\d/.test(o.new_password), 'Có cả chữ và số', 'Mật khẩu mới cần có cả chữ và số', 'new_password'],
      [!!o.new_password && o.new_password !== o.old_password, 'Khác mật khẩu hiện tại', 'Mật khẩu mới phải khác mật khẩu hiện tại', 'new_password'],
      [!username || !o.new_password.toLowerCase().includes(username.toLowerCase()), 'Không chứa tên đăng nhập', 'Mật khẩu mới không được chứa tên đăng nhập', 'new_password'],
      [!!o.new_password && o.new_password === o.confirm, 'Hai lần nhập mật khẩu mới giống nhau', 'Hai lần nhập mật khẩu mới chưa giống nhau', 'confirm'],
    ];
    const drawRules = () => { rulesEl.innerHTML = rules(App.form(f)).map(([ok, t]) => `<li class="${ok ? 'ok' : ''}">${App.icon(ok ? 'check' : 'chevron-right', 14)} ${App.esc(t)}</li>`).join(''); };
    const mark = (field, msg) => {
      f.querySelectorAll('input').forEach(i => i.classList.remove('invalid'));
      err.textContent = msg || '';
      const el = field && f.elements[field]; if (el) { el.classList.add('invalid'); el.focus(); }
    };
    f.addEventListener('input', () => { drawRules(); mark(null, ''); });
    $('#pf_show').onchange = (e) => { for (const n of ['old_password', 'new_password', 'confirm']) f.elements[n].type = e.target.checked ? 'text' : 'password'; };
    $('#pf_cancel').onclick = async () => {
      if (!forced) return boot();
      try { await App.api('/api/auth/logout', 'POST'); } catch { /* đã hết phiên */ }
      showLogin();
    };
    drawRules(); f.elements.old_password.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const o = App.form(f);
      if (!o.old_password) return mark('old_password', 'Nhập mật khẩu hiện tại');
      const bad = rules(o).find(([ok]) => !ok);
      if (bad) return mark(bad[3], bad[2]);
      const { status, ok, data } = await App.raw('/api/auth/password', 'POST', { old_password: o.old_password, new_password: o.new_password });
      if (status === 401) return showLogin();
      if (!ok) return mark(data.field || 'old_password', data.error || 'Không đổi được mật khẩu');
      App.toast('Đã đổi mật khẩu'); boot();
    };
  }
  async function boot() {
    let me; try { me = await App.api('/api/me'); } catch { return; }
    if (me.user.must_change_password) { App._loginName = me.user.username; return showChangePassword(true); }
    if (me.must_setup_2fa) return show2fa(true);
    Object.assign(App, { user: me.user, menu: me.menu, roles: me.roles, tenant: me.tenant, scope: me.scope, partnerTypes: me.partner_types });
    chrome(true);
    const groups = App.organize(me.menu);
    App.items = groups.flatMap(g => g.items.map(m => ({ ...m, groupLabel: g.label })));
    $('#nav').innerHTML = groups.map(g => `<div class="nav-group" role="group" aria-label="${App.esc(g.label)}"><div class="nav-title">${App.esc(g.label)}</div>` +
      g.items.map(m => `<button data-k="${App.esc(m.key)}" data-label="${App.esc(m.label)}">${App.icon(m.icon, 20)}<span>${App.esc(m.label)}</span></button>`).join('') + '</div>').join('');
    $('#nav').onclick = (e) => { const b = e.target.closest('button[data-k]'); if (b) App.go(b.dataset.k); };
    // Vai trò hiển thị: chủ phòng khám đã bao gồm quản trị, không lặp nhãn.
    const shown = me.user.roles.filter(r => !(me.user.kind === 'owner' && r === 'admin'));
    const chips = shown.map(r => `<span class="role">${App.esc(me.roles[r] || r)}</span>`).join('');
    const t = me.tenant;
    const clinicChip = t ? `<span class="role clinic" title="${App.esc(t.name)} · gói ${App.esc(t.plan_name || t.plan_code)}">${App.icon('building', 14)} ${App.esc(t.code)}</span>` : '';
    const warn = t && ['grace', 'restricted', 'read_only'].includes(t.status)
      ? `<span class="role bad" title="Phòng khám quá hạn thanh toán">${App.icon('alert-triangle', 14)} ${t.status === 'grace' ? 'Ân hạn' : t.status === 'restricted' ? 'Hạn chế' : 'Chỉ đọc'}</span>` : '';
    $('#who').innerHTML = `${clinicChip}${warn}<span class="who-name">${App.icon('user', 16)}<span>${App.esc(me.user.full_name)}</span></span><span class="roles">${chips}</span>` +
      `<button id="sec" class="ghost btn-icon" title="Bảo mật (2FA)" aria-label="Bảo mật (2FA)">${App.icon('shield')}</button>` +
      `<button id="pw" class="ghost btn-icon" title="Đổi mật khẩu" aria-label="Đổi mật khẩu">${App.icon('key')}</button>` +
      `<button id="lo" class="ghost btn-icon" title="Thoát" aria-label="Thoát">${App.icon('logout')}</button>`;
    $('#sec').onclick = () => { setTitle(null); document.querySelectorAll('#nav button').forEach(b => { b.classList.remove('on'); b.removeAttribute('aria-current'); }); App.current = null; closeDrawer(); show2fa(false); };
    $('#lo').onclick = async () => { await App.api('/api/auth/logout', 'POST'); showLogin(); };
    $('#pw').onclick = () => { setTitle(null); document.querySelectorAll('#nav button').forEach(b => { b.classList.remove('on'); b.removeAttribute('aria-current'); }); App.current = null; closeDrawer(); showChangePassword(false); };
    applyCollapsed();
    const start = location.hash.slice(1);
    if (App.items.length) App.go(App.items.some(m => m.key === start) ? start : App.items[0].key);
    else $('#main').innerHTML = '<div class="card">Tài khoản chưa được phân quyền mục nào.</div>';
  }

  $('#menu-btn').onclick = () => {
    if (narrow()) { const o = document.body.classList.toggle('drawer-open'); $('#menu-btn').setAttribute('aria-expanded', String(o)); }
    else { store.set(!store.get()); applyCollapsed(); }
  };
  $('#scrim').onclick = closeDrawer;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
  window.addEventListener('resize', () => { if (!narrow()) closeDrawer(); applyCollapsed(); });
  window.addEventListener('hashchange', () => { const k = location.hash.slice(1); if (App.user && k !== App.current && App.items?.some(m => m.key === k)) App.go(k); });
  $('#menu-btn').innerHTML = App.icon('menu', 20);
  $('#brand-logo').innerHTML = App.logo(30);
  chrome(false);
  boot();
})();
