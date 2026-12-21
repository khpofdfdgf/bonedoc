// Tab Bảng công: tổng hợp tháng, bất thường, điều chỉnh, khóa; máy chấm công, QR, duyệt chấm công chờ duyệt.
App.view('hr_timesheet', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const isHr = App.hasRole('hr') || App.hasRole('manager');
  const month = App.hrMonth || new Date().toLocaleDateString('sv-SE').slice(0, 7);
  const abn = App.hrAbn ? '&abnormal=1' : '';
  const [ts, devices, pending, tdev, fence] = await Promise.all([App.api(`/api/hr/timesheet?month=${month}${abn}`),
    isHr ? App.api('/api/hr/devices') : [], isHr ? App.api('/api/hr/checkins?status=pending') : [], isHr ? App.api('/api/hr/trusted-devices') : [], isHr ? App.api('/api/hr/geofence').catch(() => null) : null]);
  const sum = (k) => ts.rows.reduce((s, r) => s + (r[k] || 0), 0);
  el.innerHTML = `
  <div class="toolbar"><label>Tháng <input type="month" id="m" value="${month}"></label><label><input type="checkbox" id="ab" ${App.hrAbn ? 'checked' : ''}> Chỉ dòng bất thường</label>
    <a class="ghost" href="/api/hr/timesheet?month=${month}&format=csv" download>${ic('download')} Xuất CSV</a>
    <span class="tag ${ts.locked ? 'bad' : 'ok'}">${ts.locked ? 'Đã khóa' : 'Đang mở'}</span>
    ${isHr ? (ts.locked ? `<button class="ghost" id="unlock">${ic('lock')} Mở khóa</button>` : `<button class="pri" id="lock">${ic('lock')} Khóa bảng công</button>`) : ''}</div>
  <div class="stats"><div class="stat"><div class="label">Nhân viên</div><div class="value">${ts.rows.length}</div></div>
    <div class="stat"><div class="label">Tổng ngày công</div><div class="value">${sum('work_days')}</div></div>
    <div class="stat"><div class="label">Lượt đi trễ</div><div class="value">${sum('late_count')}</div></div>
    <div class="stat"><div class="label">Giờ tăng ca</div><div class="value">${sum('ot_hours')}</div></div></div>
  <div class="card"><h3>${ic('calendar-clock')} Bảng công tháng ${esc(month)}</h3>
    <table><tr><th>Mã</th><th>Họ tên</th><th>Phòng ban</th><th class="num">Ngày công</th><th class="num">Nghỉ có lương</th><th class="num">Nghỉ không lương</th><th class="num">Trễ (lần/phút)</th><th class="num">Tăng ca (giờ)</th><th>Bất thường</th><th></th></tr>
    ${ts.rows.map(r => `<tr class="${r.abnormal ? 'warn' : ''}"><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.department || '')}</td><td class="num">${r.work_days}</td><td class="num">${r.leave_paid}</td><td class="num">${r.leave_unpaid}</td>
      <td class="num">${r.late_count}/${r.late_min}</td><td class="num">${r.ot_hours}</td><td>${r.flags.map(f => `<span class="tag warn">${esc(f)}</span>`).join(' ')}</td>
      <td><button class="ghost" data-d="${r.employee_id}">${ic('eye')} Chi tiết</button></td></tr>`).join('') || `<tr><td colspan="10">${App.empty('Không có dữ liệu', 'calendar-clock')}</td></tr>`}</table></div>
  <div id="detail"></div>
  ${isHr ? `<div class="card"><h3>${ic('alert-triangle')} Chấm công chờ duyệt (QR bị gắn cờ)</h3>
    <table><tr><th>Nhân viên</th><th>Giờ máy chủ</th><th>Cờ</th><th></th></tr>${pending.map(c => `<tr><td>${esc(c.full_name)}</td><td>${esc(c.ts)}</td><td>${c.flags.map(f => `<span class="tag bad">${esc(f)}</span>`).join(' ')}</td>
      <td><button class="pri" data-ck="${c.id}" data-a="1">Duyệt</button> <button class="ghost" data-ck="${c.id}" data-a="0">Từ chối</button></td></tr>`).join('') || `<tr><td colspan="4">${App.empty('Không có bản ghi chờ duyệt', 'check')}</td></tr>`}</table>
    <h3>Thiết bị di động đăng ký chấm công</h3>
    <table><tr><th>Nhân viên</th><th>Thiết bị</th><th>Trạng thái</th><th></th></tr>${tdev.map(d => `<tr><td>${esc(d.full_name)}</td><td>${esc(d.label || d.fingerprint)}</td><td>${esc(d.status)}</td>
      <td>${d.status === 'pending' ? `<button class="pri" data-td="${d.id}" data-a="1">Duyệt</button> <button class="ghost" data-td="${d.id}" data-a="0">Từ chối</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="4">${App.empty('Chưa có thiết bị đăng ký', 'phone')}</td></tr>`}</table></div>
  <div class="card"><h3>${ic('scan')} Mã QR chấm công và vùng cho phép</h3>
    <div class="toolbar"><button class="pri" id="qrnew">${ic('refresh')} Tạo mã QR mới</button><input id="qrtok" readonly placeholder="Mã QR (hết hạn sau 60 giây)" aria-label="Mã QR hiện tại"></div>
    <form id="gf" class="form-grid"><label>Vĩ độ<input name="lat" type="number" step="any" value="${fence?.lat ?? ''}" required></label><label>Kinh độ<input name="lng" type="number" step="any" value="${fence?.lng ?? ''}" required></label>
    <label>Bán kính (m)<input name="radius_m" type="number" value="${fence?.radius_m ?? 100}" required></label><div><button class="pri">${ic('save')} Lưu vùng</button></div></form></div>
  <div class="card"><h3>${ic('settings')} Máy chấm công vân tay/khuôn mặt</h3>
    <p class="muted">Chế độ mock: nhập log (mỗi dòng: mã NV, thời điểm) để đồng bộ. Kết nối máy thật cần đăng ký với nhà cung cấp máy.</p>
    <table><tr><th>Tên</th><th>Loại</th><th>Lần đồng bộ cuối</th><th>Tình trạng</th><th></th></tr>${devices.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(d.kind)}</td><td>${esc(d.last_seen || 'Chưa bao giờ')}</td>
      <td><span class="tag ${d.offline ? 'bad' : 'ok'}">${d.offline ? 'Mất kết nối' : 'Hoạt động'}</span></td><td><button class="ghost" data-sy="${d.id}">${ic('refresh')} Đồng bộ log</button></td></tr>`).join('') || `<tr><td colspan="5">${App.empty('Chưa có thiết bị', 'settings')}</td></tr>`}</table>
    <form id="vf" class="form-grid"><label>Tên thiết bị<input name="name" required></label><label>Loại<select name="kind"><option value="fingerprint">Vân tay</option><option value="face">Khuôn mặt</option></select></label>
    <div><button class="pri">${ic('plus')} Thêm thiết bị</button></div></form></div>` : ''}`;
  el.querySelector('#m').addEventListener('change', (ev) => { App.hrMonth = ev.target.value; App.go('hr_timesheet'); });
  el.querySelector('#ab').addEventListener('change', (ev) => { App.hrAbn = ev.target.checked; App.go('hr_timesheet'); });
  const run = async (fn, msg) => { try { await fn(); App.toast(msg || 'Đã lưu'); App.go('hr_timesheet'); } catch (e) { App.toast(e.message, true); } };
  el.querySelector('#lock')?.addEventListener('click', () => { if (confirm('Khóa bảng công tháng này?')) run(() => App.api(`/api/hr/timesheet/${month}/lock`, 'POST', {}), 'Đã khóa'); });
  el.querySelector('#unlock')?.addEventListener('click', () => { const reason = prompt('Lý do mở khóa (ghi nhật ký):'); if (reason) run(() => App.api(`/api/hr/timesheet/${month}/unlock`, 'POST', { reason }), 'Đã mở khóa'); });
  el.querySelectorAll('button[data-ck]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/checkins/${b.dataset.ck}/review`, 'POST', { approve: b.dataset.a === '1' }))));
  el.querySelectorAll('button[data-td]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/trusted-devices/${b.dataset.td}/decide`, 'POST', { approve: b.dataset.a === '1' }))));
  el.querySelector('#qrnew')?.addEventListener('click', async () => { el.querySelector('#qrtok').value = (await App.api('/api/hr/qr/current')).token; });
  el.querySelector('#gf')?.addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); run(() => App.api('/api/hr/geofence', 'PUT', { lat: Number(b.lat), lng: Number(b.lng), radius_m: Number(b.radius_m) })); });
  el.querySelector('#vf')?.addEventListener('submit', (ev) => { ev.preventDefault(); run(() => App.api('/api/hr/devices', 'POST', App.form(ev.target)), 'Đã thêm thiết bị'); });
  el.querySelectorAll('button[data-sy]').forEach(b => b.addEventListener('click', () => {
    const txt = prompt('Dán log, mỗi dòng: mã NV,YYYY-MM-DDTHH:mm:ss'); if (!txt) return;
    const logs = txt.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [code, ts] = l.split(','); return { code: code.trim(), ts: (ts || '').trim() }; });
    run(() => App.api(`/api/hr/devices/${b.dataset.sy}/sync`, 'POST', { logs }).then(r => App.toast(`Nhận ${r.accepted}, trùng ${r.duplicate}, không rõ ${r.unknown}, bù ${r.backfill}`)), null);
  }));
  el.querySelectorAll('button[data-d]').forEach(b => b.addEventListener('click', async () => {
    const id = b.dataset.d, r = await App.api(`/api/hr/timesheet/${id}?month=${month}`);
    el.querySelector('#detail').innerHTML = `<div class="card"><h3>Chi tiết công</h3><table><tr><th>Ngày</th><th>Vào</th><th>Ra</th><th class="num">Công</th><th class="num">Trễ</th><th>Ghi chú</th></tr>
      ${r.days.map(d => `<tr class="${d.leave ? 'warn' : ''}"><td>${esc(d.date)}${d.sunday ? ' (CN)' : ''}${d.holiday ? ' <span class="tag warn">Lễ</span>' : ''}</td><td>${esc(d.check_in || '')}</td><td>${esc(d.check_out || '')}</td><td class="num">${d.day_value ?? ''}</td><td class="num">${d.late_min || ''}</td>
      <td>${d.leave ? '<span class="tag ok">Nghỉ ' + esc(d.leave) + '</span> ' : ''}${esc(d.note || '')}</td></tr>`).join('')}</table>
      ${isHr && !r.locked ? `<form id="adj" class="form-grid"><label>Ngày<input name="work_date" type="date" required></label><label>Vào<input name="check_in" type="time"></label><label>Ra<input name="check_out" type="time"></label>
        <label>Công<select name="day_value"><option value="1">1</option><option value="0.5">0.5</option><option value="0">0</option></select></label><label>Lý do (bắt buộc)<input name="note" required></label>
        <div><button class="pri">${ic('save')} Điều chỉnh công</button></div></form>` : ''}
      <h3>Lịch sử điều chỉnh</h3>${r.history.length ? `<table><tr><th>Thời điểm</th><th>Ngày công</th><th>Trước</th><th>Sau</th><th>Lý do</th></tr>${r.history.map(h => `<tr><td>${esc(h.at)}</td><td>${esc(h.work_date)}</td><td>${esc(h.old_json || '')}</td><td>${esc(h.new_json || '')}</td><td>${esc(h.note || '')}</td></tr>`).join('')}</table>` : App.empty('Chưa có điều chỉnh', 'log')}</div>`;
    el.querySelector('#adj')?.addEventListener('submit', (ev) => { ev.preventDefault(); const x = App.form(ev.target); x.employee_id = Number(id); x.day_value = Number(x.day_value); for (const k of ['check_in', 'check_out']) if (!x[k]) delete x[k];
      run(() => App.api('/api/hr/attendance', 'POST', x)); });
  }));
});
