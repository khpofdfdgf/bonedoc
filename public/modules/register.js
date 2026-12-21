// Tab Đăng ký khám: tìm bệnh nhân -> chọn -> lấy số. Từ tab Bệnh nhân bấm "Đăng ký khám" sẽ vào thẳng bước lấy số.
// Code128 (bộ B) dạng SVG để máy đọc mã vạch quét được trên phiếu. Chỉ nhận ký tự ASCII in được.
const C128 = '212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132,221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313,231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111,314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111,111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141,114131,311141,411131,211412,211214,211232,2331112'.split(',');
function code128(text) {
  const vals = [104, ...[...String(text)].map(c => Math.max(0, Math.min(94, c.charCodeAt(0) - 32)))];
  vals.push(vals.reduce((s, v, i) => s + (i ? v * i : v), 0) % 103, 106);
  let x = 10, bars = '';
  for (const v of vals) for (let i = 0; i < C128[v].length; i++) { const w = +C128[v][i]; if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="50"/>`; x += w; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 10} 50" width="${Math.min(260, x + 10)}" height="50" fill="currentColor" role="img" aria-label="Mã vạch ${App.esc(text)}">${bars}</svg>`;
}
App.view('register', async (el, App) => {
  const E = App.esc; let picked = null;
  const [docs, rooms] = await Promise.all([App.api('/api/reception/doctors').catch(() => []), App.api('/api/reception/rooms').catch(() => [])]);
  el.innerHTML = `<div class="toolbar"><label>Tìm bệnh nhân (tên, SĐT đầy đủ, mã BN, CCCD)<input id="q" size="32" autofocus></label>
      <button class="pri" id="go">${App.icon('search')} Tìm</button></div><div id="res"></div>
    <form class="card" id="vf" hidden><h3 id="who"></h3><div class="form-grid">
      <label>Hình thức<select name="payer"><option value="self">Dịch vụ</option><option value="bhyt">BHYT</option><option value="private_insurance">Bảo hiểm tư nhân</option></select></label>
      <label>Phòng<select name="room">${rooms.length ? rooms.map(r => `<option value="${E(r.code)}">${E(r.code)}</option>`).join('') : '<option value="P1">P1</option>'}</select></label>
      <label>Bác sĩ<select name="doctor_id"><option value="">—</option>${docs.map(d => `<option value="${d.id}">${E(d.full_name)}</option>`).join('')}</select></label>
      <label>Lý do khám<input name="reason"></label>
      <label>Ưu tiên<select name="priority_reason"><option value="">Không</option><option value="emergency">Cấp cứu</option><option value="pregnant">Phụ nữ có thai</option><option value="disabled">Người khuyết tật</option><option value="veteran">Người có công</option><option value="vip">VIP</option></select></label>
      <label>Lý do ưu tiên<input name="priority_note"></label></div>
      <div class="toolbar"><button class="pri">${App.icon('list-ordered')} Cấp số</button></div></form><div id="out"></div>`;
  const vf = el.querySelector('#vf'), out = el.querySelector('#out'), res = el.querySelector('#res');
  const pick = (id, label) => { picked = +id; vf.hidden = false; el.querySelector('#who').textContent = label; out.innerHTML = ''; vf.querySelector('[name=reason]').focus(); };
  async function search() {
    const rows = await App.api('/api/reception/patients?q=' + encodeURIComponent(el.querySelector('#q').value));
    if (!rows.length) { res.innerHTML = `<div class="card">${App.empty('Không tìm thấy. Tạo hồ sơ ở tab Bệnh nhân.', 'users')}</div>`; return; }
    res.innerHTML = `<div class="card"><table><tr><th>Mã</th><th>Họ tên</th><th>Năm sinh</th><th>SĐT</th><th>Dị ứng</th><th></th></tr>${rows.map(p => `<tr><td>${E(p.code)}</td><td>${E(p.full_name)}</td><td>${E(p.dob)}</td><td>${E(p.phone)}</td>
      <td class="warn">${p.allergy ? E(p.allergy) : p.has_allergy ? 'Có dị ứng' : ''}</td><td><button data-id="${p.id}" data-n="${E(p.code + ' · ' + p.full_name)}">${App.icon('check')} Chọn</button></td></tr>`).join('')}</table></div>`;
    res.querySelectorAll('button[data-id]').forEach(b => b.addEventListener('click', () => pick(b.dataset.id, b.dataset.n)));
    if (rows.length === 1) pick(rows[0].id, `${rows[0].code} · ${rows[0].full_name}`);   // một kết quả: chọn luôn
  }
  el.querySelector('#go').onclick = search;
  el.querySelector('#q').addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
  const pre = sessionStorage.getItem('reception.pick');   // chuyển từ tab Bệnh nhân
  if (pre) { sessionStorage.removeItem('reception.pick'); try { const p = JSON.parse(pre); pick(p.id, p.label); } catch { /* bỏ qua */ } }

  const submit = async (force) => {
    const body = App.form(vf); body.patient_id = picked; if (force) body.force = true;
    if (!body.doctor_id) delete body.doctor_id;
    if (!body.priority_reason) { delete body.priority_reason; delete body.priority_note; }
    body.origin = location.origin;   // địa chỉ trong QR trên phiếu
    const r = await App.raw('/api/reception/visits', 'POST', body), d = r.data;
    if (r.status === 409 && !force && confirm(d.error + '\nVẫn đăng ký thêm?')) return submit(true);
    if (!r.ok) return App.toast(d.error, true);
    out.innerHTML = `<div class="card"><h3>Số thứ tự: ${E(d.display_no)} · phòng ${E(d.room)}</h3><p>Mã lượt khám: ${E(d.code)} · Phía trước: <b>${E(d.patients_ahead)}</b> người</p>
      ${d.warnings.map(w => `<p class="warn">${E(w)}</p>`).join('')}<p>${code128(d.code)}</p><div class="ticket-qr" style="display:flex;gap:12px;align-items:center;max-width:100%">${d.qr_svg || ''}<span class="muted">Quét QR để theo dõi số thứ tự trên điện thoại</span></div>
      <div class="toolbar"><button class="pri" id="pr">${App.icon('printer')} In phiếu</button><button class="ghost" id="nx">${App.icon('user-plus')} Bệnh nhân tiếp theo</button></div></div>`;
    out.querySelector('#pr').onclick = () => window.print();
    out.querySelector('#nx').onclick = () => { picked = null; vf.hidden = true; vf.reset(); res.innerHTML = ''; out.innerHTML = ''; const q = el.querySelector('#q'); q.value = ''; q.focus(); };
    vf.hidden = true;
  };
  vf.onsubmit = (e) => { e.preventDefault(); submit(false); };
});
