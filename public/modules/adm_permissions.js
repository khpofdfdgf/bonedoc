// Phân quyền: đọc GET /api/permissions (sinh từ khai báo route/menu trong code) và hiển thị theo vai trò.
App.view('adm_permissions', async (el, App) => {
  const e = App.esc, I = App.icon;
  const P = await App.api('/api/permissions');
  const roles = P.roles;
  // 'perm:<key>' = quyền hạn: mặc định theo vai trò của quyền đó, admin cấp thêm/thu hồi riêng từng người.
  const permRoles = Object.fromEntries((P.permissions || []).map(p => [p.key, p.roles]));
  const expand = (list) => list.flatMap(x => String(x).startsWith('perm:') ? (permRoles[x.slice(5)] || []) : [x]);
  const has = (list, key) => { const l = expand(list); return l.includes('*') || l.includes('public') || l.includes(key); };
  const mark = (list, key) => has(list, key) ? '[x]' : '';
  const groupOf = (path) => { const m = /^\/api\/([^/]+)/.exec(path); return m ? '/api/' + m[1] + '/' : path; };
  const routeRows = P.routes.map(r => ({ ...r, group: groupOf(r.path) }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  const roleHead = roles.map(r => `<th title="${e(r.key)}">${e(r.label)}</th>`).join('');

  el.innerHTML = `<div class="card"><h3>Vai trò và phạm vi</h3><div class="grid">
    ${roles.map(r => `<div class="card"><b>${e(r.label)}</b> <span class="muted">(${e(r.key)})</span><p>${e(r.scope)}</p></div>`).join('')}</div>
    <p class="muted">Admin là quản trị hệ thống, không tự có quyền chuyên môn. Người cần cả hai phải được gán thêm vai trò tương ứng.</p></div>
    <div class="card"><h3>Quyền hạn riêng</h3><p class="muted">Mỗi tài khoản có nhiều vai trò và nhiều quyền hạn. Quyền hạn có sẵn theo vai trò dưới đây; admin cấp thêm hoặc thu hồi cho từng người ở trang Người dùng.</p>
    <table><tr><th>Quyền hạn</th><th>Mô-đun</th><th>Mặc định cho</th></tr>${(P.permissions || []).map(p => `<tr><td><b>${e(p.label)}</b> <span class="muted">${e(p.key)}</span></td><td>${e(p.module || '')}</td>
      <td>${p.roles.map(k => e(roles.find(r => r.key === k)?.label || k)).join(', ') || '<span class="muted">chỉ cấp riêng</span>'}</td></tr>`).join('')}</table></div>
    <div class="card"><h3>Menu x vai trò</h3><div style="overflow:auto"><table><tr><th>Menu</th><th>Mô-đun</th>${roleHead}</tr>
    ${P.menus.map(m => `<tr><td>${e(m.label)} <span class="muted">${e(m.key)}</span></td><td>${e(m.module || '')}</td>${roles.map(r => `<td>${mark(m.roles, r.key)}</td>`).join('')}</tr>`).join('')}</table></div></div>
    <div class="card"><h3>Route x vai trò</h3><div class="toolbar"><label>Lọc (đường dẫn, phương thức, vai trò)<input id="flt" placeholder="vd. /api/pharmacy hoặc doctor"></label>
    <button id="csv" class="pri">${I('download')} Xuất CSV</button></div>
    <p class="muted">Ô [x]: vai trò được gọi route. Route mở cho mọi người dùng đã đăng nhập (*) hoặc công khai đều đánh dấu cho tất cả vai trò.</p>
    <div id="rt" style="overflow:auto"></div></div>`;

  const filtered = () => {
    const f = el.querySelector('#flt').value.trim().toLowerCase();
    if (!f) return routeRows;
    return routeRows.filter(r => (r.method + ' ' + r.path).toLowerCase().includes(f)
      || r.roles.some(x => x.toLowerCase().includes(f) || (roles.find(y => y.key === x)?.label || '').toLowerCase().includes(f)));
  };
  const draw = () => {
    const rows = filtered(); let g = null, html = '';
    for (const r of rows) {
      if (r.group !== g) { g = r.group; html += `<tr><th colspan="${roles.length + 2}" style="text-align:left">${e(g)}</th></tr>`; }
      html += `<tr><td>${e(r.method)}</td><td>${e(r.path)}${r.roles.includes('public') ? ' <span class="tag warn">công khai</span>' : ''}</td>${roles.map(x => `<td>${mark(r.roles, x.key)}</td>`).join('')}</tr>`;
    }
    el.querySelector('#rt').innerHTML = `<table><tr><th>Method</th><th>Đường dẫn</th>${roleHead}</tr>${html || `<tr><td colspan="${roles.length + 2}" class="muted">Không có route khớp</td></tr>`}</table><p class="muted">${rows.length}/${routeRows.length} route</p>`;
  };
  el.querySelector('#flt').addEventListener('input', draw);
  draw();

  const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  el.querySelector('#csv').addEventListener('click', () => {
    const head = ['Loại', 'Nhóm', 'Mục', ...roles.map(r => r.key)];
    const lines = [head];
    for (const m of P.menus) lines.push(['menu', m.module || '', m.key, ...roles.map(r => mark(m.roles, r.key))]);
    for (const r of filtered()) lines.push(['route', r.group, `${r.method} ${r.path}`, ...roles.map(x => mark(r.roles, x.key))]);
    const blob = new Blob(['\ufeff' + lines.map(l => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'phan-quyen.csv';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
});
