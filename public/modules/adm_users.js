App.view('adm_users', async (el, App) => {
  const e = App.esc, I = App.icon;
  const LICENSED = ['doctor', 'technician', 'pharmacist'];
  const SPECIALIST = ['doctor', 'nurse', 'technician', 'pharmacist', 'cashier', 'accountant'];
  // Cảnh báo (không chặn): thiếu số chứng chỉ hành nghề; admin kèm vai trò chuyên môn.
  const warn = (roles, license) => {
    const w = [], miss = LICENSED.filter(x => roles.includes(x));
    if (miss.length && !String(license || '').trim()) w.push(`Vai trò ${miss.map(x => App.roles[x]).join(', ')} cần số chứng chỉ hành nghề; chưa có.`);
    if (roles.includes('admin') && roles.some(x => SPECIALIST.includes(x))) w.push('Vừa là quản trị hệ thống vừa có vai trò chuyên môn: nên dùng tài khoản riêng để tách nhiệm vụ.');
    return w;
  };
  const checked = (box) => [...box.querySelectorAll('input[type=checkbox]:checked')].map(i => i.value);
  const warnHtml = (w) => w.map(x => `<div><span class="tag warn">Cảnh báo</span> ${e(x)}</div>`).join('');

  const owner = !!App.user.owner;
  const KIND = { owner: 'Chủ phòng khám', staff: 'Nhân viên', partner: 'Đối tác' };
  const fdate = (s) => (s ? String(s).slice(0, 10) : '');
  let regionFilter = '', kindFilter = '';
  const render = async () => {
    const qs = new URLSearchParams(Object.entries({ region_id: regionFilter, kind: kindFilter }).filter(([, v]) => v)).toString();
    const [users, perm, regions, branches, prof] = await Promise.all([App.api('/api/adm/users' + (qs ? '?' + qs : '')), App.api('/api/permissions'), App.api('/api/regions'),
      App.api('/api/adm/branches'), App.api('/api/adm/partner-profiles')]);
    const scope = Object.fromEntries(perm.roles.map(r => [r.key, r.scope]));
    // owner và partner không cấp qua danh sách vai trò; quản trị khu vực chỉ chủ mới cấp.
    const roleList = perm.roles.filter(r => r.key !== 'owner' && r.key !== 'partner' && (owner || r.key !== 'admin'));
    const boxes = (sel, dis, compact) => roleList.map(r => compact ? `<label title="${e(scope[r.key] || '')}" style="display:inline-flex;flex-direction:row;align-items:center;gap:4px;margin:0 10px 2px 0;color:inherit;font-size:inherit;white-space:nowrap"><input type="checkbox" style="width:auto" value="${e(r.key)}" ${sel.includes(r.key) ? 'checked' : ''} ${dis ? 'disabled' : ''}> ${e(r.label)}</label>` : `<label style="display:flex;flex-direction:row;align-items:center;gap:6px;color:inherit;font-size:inherit"><input type="checkbox" style="width:auto" value="${e(r.key)}" ${sel.includes(r.key) ? 'checked' : ''} ${dis ? 'disabled' : ''}>
      <b>${e(r.label)}</b> <span class="muted">${e(scope[r.key] || '')}</span></label>`).join('');
    const rname = Object.fromEntries(regions.map(r => [r.id, r.code]));
    const brOpts = branches.filter(b => b.can_edit && b.active).map(b => `<option value="${b.id}">${e(b.name)} (${e(rname[b.region_id] || '')})</option>`).join('');
    const ptypes = Object.entries(App.partnerTypes || {}).map(([k, v]) => `<option value="${k}">${e(v)}</option>`).join('');
    el.innerHTML = `<div class="card"><h3>Tạo tài khoản</h3><form id="nf" class="form-grid">
      <label>Loại tài khoản<select name="kind"><option value="staff">Nhân viên</option><option value="partner">Đối tác (chỉ admin tạo)</option></select></label>
      <label>Chi nhánh (quyết định khu vực chính)<select name="branch_id">${brOpts}</select></label>
      <label>Tên đăng nhập<input name="username" required></label><label>Họ tên / tên người đại diện<input name="full_name" required></label>
      <label>Mật khẩu tạm (≥10, chữ và số)<input name="password" type="password" required autocomplete="new-password"></label>
      <label>Hạn dùng tài khoản (để trống = không hạn)<input name="expires_at" type="date"></label>
      <label class="stf">Số chứng chỉ hành nghề<input name="practice_license_no"></label>
      <label class="ptr" hidden>Loại đối tác<select name="partner_type">${ptypes}</select></label>
      <label class="ptr" hidden>Hồ sơ đối tác ${prof.available ? '' : '(nhập mã hồ sơ)'}
        ${prof.available ? `<select name="partner_id"><option value="">- chưa gắn -</option>${prof.items.map(p => `<option value="${p.id}">${e(p.name)} (${e(p.types)})</option>`).join('')}</select>` : '<input name="partner_id" type="number" min="1">'}</label>
      <fieldset id="nroles" class="stf" style="grid-column:1/-1"><legend>Vai trò</legend>${boxes([])}</fieldset><div id="nwarn" style="grid-column:1/-1"></div>
      <div><button class="pri">${I('user-plus')} Tạo tài khoản</button></div></form>
      <p class="muted">Không gán được vai trò Chủ phòng khám hay Đối tác qua danh sách vai trò. ${owner ? '' : 'Quản trị khu vực không cấp được vai trò Quản trị khu vực.'}</p></div>
      <div class="card"><h3>Danh sách tài khoản</h3><div class="toolbar"><label>Khu vực<select id="rf"><option value="">Tất cả</option>${regions.map(r => `<option value="${r.id}" ${String(r.id) === String(regionFilter) ? 'selected' : ''}>${e(r.code)} - ${e(r.name)}</option>`).join('')}</select></label>
      <label>Loại<select id="kf"><option value="">Tất cả</option>${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === kindFilter ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      ${users.length ? `<table><tr><th>Tài khoản</th><th>Khu vực</th><th>Vai trò</th><th>Chứng chỉ / hạn dùng</th><th>Trạng thái</th><th></th></tr>
      ${users.map(u => { const rs = u.roles.split(',').filter(Boolean), m = u.can_manage; return `<tr data-id="${u.id}"><td><b>${e(u.username)}</b><br>${e(u.full_name)}<br><span class="tag">${KIND[u.kind] || u.kind}</span>${u.partner_type ? ` <span class="tag">${e(App.partnerTypes?.[u.partner_type] || u.partner_type)}</span>` : ''}</td>
        <td><span class="tag ok">${e(rname[u.region_id] || u.region_id)}</span> ${u.extra_regions.map(x => `<span class="tag">${e(rname[x.region_id] || x.region_id)}${x.is_admin ? ' (QT)' : ''}</span>`).join(' ')}</td>
        <td>${u.kind === 'partner' ? '<span class="muted">Chỉ cổng đối tác</span>' : `<div class="roles">${boxes(rs, !m, true)}</div><div class="rwarn">${warnHtml((u.warnings || []).map(x => x.message))}</div>`}</td>
        <td>${u.kind === 'partner' ? '' : `<input class="lic" value="${e(u.practice_license_no || '')}" ${m ? '' : 'disabled'}>`}<br><input class="exp" type="date" value="${fdate(u.expires_at)}" ${m ? '' : 'disabled'}> ${u.expired ? '<span class="tag bad">Hết hạn</span>' : ''}</td>
        <td>${u.active ? '<span class="tag ok">Hoạt động</span>' : '<span class="tag bad">Đã khóa</span>'} ${u.locked ? '<span class="tag warn">Khóa đăng nhập tạm</span>' : ''} ${u.totp_enabled ? '<span class="tag ok">2FA</span>' : '<span class="tag warn">Chưa bật 2FA</span>'}</td>
        <td>${m ? `<div class="toolbar"><button class="ghost" data-a="roles">${I('save')} Lưu vai trò / hạn</button> <button data-a="${u.active ? 'lock' : 'unlock'}" class="${u.active ? 'danger' : 'ghost'}">${I(u.active ? 'lock' : 'check')} ${u.active ? 'Khóa' : 'Mở khóa'}</button>
        <button class="ghost" data-a="clear">${I('key')} Gỡ khóa đăng nhập</button> <button class="ghost" data-a="pw">${I('key')} Đặt lại mật khẩu</button> <button class="ghost" data-a="r2fa">${I('shield')} Đặt lại 2FA</button>
        ${u.kind !== 'partner' ? `<button class="ghost" data-a="regions">${I('map-pin')} Khu vực thêm</button>` : ''} <button class="ghost" data-a="perms">${I('shield')} Quyền hạn riêng</button></div>` : '<span class="muted">Không thuộc quyền quản lý của bạn</span>'}</td></tr>
        <tr class="permrow" data-for="${u.id}" hidden><td colspan="6"><div class="perms"></div></td></tr>`; }).join('')}</table>` : App.empty('Không có tài khoản phù hợp', 'users')}
      <p class="muted">Tài khoản không bị xóa; chỉ vô hiệu hóa. Chủ phòng khám do quản trị nền tảng thay đổi. Mật khẩu đặt lại buộc người dùng đổi ở lần đăng nhập sau. Đặt lại 2FA đăng xuất mọi phiên của người đó.</p></div>`;
    el.querySelector('#rf').onchange = (ev) => { regionFilter = ev.target.value; render(); };
    el.querySelector('#kf').onchange = (ev) => { kindFilter = ev.target.value; render(); };
    const nf = el.querySelector('#nf'), nroles = el.querySelector('#nroles');
    const liveNew = () => { el.querySelector('#nwarn').innerHTML = warnHtml(warn(checked(nroles), nf.practice_license_no.value)); };
    nroles.addEventListener('change', liveNew); nf.practice_license_no.addEventListener('input', liveNew);
    const toggleKind = () => { const p = nf.kind.value === 'partner'; nf.querySelectorAll('.ptr').forEach(x => { x.style.display = p ? '' : 'none'; }); nf.querySelectorAll('.stf').forEach(x => { x.style.display = p ? 'none' : ''; }); };
    toggleKind();
    nf.kind.addEventListener('change', toggleKind);
    nf.onsubmit = async (ev) => {
      ev.preventDefault();
      const o = App.form(nf); o.roles = o.kind === 'partner' ? [] : checked(nroles); o.expires_at = o.expires_at ? o.expires_at + 'T23:59:59+07:00' : null;
      if (o.kind !== 'partner') { delete o.partner_type; delete o.partner_id; } else { o.partner_id = o.partner_id ? Number(o.partner_id) : null; }
      await App.api('/api/users', 'POST', o);
      const w = warn(o.roles, o.practice_license_no);
      App.toast(w.length ? 'Đã tạo. ' + w.join(' ') : 'Đã tạo', false); render();
    };
    el.querySelectorAll('tr[data-id]').forEach(tr => {
      const rbox = tr.querySelector('.roles'), lic = tr.querySelector('.lic'), exp = tr.querySelector('.exp');
      const live = () => { if (rbox && lic) tr.querySelector('.rwarn').innerHTML = warnHtml(warn(checked(rbox), lic.value)); };
      rbox?.addEventListener('change', live); lic?.addEventListener('input', live);
      tr.addEventListener('click', async (ev) => {
        const a = ev.target.closest('button[data-a]')?.dataset.a; if (!a) return; const id = tr.dataset.id;
        let msg = 'Đã cập nhật';
        if (a === 'roles') {
          if (rbox) {
            const r = await App.api(`/api/adm/users/${id}/roles`, 'PUT', { roles: checked(rbox) });
            if (r.warnings?.length) msg = 'Đã lưu vai trò. ' + r.warnings.map(x => x.message).join(' ');
          }
          const body = { expires_at: exp.value ? exp.value + 'T23:59:59+07:00' : null };
          if (lic) body.practice_license_no = lic.value.trim() || null;
          await App.api('/api/users/' + id, 'PUT', body);
        }
        else if (a === 'r2fa') {
          if (!confirm('Đặt lại 2FA cho tài khoản này? Họ bị đăng xuất và phải cài lại 2FA.')) return;
          await App.api('/api/users/' + id, 'PUT', { reset_2fa: true }); msg = 'Đã đặt lại 2FA; phiên đang mở của người này bị đăng xuất.';
        }
        else if (a === 'regions') return openRegions(id);
        else if (a === 'lock' || a === 'unlock') { const reason = a === 'lock' ? prompt('Lý do khóa tài khoản?') : ''; if (a === 'lock' && !reason) return; await App.api(`/api/adm/users/${id}/status`, 'POST', { active: a === 'unlock', reason }); }
        else if (a === 'clear') await App.api(`/api/adm/users/${id}/unlock`, 'POST');
        else if (a === 'pw') {
          if (Number(id) === App.user.id) return App.toast('Dùng nút "Đổi mật khẩu" ở góc trên để đổi mật khẩu của chính mình', true);
          const pw = prompt('Mật khẩu tạm cho người này (≥10 ký tự, có cả chữ và số). Họ phải đổi khi đăng nhập:'); if (!pw) return;
          await App.api('/api/users/' + id, 'PUT', { password: pw }); msg = 'Đã đặt mật khẩu tạm. Phiên đang mở của người này đã bị đăng xuất.';
        }
        else if (a === 'perms') return openPerms(id);
        App.toast(msg); render();
      });
    });
    // Khu vực thêm (ngoài khu vực chính theo chi nhánh). Chỉ chủ giao quyền quản trị khu vực.
    const openRegions = async (id) => {
      const row = el.querySelector(`tr.permrow[data-for="${id}"]`), box = row.querySelector('.perms'), u = users.find(x => String(x.id) === String(id));
      if (!row.hidden && box.dataset.kind === 'regions') { row.hidden = true; return; }
      const [d, regions] = await Promise.all([App.api(`/api/users/${id}/regions`), App.api('/api/regions')]);
      const has = Object.fromEntries(d.regions.map(x => [x.region_id, x])), canAdm = owner && u.roles.split(',').includes('admin');
      box.dataset.kind = 'regions';
      box.innerHTML = `<p>Khu vực chính: <b>${e(regions.find(r => r.id === d.home_region)?.code || d.home_region)}</b> (theo chi nhánh). Khu vực thêm cho phép làm việc ở khu vực khác.</p>
        <table><tr><th>Khu vực</th><th>Thêm</th>${canAdm ? '<th>Quản trị khu vực này</th>' : ''}</tr>
        ${regions.filter(r => r.active && r.id !== d.home_region && (owner || r.can_admin)).map(r => `<tr data-r="${r.id}"><td>${e(r.code)} - ${e(r.name)}</td><td><input type="checkbox" class="on" ${has[r.id] ? 'checked' : ''}></td>
          ${canAdm ? `<td><input type="checkbox" class="adm" ${has[r.id]?.is_admin ? 'checked' : ''}></td>` : ''}</tr>`).join('')}</table>
        <button class="pri" data-p="save">${I('save')} Lưu khu vực</button>`;
      row.hidden = false;
      box.querySelector('[data-p=save]').onclick = async () => {
        const regs = [...box.querySelectorAll('tr[data-r]')].filter(t => t.querySelector('.on').checked).map(t => ({ region_id: Number(t.dataset.r), is_admin: !!t.querySelector('.adm')?.checked }));
        await App.api(`/api/users/${id}/regions`, 'PUT', { regions: regs }); App.toast('Đã lưu khu vực'); render();
      };
    };
    // Quyền hạn riêng: mỗi quyền chọn Theo vai trò / Cấp thêm / Thu hồi, có thể đặt ngày hết hạn.
    const openPerms = async (id) => {
      const row = el.querySelector(`tr.permrow[data-for="${id}"]`), box = row.querySelector('.perms');
      if (!row.hidden && box.dataset.kind === 'perms') { row.hidden = true; return; }
      box.dataset.kind = 'perms';
      const d = await App.api(`/api/users/${id}/permissions`);
      const ov = Object.fromEntries(d.overrides.map(o => [o.perm, o]));
      box.innerHTML = `<table><tr><th>Quyền hạn</th><th>Theo vai trò</th><th>Thiết lập riêng</th><th>Hết hạn</th><th>Ghi chú</th></tr>
        ${d.available.map(p => { const o = ov[p.key] || {}; return `<tr data-perm="${e(p.key)}"><td><b>${e(p.label)}</b><br><span class="muted">${e(p.key)}</span></td>
          <td>${p.by_role ? '<span class="tag ok">Có</span>' : '<span class="muted">Không</span>'}</td>
          <td><select class="eff"><option value="">Theo vai trò</option><option value="grant" ${o.effect === 'grant' ? 'selected' : ''}>Cấp thêm</option><option value="deny" ${o.effect === 'deny' ? 'selected' : ''}>Thu hồi</option></select></td>
          <td><input class="exp" type="date" value="${e((o.expires_at || '').slice(0, 10))}"></td><td><input class="note" value="${e(o.note || '')}"></td></tr>`; }).join('')}</table>
        <p>Đang có: ${d.effective.map(x => `<span class="tag">${e(x)}</span>`).join(' ') || '<span class="muted">không có quyền hạn riêng nào</span>'}</p>
        <button class="pri" data-p="save">${I('save')} Lưu quyền hạn</button> <span class="muted">Admin không tự đổi quyền của chính mình. Mọi thay đổi được ghi nhật ký.</span>`;
      row.hidden = false;
      box.querySelector('[data-p=save]').onclick = async () => {
        const body = { grant: [], deny: [] };
        box.querySelectorAll('tr[data-perm]').forEach(r => {
          const eff = r.querySelector('.eff').value; if (!eff) return;
          const exp = r.querySelector('.exp').value, note = r.querySelector('.note').value.trim();
          body[eff].push({ perm: r.dataset.perm, expires_at: exp ? exp + 'T23:59:59+07:00' : null, note: note || null });
        });
        await App.api(`/api/users/${id}/permissions`, 'PUT', body);
        App.toast('Đã lưu quyền hạn'); row.hidden = true; openPerms(id);
      };
    };
  };
  await render();
});
