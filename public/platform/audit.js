// Nhật ký nền tảng (chỉ thêm, không sửa/xóa).
P.view('audit', async (el, P) => {
  const e = P.esc, I = P.icon;
  const draw = async (tenant = '') => {
    const rows = await P.api('/api/platform/audit' + (tenant ? '?tenant=' + encodeURIComponent(tenant) : ''));
    el.innerHTML = `<div class="toolbar"><label>Phòng khám <input id="at" value="${e(tenant)}" placeholder="Mã, để trống = tất cả"></label><button id="af" class="ghost">${I('filter', 16)} Lọc</button></div>
      <div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Lúc</th><th>Người</th><th>Hành động</th><th>Phòng khám</th><th>Chi tiết</th><th>IP</th></tr></thead><tbody>
      ${rows.map(a => `<tr><td>${e(P.date(a.at))}</td><td>${e(a.username || 'hệ thống')}</td><td>${e(a.action)}</td><td>${e(a.tenant_code || '')}</td><td class="pre">${e(a.detail || '')}</td><td>${e(a.ip || '')}</td></tr>`).join('')}</tbody></table></div>` : P.empty('Không có bản ghi', 'log')}</div>`;
    el.querySelector('#af').addEventListener('click', () => draw(el.querySelector('#at').value.trim().toUpperCase()));
    el.querySelector('#at').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') draw(ev.target.value.trim().toUpperCase()); });
  };
  await draw();
});
