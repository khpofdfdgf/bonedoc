// Trang đặt lịch công khai (không đăng nhập). Chỉ gọi /api/public/booking/*.
// Nhận ?clinic=MÃ (phòng khám) và gửi kèm mọi API qua header X-Clinic và tham số ?clinic=. Cho chọn chi nhánh khi phòng khám có nhiều chi nhánh.
(async () => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clinic = (new URLSearchParams(location.search).get('clinic') || localStorage.getItem('clinic') || '').trim().toUpperCase();
  const withClinic = (u) => (clinic ? u + (u.includes('?') ? '&' : '?') + 'clinic=' + encodeURIComponent(clinic) : u);
  const api = async (u, b) => {
    const h = { 'Content-Type': 'application/json' }; if (clinic) h['X-Clinic'] = clinic;
    const r = await fetch(withClinic(u), b ? { method: 'POST', headers: h, body: JSON.stringify(b) } : { headers: h });
    return { ok: r.ok, d: await r.json().catch(() => ({})) };
  };
  const cs = await api('/api/public/booking/consent');   // nội dung đồng ý có phiên bản (T-8)
  if (cs.ok) { $('#ctext').textContent = cs.d.text; $('#cver').textContent = cs.d.version; $('#cvin').value = cs.d.version; }
  else $('#msg').textContent = clinic ? 'Không tìm thấy phòng khám này.' : (cs.d.error || 'Chưa chọn phòng khám.');
  const br = await api('/api/public/booking/branches');
  let branches = br.ok ? br.d.branches : [];
  if (br.ok && br.d.clinic) $('#ttl').textContent = 'Đặt lịch khám: ' + br.d.clinic;
  if (branches.length > 1) { $('#brw').hidden = false; $('#br').innerHTML = branches.map(b => `<option value="${b.id}">${esc(b.name)}${b.address ? ' - ' + esc(b.address) : ''}</option>`).join(''); }
  const loadDoctors = async () => {
    const id = branches.length > 1 ? $('#br').value : '';
    const docs = await api('/api/public/booking/doctors' + (id ? '?branch_id=' + id : ''));
    $('#doc').innerHTML = (docs.ok ? docs.d : []).map(d => `<option value="${d.id}">${esc(d.full_name)}</option>`).join('');
    await loadSlots();
  };
  const loadSlots = async () => {
    if (!$('#date').value || !$('#doc').value) { $('#slot').innerHTML = ''; return; }
    const r = await api(`/api/public/booking/slots?doctor_id=${$('#doc').value}&date=${$('#date').value}`);
    $('#slot').innerHTML = r.ok ? r.d.slots.map(s => `<option value="${s}">${s.slice(11)}</option>`).join('') : '';
    if (r.ok && !r.d.slots.length) $('#msg').textContent = 'Ngày này không còn giờ trống, vui lòng chọn ngày khác.'; else $('#msg').textContent = '';
  };
  $('#br').onchange = loadDoctors; $('#doc').onchange = loadSlots; $('#date').onchange = loadSlots;
  await loadDoctors();
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const o = {};
    for (const el of e.target.elements) if (el.name) o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    if (branches.length <= 1) delete o.branch_id;
    const r = await api('/api/public/booking/book', o);
    if (!r.ok) { $('#msg').textContent = r.d.error || 'Không đặt được lịch'; return; }
    $('#f').hidden = true; const ok = $('#ok'); ok.hidden = false;
    ok.innerHTML = `<h3>Đã nhận yêu cầu đặt lịch</h3><p>Mã hẹn</p><div class="code">${esc(r.d.code)}</div><p>${esc(r.d.start_at.replace('T', ' '))} · ${esc(r.d.doctor)}</p>
      <div class="qr">${(r.d.qr_svg || '').replace(/width="\d+" height="\d+"/, 'width="180" height="180"')}</div><p class="muted">Đưa mã QR này (hoặc mã hẹn) khi đến để check-in nhanh. Hãy lưu mã để tra cứu hoặc huỷ lịch. Phòng khám sẽ xác nhận lịch của bạn.</p>`;
  };
})();
