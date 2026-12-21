App.view('adm_security', async (el, App) => {
  const e = App.esc, I = App.icon;
  const KIND = { bulk_read: 'Đọc hàng loạt hồ sơ', bulk_export: 'Xuất dữ liệu lớn', login_failed: 'Đăng nhập sai nhiều lần', admin_new_ip: 'Quản trị đăng nhập từ IP lạ' };
  const SEV = { high: '<span class="tag bad">Cao</span>', medium: '<span class="tag warn">Trung bình</span>', low: '<span class="tag">Thấp</span>' };
  const stat = (label, value) => `<div class="stat"><span class="label">${e(label)}</span><span class="value">${value}</span></div>`;
  let status = 'open';

  async function render(scan) {
    if (scan) { const r = await App.api('/api/adm/security/scan', 'POST', {}); App.toast(r.created ? `Phát hiện ${r.created} sự kiện mới` : 'Không có sự kiện mới'); }
    const [ev, alerts, tfa] = await Promise.all([App.api('/api/adm/security/events' + (status ? '?status=' + status : '')), App.api('/api/adm/alerts?open=1'), App.api('/api/adm/security/2fa-report')]);
    const secAlerts = alerts.filter(a => !a.acked_at);
    el.innerHTML = `<div class="stats">${stat('Sự kiện đang mở', ev.items.filter(x => x.status === 'open').length)}${stat('Cảnh báo chưa xử lý', secAlerts.length)}${stat('Tài khoản bắt buộc 2FA chưa bật', tfa.required_without_2fa)}${stat('Tài khoản đã bật 2FA', tfa.enabled + '/' + tfa.total_accounts)}</div>
      <div class="card"><h3>Sự kiện an ninh</h3><div class="toolbar"><label>Trạng thái<select id="st"><option value="open" ${status === 'open' ? 'selected' : ''}>Đang mở</option><option value="resolved" ${status === 'resolved' ? 'selected' : ''}>Đã xử lý</option><option value="" ${status === '' ? 'selected' : ''}>Tất cả</option></select></label>
        <button class="pri" id="scan">${I('shield')} Quét ngay</button></div>
      ${ev.items.length ? `<table><tr><th>Thời điểm (UTC)</th><th>Loại</th><th>Mức</th><th>Người dùng / IP</th><th>Mô tả</th><th>Trạng thái</th><th></th></tr>
      ${ev.items.map(x => `<tr data-id="${x.id}"><td>${e(String(x.window_end || x.created_at).replace('T', ' ').slice(0, 19))}</td><td>${e(KIND[x.kind] || x.kind)}</td><td>${SEV[x.severity] || e(x.severity)}</td><td>${e(x.full_name || x.username || '')} <span class="muted">${e(x.ip || '')}</span></td><td>${e(x.message)}</td>
      <td>${x.status === 'open' ? '<span class="tag warn">Đang mở</span>' : `<span class="tag ok">Đã xử lý</span><div class="muted">${e(x.resolve_note || '')}</div>`}</td>
      <td>${x.status === 'open' ? `<button class="ghost" data-a="resolve">${I('check')} Xử lý</button>` : ''}</td></tr>`).join('')}</table>` : App.empty(status === 'open' ? 'Không có sự kiện an ninh đang mở' : 'Chưa có sự kiện', 'shield')}
      <p class="muted">Quy tắc: đọc nhiều hơn 50 hồ sơ bệnh nhân khác nhau trong 10 phút; xuất từ 1000 bản ghi hoặc từ 5 lần trong 10 phút; sai mật khẩu từ 5 lần trong 10 phút (theo IP hoặc tài khoản); quản trị đăng nhập từ IP chưa từng thấy. Trang tự quét tối đa mỗi phút một lần.</p></div>
      <div class="card"><h3>Cảnh báo chưa xử lý</h3>${secAlerts.length ? `<table><tr><th>Thời điểm (UTC)</th><th>Loại</th><th>Mức</th><th>Nội dung</th><th>Kênh gửi</th><th></th></tr>
      ${secAlerts.map(a => `<tr data-alert="${a.id}"><td>${e(a.created_at)}</td><td>${e(a.kind)}</td><td>${SEV[a.severity] || e(a.severity)}</td><td>${e(a.message)}</td><td class="muted">${e(a.delivery || '')}</td><td><button class="ghost" data-a="ack">${I('check')} Đã xử lý</button></td></tr>`).join('')}</table>` : App.empty('Không có cảnh báo chưa xử lý', 'bell')}</div>
      <div class="card"><h3>Báo cáo xác thực hai lớp (2FA)</h3>
      ${tfa.without_2fa.length ? `<table><tr><th>Tài khoản</th><th>Họ tên</th><th>Vai trò</th><th>Bắt buộc 2FA</th><th>Lõi đã cưỡng chế</th></tr>
      ${tfa.without_2fa.map(u => `<tr><td>${e(u.username)}</td><td>${e(u.full_name)}</td><td>${e(u.roles.map(r => App.roles?.[r] || r).join(', '))}${u.partner_type ? ` <span class="muted">(${e(u.partner_type)})</span>` : ''}</td>
      <td>${u.required ? `<span class="tag bad">Bắt buộc</span> <span class="muted">${e(u.reasons.join(', '))}</span>` : '<span class="tag">Khuyến nghị</span>'}</td><td>${u.core_enforced ? '<span class="tag ok">Có</span>' : '<span class="tag warn">Chưa</span>'}</td></tr>`).join('')}</table>` : App.empty('Mọi tài khoản trong phạm vi đã bật 2FA', 'lock')}
      <p class="muted">${e(tfa.note)} Cài đặt bắt buộc toàn hệ thống (security.require_2fa): ${tfa.require_2fa_setting ? 'đang bật' : 'đang tắt'}.</p></div>`;
    el.querySelector('#st').onchange = (ev) => { status = ev.target.value; render(false); };
    el.querySelector('#scan').onclick = () => render(true);
  }
  async function onClick(ev) {
    const b = ev.target.closest('button[data-a]');
    if (!b) return;
    const tr = b.closest('tr');
    if (b.dataset.a === 'resolve') {
      const note = prompt('Ghi chú xử lý sự kiện (đã kiểm tra gì, kết luận):'); if (!note) return;
      await App.api(`/api/adm/security/events/${tr.dataset.id}/resolve`, 'POST', { note }); App.toast('Đã đóng sự kiện');
    } else if (b.dataset.a === 'ack') { await App.api(`/api/adm/alerts/${tr.dataset.alert}/ack`, 'POST', {}); App.toast('Đã xác nhận cảnh báo'); }
    render(false);
  }
  el.addEventListener('click', onClick);
  await render(false);
});
