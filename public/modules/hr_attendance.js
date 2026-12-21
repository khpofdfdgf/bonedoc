// Tab Chấm công/Phép: chấm công, QR, nghỉ phép, tăng ca, nghỉ bù, đề nghị tạm ứng, duyệt đơn.
App.view('hr_attendance', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const isHr = App.hasRole('hr') || App.hasRole('manager');
  const [bal, att, leaves, ot, comp, adv, advBal, devs] = await Promise.all([
    App.api('/api/hr/leaves/balance').catch(() => null), App.api('/api/hr/attendance').catch(() => []),
    App.api('/api/hr/leaves'), App.api('/api/hr/overtime'), App.api('/api/hr/overtime/comp-balance').catch(() => null),
    App.api('/api/hr/advances').catch(() => []), App.api('/api/hr/advances/balance').catch(() => null), App.api('/api/hr/trusted-devices').catch(() => [])]);
  const ltype = { annual: 'Phép năm', sick: 'Ốm', unpaid: 'Không lương', wedding: 'Cưới', funeral: 'Tang', other: 'Khác', comp: 'Nghỉ bù' };
  const dtype = { weekday: 'Ngày thường', weekly_off: 'Nghỉ hàng tuần', holiday: 'Lễ/Tết' };
  const st = (s) => `<span class="tag ${s === 'approved' || s === 'paid' ? 'ok' : s === 'pending' ? 'warn' : 'bad'}">${({ approved: 'Đã duyệt', pending: 'Chờ duyệt', rejected: 'Từ chối', cancelled: 'Đã hủy', paid: 'Đã chi' })[s] || esc(s)}</span>`;
  const fp = localStorage.getItem('hr_device_fp') || (() => { const v = 'dev-' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('hr_device_fp', v); return v; })();
  const myDev = devs.find(d => d.fingerprint === fp);
  el.innerHTML = `
  ${bal ? `<div class="stats"><div class="stat"><div class="label">Phép năm ${bal.year} còn lại</div><div class="value">${bal.remaining}/${bal.quota} ngày</div></div>
    <div class="stat"><div class="label">Nghỉ bù còn lại</div><div class="value">${comp ? comp.remaining_hours : 0} giờ</div></div>
    <div class="stat"><div class="label">Còn được ứng</div><div class="value">${advBal ? App.money(advBal.available) : '-'}</div></div></div>`
    : `<div class="card warn">Tài khoản chưa liên kết hồ sơ nhân viên.</div>`}
  <div class="card"><h3>${ic('clock')} Chấm công</h3>
    <div class="toolbar"><button class="pri" id="chk">${ic('check')} Chấm công vào/ra</button>
      <input id="qr" placeholder="Dán mã QR đang hiển thị tại quầy" aria-label="Mã QR"><button class="ghost" id="qrgo">${ic('scan')} Chấm công bằng QR</button>
      ${myDev ? `<span class="tag ${myDev.status === 'approved' ? 'ok' : 'warn'}">Thiết bị: ${myDev.status === 'approved' ? 'đã đăng ký' : 'chờ duyệt'}</span>` : `<button class="ghost" id="regdev">${ic('phone')} Đăng ký thiết bị này</button>`}</div>
    <table><tr><th>Ngày</th><th>Vào</th><th>Ra</th><th class="num">Trễ (phút)</th><th>Nguồn</th></tr>
    ${att.slice(-10).map(a => `<tr><td>${esc(a.work_date)}</td><td>${esc(a.check_in || '')}</td><td>${esc(a.check_out || '')}</td><td class="num">${a.late_min || 0}</td><td>${esc(a.source)}</td></tr>`).join('') || `<tr><td colspan="5">${App.empty('Chưa có dữ liệu chấm công', 'clock')}</td></tr>`}</table></div>
  <div class="card"><h3>${ic('calendar-check')} Đơn nghỉ phép</h3>
    <form id="lf" class="form-grid"><label>Loại<select name="type">${Object.entries(ltype).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>Từ ngày<input name="from_date" type="date" required></label><label>Đến ngày<input name="to_date" type="date" required></label><label>Lý do<input name="reason"></label>
    <label><input type="checkbox" name="convert_unpaid"> Phần vượt quỹ phép chuyển nghỉ không lương</label><div><button class="pri">${ic('plus')} Gửi đơn</button></div></form>
    <table><tr><th>Nhân viên</th><th>Loại</th><th>Thời gian</th><th class="num">Ngày</th><th>Trạng thái</th><th></th></tr>
    ${leaves.map(l => `<tr><td>${esc(l.full_name || '')}</td><td>${esc(ltype[l.type] || l.type)}</td><td>${esc(l.from_date)} → ${esc(l.to_date)}</td><td class="num">${l.days}</td><td>${st(l.status)}${l.note ? ' <span class="muted">' + esc(l.note) + '</span>' : ''}</td>
      <td>${isHr && l.status === 'pending' ? `<button data-l="${l.id}" data-a="1" class="pri">Duyệt</button> <button data-l="${l.id}" data-a="0" class="ghost">Từ chối</button>` : ''}
      ${['pending', 'approved'].includes(l.status) && (l.status === 'pending' || isHr) ? `<button data-lc="${l.id}" class="ghost">Hủy đơn</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="6">${App.empty('Chưa có đơn nghỉ', 'calendar-check')}</td></tr>`}</table></div>
  <div class="card"><h3>${ic('timer')} Tăng ca</h3>
    <form id="of" class="form-grid"><label>Ngày<input name="work_date" type="date" required></label><label>Số giờ<input name="hours" type="number" step="0.5" required></label>
    <label>Loại ngày<select name="day_type">${Object.entries(dtype).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label>Hình thức<select name="settle"><option value="pay">Trả tiền</option><option value="comp">Nghỉ bù (không tính tiền)</option></select></label>
    <label><input name="night" type="checkbox"> Làm đêm (+20%)</label><label><input name="consent" type="checkbox"> Người lao động đồng ý làm thêm giờ</label>
    <div><button class="pri">${ic('plus')} Gửi</button></div></form>
    <table><tr><th>Nhân viên</th><th>Ngày</th><th class="num">Giờ</th><th>Loại</th><th>Hình thức</th><th>Trạng thái</th><th></th></tr>
    ${ot.map(o => `<tr><td>${esc(o.full_name || '')}</td><td>${esc(o.work_date)}</td><td class="num">${o.hours}</td><td>${esc(dtype[o.day_type] || o.day_type)}${o.night ? ' (đêm)' : ''}</td><td>${o.settle === 'comp' ? 'Nghỉ bù' : 'Trả tiền'}</td><td>${st(o.status)}</td>
      <td>${isHr && o.status === 'pending' ? `<button data-o="${o.id}" data-a="1" class="pri">Duyệt</button> <button data-o="${o.id}" data-a="0" class="ghost">Từ chối</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="7">${App.empty('Chưa có đơn tăng ca', 'timer')}</td></tr>`}</table></div>
  <div class="card"><h3>${ic('banknote')} Tạm ứng lương</h3>
    ${bal ? `<form id="af" class="form-grid"><label>Số tiền (VND)<input name="amount" type="number" required></label><label>Số kỳ trừ<input name="installments" type="number" min="1" max="12" value="1"></label>
    <label>Lý do<input name="reason"></label><div><button class="pri">${ic('plus')} Đề nghị ứng</button></div></form>` : ''}
    <table><tr><th>Nhân viên</th><th class="num">Số tiền</th><th class="num">Đã trừ</th><th>Trạng thái</th><th>Lý do</th></tr>
    ${adv.map(a => `<tr><td>${esc(a.full_name || '')}</td><td class="num">${App.money(a.amount)}</td><td class="num">${App.money(a.repaid)}</td><td>${st(a.status)}</td><td>${esc(a.reason || '')}</td></tr>`).join('') || `<tr><td colspan="5">${App.empty('Chưa có khoản tạm ứng', 'banknote')}</td></tr>`}</table></div>`;
  const run = async (fn, ok) => { try { const r = await fn(); App.toast(ok ? ok(r) : 'Đã lưu'); App.go('hr_attendance'); } catch (e) { App.toast(e.message, true); } };
  el.querySelector('#chk').addEventListener('click', () => run(() => App.api('/api/hr/attendance/check', 'POST', {}), (r) => `Đã chấm công ${r.type === 'in' ? 'vào' : 'ra'} lúc ${r.time}`));
  el.querySelector('#regdev')?.addEventListener('click', () => run(() => App.api('/api/hr/trusted-devices', 'POST', { fingerprint: fp, label: navigator.userAgent.slice(0, 60) }), () => 'Đã gửi đăng ký, chờ nhân sự duyệt'));
  el.querySelector('#qrgo').addEventListener('click', () => {
    const token = el.querySelector('#qr').value.trim(); if (!token) return App.toast('Dán mã QR', true);
    const send = (pos) => run(() => App.api('/api/hr/attendance/qr', 'POST', { token, device_id: fp, lat: pos?.coords.latitude, lng: pos?.coords.longitude }),
      (r) => r.status === 'pending' ? 'Chờ duyệt: ' + r.flags.join('; ') : `Đã chấm công lúc ${r.server_time}`);
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(send, () => send(null), { timeout: 5000 }); else send(null);
  });
  el.querySelector('#lf').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); b.convert_unpaid = !!b.convert_unpaid; run(() => App.api('/api/hr/leaves', 'POST', b), (r) => r.warning || 'Đã gửi đơn'); });
  el.querySelector('#of').addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); b.night = !!b.night; b.consent = !!b.consent; run(() => App.api('/api/hr/overtime', 'POST', b), (r) => r.warning || 'Đã gửi'); });
  el.querySelector('#af')?.addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(ev.target); b.amount = Number(b.amount); b.installments = Number(b.installments); run(() => App.api('/api/hr/advances', 'POST', b), () => 'Đã gửi đề nghị, chờ duyệt'); });
  el.querySelectorAll('button[data-l]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/leaves/${b.dataset.l}/decide`, 'POST', { approve: b.dataset.a === '1' }),
    (r) => { const n = (r.affected_visits?.length || 0) + (r.affected_appointments?.length || 0); return n ? `Có ${n} lịch hẹn/lượt khám của bác sĩ bị ảnh hưởng` : 'Đã xử lý'; })));
  el.querySelectorAll('button[data-lc]').forEach(b => b.addEventListener('click', () => { const reason = isHr ? prompt('Lý do hủy:') : ''; if (isHr && !reason) return; run(() => App.api(`/api/hr/leaves/${b.dataset.lc}/cancel`, 'POST', { reason }), () => 'Đã hủy đơn'); }));
  el.querySelectorAll('button[data-o]').forEach(b => b.addEventListener('click', () => run(() => App.api(`/api/hr/overtime/${b.dataset.o}/decide`, 'POST', { approve: b.dataset.a === '1' }))));
});
