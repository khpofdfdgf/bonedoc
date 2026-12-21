// Tab Lịch hẹn: xem theo ngày/bác sĩ, đặt, đổi giờ, huỷ có lý do, check-in, vắng mặt.
App.view('appointments', async (el, App) => {
  const E = App.esc; const docs = await App.api('/api/reception/doctors').catch(() => []);   // chỉ bác sĩ thuộc khu vực trong phạm vi
  if (!window.QrScan) await new Promise((ok) => { const s = document.createElement('script'); s.src = '/modules/queue_scan.js'; s.onload = ok; s.onerror = ok; document.body.append(s); });
  const canWrite = ['receptionist', 'nurse', 'manager'].some(r => App.hasRole(r));
  const docOpts = docs.map(d => `<option value="${d.id}">${E(d.full_name)}</option>`).join('');
  el.innerHTML = `<div class="toolbar"><label>Ngày<input type="date" id="d" value="${App.today()}"></label>
    <label>Bác sĩ<select id="doc"><option value="">Tất cả</option>${docOpts}</select></label>
    <button id="go">${App.icon('refresh')} Xem</button></div>
    ${canWrite ? `<div class="card"><h3>${App.icon('qr')} Check-in bằng QR</h3><div id="scan"></div><div id="scanout" role="status"></div></div>` : ''}<div id="qrbox"></div>
    ${canWrite ? `<form class="card" id="nf"><h3>Đặt lịch</h3><div class="form-grid">
      <label>Tìm bệnh nhân (mã BN / tên / SĐT đầy đủ)<input id="pq"></label><label>Bệnh nhân<select name="patient_id" id="ps" required></select></label>
      <label>Bác sĩ<select name="doctor_id">${docOpts}</select></label>
      <label>Giờ<input type="datetime-local" name="start_at" required></label><label>Lý do<input name="reason"></label>
      <div><button class="pri">${App.icon('calendar-plus')} Đặt lịch</button></div></div></form>` : ''}<div id="list"></div>`;
  const list = el.querySelector('#list');
  // TD-11: quét QR lịch hẹn (hoặc nhập mã hẹn) -> tạo lượt khám, báo đến sớm/muộn
  async function checkinByText(text, extra = {}) {
    const out = el.querySelector('#scanout');
    const r = await App.raw('/api/reception/checkin', 'POST', { text, origin: location.origin, ...extra });
    if (r.status === 400 && /patient_id/.test(r.data.error || '') && !extra.patient_id) {
      const pid = Number(prompt('Lịch đặt online chưa có hồ sơ: nhập ID hồ sơ bệnh nhân để gắn:')); if (pid) return checkinByText(text, { patient_id: pid });
    }
    if (!r.ok) { out.innerHTML = `<p class="warn">${E(r.data.error || 'Không check-in được')}</p>`; return; }
    const d = r.data;
    out.innerHTML = `<p><b>Số ${E(d.display_no)}</b> · phòng ${E(d.room)} · phía trước ${E(d.patients_ahead)} người</p>${d.timing_warning ? `<p class="warn">${E(d.timing_warning)}: xử lý (đổi giờ hoặc nhận như khách vãng lai) nếu cần.</p>` : ''}`;
    App.toast('Đã check-in, số ' + d.display_no); load();
  }
  if (canWrite) window.QrScan?.mount(el.querySelector('#scan'), { label: 'Mã hẹn / QR', placeholder: 'Quét QR hoặc nhập mã hẹn (8 ký tự) rồi Enter', onText: (t) => checkinByText(t) });
  el.querySelector('#pq')?.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return; e.preventDefault();
    const rows = await App.api('/api/reception/patients?q=' + encodeURIComponent(e.target.value));
    el.querySelector('#ps').innerHTML = rows.map(p => `<option value="${p.id}">${E(p.code)} ${E(p.full_name)}</option>`).join('');
    if (!rows.length) App.toast('Không tìm thấy bệnh nhân', true);
  });
  const ST = { pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', arrived: 'Đã đến', in_progress: 'Đang khám', done: 'Hoàn tất', cancelled: 'Đã huỷ', no_show: 'Vắng mặt' };
  async function load() {
    const q = new URLSearchParams({ date: el.querySelector('#d').value }); if (el.querySelector('#doc').value) q.set('doctor_id', el.querySelector('#doc').value);
    const rows = await App.api('/api/reception/appointments?' + q);
    if (!rows.length) { list.innerHTML = `<div class="card">${App.empty('Không có lịch hẹn trong ngày này', 'calendar')}</div>`; return; }
    list.innerHTML = `<div class="card"><table><tr><th>Giờ</th><th>Bệnh nhân</th><th>Bác sĩ</th><th>Trạng thái</th><th>Mã hẹn</th><th></th></tr>${rows.map(a => `<tr><td>${E(a.start_at.slice(11))}</td>
      <td>${E(a.patient_name)} ${a.source === 'online' ? '<span class="tag">online</span>' : ''}</td><td>${E(a.doctor_name)}</td><td><span class="tag ${a.status === 'cancelled' || a.status === 'no_show' ? 'bad' : 'ok'}">${E(ST[a.status] || a.status)}</span></td><td>${E(a.code)}</td>
      <td>${canWrite && ['pending', 'confirmed'].includes(a.status) ? `<button data-a="ci" data-id="${a.id}" data-p="${a.patient_id || ''}">${App.icon('calendar-check')} Check-in</button>
        <button class="btn-icon" data-a="qr" data-id="${a.id}" title="Mã QR lịch hẹn" aria-label="Mã QR lịch hẹn">${App.icon('qr')}</button>
        <button class="btn-icon" data-a="mv" data-id="${a.id}" title="Đổi giờ" aria-label="Đổi giờ">${App.icon('clock')}</button>
        <button class="btn-icon" data-a="ns" data-id="${a.id}" title="Vắng mặt" aria-label="Vắng mặt">${App.icon('user-check')}</button>
        <button class="btn-icon danger" data-a="cx" data-id="${a.id}" title="Huỷ lịch" aria-label="Huỷ lịch">${App.icon('x')}</button>` : ''}</td></tr>`).join('')}</table></div>`;
    list.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.id, a = b.dataset.a;
      if (a === 'qr') {
        const q = await App.api(`/api/reception/appointments/${id}/qr`);
        el.querySelector('#qrbox').innerHTML = `<div class="card" style="display:flex;gap:16px;align-items:center"><span style="width:140px;line-height:0">${q.svg.replace(/width="\d+" height="\d+"/, 'width="140" height="140"')}</span><div><h3>Mã hẹn ${E(q.code)}</h3><p class="muted">Bệnh nhân đưa mã này khi đến để check-in.</p><button class="ghost" id="qrp">${App.icon('printer')} In</button></div></div>`;
        el.querySelector('#qrp').onclick = () => window.print(); return;
      }
      if (a === 'ci') { const body = {}; if (!b.dataset.p) body.patient_id = +prompt('Lịch online: nhập ID hồ sơ bệnh nhân để gắn'); const r = await App.api(`/api/reception/appointments/${id}/checkin`, 'POST', body); App.toast('Số: ' + r.display_no); }
      if (a === 'mv') { const s = prompt('Giờ mới (YYYY-MM-DDTHH:mm):'); if (!s) return; await App.api(`/api/reception/appointments/${id}/reschedule`, 'PUT', { start_at: s, reason: prompt('Lý do đổi giờ:') || '' }); }
      if (a === 'cx') { const c = prompt('Lý do huỷ: patient_busy (bệnh nhân bận) | doctor_off (bác sĩ nghỉ) | other (khác)'); if (!c) return; await App.api(`/api/reception/appointments/${id}/cancel`, 'POST', { reason_code: c, note: c === 'other' ? prompt('Ghi chú:') : '' }); }
      if (a === 'ns') await App.api(`/api/reception/appointments/${id}/status`, 'POST', { status: 'no_show' });
      load();
    }));
  }
  const nf = el.querySelector('#nf');
  if (nf) nf.onsubmit = async (e) => { e.preventDefault(); const b = App.form(e.target); b.start_at = b.start_at.slice(0, 16); const r = await App.api('/api/reception/appointments', 'POST', b); App.toast('Đã đặt, mã ' + r.code); load(); };
  el.querySelector('#go').onclick = load; load();
});
