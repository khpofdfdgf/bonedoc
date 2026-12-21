// Tab Bệnh nhân: tìm kiếm, tạo hồ sơ (nháp tự lưu, ảnh webcam), xem chi tiết, BHYT, gộp trùng.
// Luồng nhanh: tìm -> nút "Đăng ký khám" ở mỗi dòng -> sang tab Đăng ký khám với bệnh nhân đã chọn.
App.view('patients', async (el, App) => {
  const E = App.esc, DRAFT = 'reception.patient_draft';
  el.innerHTML = `<div class="toolbar">
    <label>Tìm (tên, SĐT đầy đủ, mã BN, CCCD, thẻ BHYT)<input id="q" size="34" placeholder="Nhập rồi Enter" autofocus></label>
    <button class="pri" id="go">${App.icon('search')} Tìm</button>
    <button id="new">${App.icon('user-plus')} Thêm bệnh nhân</button>
    ${App.hasRole('manager') ? `<button class="ghost" id="dups">${App.icon('users')} Quét hồ sơ trùng</button>` : ''}</div>
    <div id="list"></div><div id="detail"></div>`;
  const list = el.querySelector('#list'), detail = el.querySelector('#detail');
  const goRegister = (p) => { sessionStorage.setItem('reception.pick', JSON.stringify({ id: p.id, label: `${p.code} ${p.full_name}` })); App.go('register'); };

  async function search() {
    const rows = await App.api('/api/reception/patients?q=' + encodeURIComponent(el.querySelector('#q').value));
    if (!rows.length) { list.innerHTML = `<div class="card">${App.empty('Không tìm thấy bệnh nhân. Bấm "Thêm bệnh nhân" để tạo hồ sơ mới.', 'users')}</div>`; return; }
    list.innerHTML = `<div class="card"><table><tr><th>Mã</th><th>Họ tên</th><th>Năm sinh</th><th>SĐT</th><th>CCCD</th><th>BHYT</th><th>Dị ứng</th><th></th></tr>${rows.map(p => `<tr data-id="${p.id}" class="clickable">
      <td>${E(p.code)}</td><td>${E(p.full_name)}</td><td>${E(p.dob)}</td><td>${E(p.phone)}</td><td>${E(p.national_id_masked)}</td><td>${E(p.insurance_no)}</td>
      <td class="warn">${p.allergy ? E(p.allergy) : p.has_allergy ? 'Có dị ứng' : ''}</td>
      <td>${App.hasRole('receptionist') || App.hasRole('nurse') || App.hasRole('manager') ? `<button class="btn-icon" data-reg="${p.id}" title="Đăng ký khám" aria-label="Đăng ký khám">${App.icon('clipboard-list')}</button>` : ''}</td></tr>`).join('')}</table></div>`;
    list.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', () => show(tr.dataset.id)));
    list.querySelectorAll('button[data-reg]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation(); const p = rows.find(x => x.id === +b.dataset.reg); goRegister(p);
    }));
    if (rows.length === 1 && el.querySelector('#q').value) show(rows[0].id);
  }

  // Chụp ảnh chân dung bằng webcam; trả về data URL JPEG (≤ 320x240) hoặc null.
  function capture(host) {
    return new Promise((resolve) => {
      host.innerHTML = `<video autoplay playsinline muted width="240"></video>
        <div class="toolbar"><button type="button" class="pri" data-k="snap">${App.icon('check')} Chụp</button><button type="button" class="ghost" data-k="stop">${App.icon('x')} Đóng</button></div>`;
      const v = host.querySelector('video'); let stream;
      const done = (val) => { stream?.getTracks().forEach(t => t.stop()); host.innerHTML = ''; resolve(val); };
      navigator.mediaDevices?.getUserMedia({ video: true }).then((s) => { stream = s; v.srcObject = s; })
        .catch(() => { App.toast('Không mở được webcam (cần cấp quyền camera)', true); done(null); });
      host.querySelector('[data-k=stop]').onclick = () => done(null);
      host.querySelector('[data-k=snap]').onclick = () => {
        if (!v.videoWidth) return;
        const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * v.videoHeight / v.videoWidth);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); done(c.toDataURL('image/jpeg', 0.7));
      };
    });
  }

  async function show(id) {
    const d = await App.api('/api/reception/patients/' + id);
    if (d.merged_into) return show(d.merged_into);
    const p = d.patient, canWrite = ['receptionist', 'nurse', 'manager'].some(r => App.hasRole(r));
    const ph = canWrite ? await App.api(`/api/reception/patients/${id}/photo`).catch(() => ({})) : {};
    const card = await App.api(`/api/reception/patients/${id}/qr`).catch(() => null);   // thẻ bệnh nhân: QR chứa mã BN
    detail.innerHTML = `<div class="card"><div class="toolbar"><h3>${E(p.code)} · ${E(p.full_name)} (${E(d.age)} tuổi)</h3>
      ${canWrite ? `<button class="pri" id="reg">${App.icon('clipboard-list')} Đăng ký khám</button>` : ''}</div>
      <div class="toolbar">${ph.data_url ? `<img src="${E(ph.data_url)}" alt="Ảnh chân dung" width="96">` : ''}
      ${canWrite ? `<button class="ghost" id="cam">${App.icon('user')} ${ph.data_url ? 'Chụp lại ảnh' : 'Chụp ảnh chân dung'}</button>` : ''}
      ${card?.svg ? `<span class="pcard" style="display:inline-flex;gap:8px;align-items:center" title="Thẻ bệnh nhân: QR mã ${E(card.code)}"><span class="pcard-qr" style="display:inline-block;width:96px;height:96px;line-height:0">${card.svg.replace(/width="\d+" height="\d+"/, 'width="96" height="96"')}</span><button class="ghost" id="pcard">${App.icon('printer')} In thẻ</button></span>` : ''}</div><div id="camhost"></div>
      ${(d.alerts || []).map(a => `<span class="tag ${a.level === 'bad' ? 'bad' : a.level === 'warn' ? 'warn' : ''}">${E(a.text)}</span> `).join('')}
      <p>SĐT: ${E(p.phone)} · CCCD: ${E(p.national_id_masked || '—')} ${App.hasRole('manager') && p.has_national_id ? `<button class="ghost" id="reveal">${App.icon('eye')} Xem đầy đủ</button>` : ''}</p>
      <p>Địa chỉ: ${E(p.address)} · Giám hộ: ${E(p.guardian_name)} ${E(p.guardian_phone)}</p>
      <p class="muted">Đồng ý xử lý dữ liệu: ${p.consent_at ? 'v' + E(p.consent_version) + ' (' + E(App.date(p.consent_at)) + ')' : 'chưa có'}</p></div>
      <div class="card"><h3>Thẻ BHYT</h3>${(d.insurance || []).length ? `<table><tr><th>Số thẻ</th><th class="num">Mức hưởng</th><th>Hiệu lực</th><th>Trạng thái</th><th>Tra cứu lúc</th></tr>${d.insurance.map(c => `<tr><td>${E(c.card_no)}</td><td class="num">${E(c.benefit_rate)}%</td><td>${E(c.valid_from)} → ${E(c.valid_to)}</td>
        <td><span class="tag ${c.status === 'valid' ? 'ok' : c.status === 'expiring' ? 'warn' : 'bad'}">${E(c.status)}</span></td><td>${E(App.date(c.verified_at))} (${E(c.verify_mode)})</td></tr>`).join('')}</table>` : App.empty('Chưa có thẻ BHYT', 'id-card')}
      ${canWrite ? `<form id="ins" class="form-grid"><label>Số thẻ (15 ký tự)<input name="card_no" required></label><label>Mức hưởng<select name="benefit_rate"><option>80</option><option>95</option><option>100</option></select></label>
        <label>Từ<input type="date" name="valid_from" required></label><label>Đến<input type="date" name="valid_to" required></label><label>Nơi đăng ký KCB<input name="registered_place"></label>
        <div><button class="pri">${App.icon('plus')} Thêm thẻ</button></div></form>` : ''}</div>
      <div class="card"><h3>Lượt khám gần đây</h3>${(d.visits || []).length ? `<table><tr><th>Mã</th><th>Đăng ký lúc</th><th>Phòng</th><th>Trạng thái</th><th>Lý do</th></tr>${d.visits.map(v => `<tr><td>${E(v.code)}</td><td>${E(App.date(v.registered_at))}</td><td>${E(v.room)}</td><td>${E(v.status)}</td><td>${E(v.reason)}</td></tr>`).join('')}</table>` : App.empty('Chưa có lượt khám', 'clipboard-list')}</div>`;
    detail.querySelector('#reg')?.addEventListener('click', () => goRegister(p));
    detail.querySelector('#pcard')?.addEventListener('click', () => {   // in thẻ: cửa sổ in riêng, chỉ QR + mã + tên
      const w = window.open('', '_blank', 'width=360,height=420'); if (!w) return App.toast('Trình duyệt chặn cửa sổ in', true);
      w.document.write(`<title>Thẻ ${E(p.code)}</title><body style="font-family:sans-serif;text-align:center"><div style="width:140px;margin:8px auto">${card.svg.replace(/width="\d+" height="\d+"/, 'width="140" height="140"')}</div><b>${E(p.code)}</b><div>${E(p.full_name)}</div></body>`);
      w.document.close(); w.focus(); w.print();
    });
    detail.querySelector('#cam')?.addEventListener('click', async () => {
      const img = await capture(detail.querySelector('#camhost')); if (!img) return;
      await App.api(`/api/reception/patients/${id}/photo`, 'PUT', { data_url: img }); App.toast('Đã lưu ảnh'); show(id);
    });
    const ins = detail.querySelector('#ins');
    if (ins) ins.onsubmit = async (e) => { e.preventDefault(); await App.api(`/api/reception/patients/${id}/insurance`, 'POST', App.form(e.target)); App.toast('Đã lưu thẻ'); show(id); };
    detail.querySelector('#reveal')?.addEventListener('click', async () => {
      const reason = prompt('Lý do xem số giấy tờ đầy đủ (sẽ được ghi nhật ký):'); if (!reason) return;
      const r = await App.api(`/api/reception/patients/${id}/national-id`, 'POST', { reason }); alert(r.national_id);
    });
  }

  const loadScan = () => (window.QrScan ? Promise.resolve() : new Promise((ok) => { const s = document.createElement('script'); s.src = '/modules/queue_scan.js'; s.onload = ok; s.onerror = ok; document.body.append(s); }));
  async function form() {
    let photo = null;
    await loadScan();
    detail.innerHTML = `<form class="card" id="pf"><h3>Hồ sơ bệnh nhân mới</h3>
      <div id="scanhost" class="toolbar"></div><div id="scanmsg" class="muted" role="status"></div><input type="hidden" name="id_issued_date"><div class="form-grid">
      <label>Họ tên *<input name="full_name" required></label><label>Năm/ngày sinh *<input name="dob" placeholder="1990 hoặc 1990-05-20" required></label>
      <label>Giới tính *<select name="gender"><option value="female">Nữ</option><option value="male">Nam</option><option value="other">Khác</option></select></label>
      <label>SĐT *<input name="phone" inputmode="tel"></label><label>Địa chỉ<input name="address"></label>
      <label>Loại giấy tờ<select name="id_type"><option value="cccd">CCCD</option><option value="cmnd">CMND</option><option value="passport">Hộ chiếu</option></select></label><label>Số giấy tờ<input name="id_number"></label>
      <label>Dị ứng (bệnh nhân khai)<input name="allergy"></label><label>Người giám hộ (trẻ &lt; 16)<input name="guardian_name"></label><label>SĐT giám hộ<input name="guardian_phone" inputmode="tel"></label><label>Quan hệ<input name="guardian_relation"></label></div>
      <div class="toolbar"><button type="button" class="ghost" id="cam">${App.icon('user')} Chụp ảnh (webcam)</button><span id="phinfo" class="muted"></span></div><div id="camhost"></div>
      <p><label><input type="checkbox" name="consent"> Đã ghi nhận đồng ý xử lý dữ liệu cá nhân *</label> <label><input type="checkbox" name="marketing_consent"> Đồng ý nhận tin tiếp thị</label></p>
      <div class="toolbar"><button class="pri">${App.icon('save')} Lưu hồ sơ</button><button type="button" class="ghost" id="cancel">Bỏ nháp</button><span class="muted">Nháp tự lưu trong phiên làm việc này</span></div></form>`;
    const f = detail.querySelector('#pf');
    // TD-03: quét QR trên CCCD gắn chip (camera hoặc đầu đọc/dán chuỗi) rồi điền form; kiểm tra hợp lệ ở máy chủ
    window.QrScan?.mount(detail.querySelector('#scanhost'), { label: 'Quét QR CCCD (hoặc dán chuỗi QR)', placeholder: 'Số CCCD|CMND cũ|Họ tên|ngày sinh|giới tính|địa chỉ|ngày cấp',
      onText: async (text) => {
        const msg = detail.querySelector('#scanmsg'); msg.className = 'muted';
        const r = await App.raw('/api/reception/cccd/parse', 'POST', { text });
        if (!r.ok) { msg.className = 'warn'; msg.textContent = r.data.error || 'Không đọc được mã'; return; }
        const d = r.data;
        if (!d.ok) { msg.className = 'warn'; msg.textContent = 'QR CCCD không hợp lệ: ' + d.errors.join('; '); return; }
        const fl = d.fields, set = (n, v) => { if (f.elements[n] && v != null) f.elements[n].value = v; };
        set('full_name', fl.full_name); set('dob', fl.dob); set('gender', fl.gender); set('id_type', 'cccd'); set('id_number', fl.id_number); set('address', fl.address); set('id_issued_date', fl.id_issued_date);
        f.dispatchEvent(new Event('input'));
        const notes = [...d.warnings, d.duplicate_warning].filter(Boolean);
        msg.className = notes.length ? 'warn' : 'muted'; msg.textContent = 'Đã điền từ QR CCCD.' + (notes.length ? ' Lưu ý: ' + notes.join('; ') : '');
      } });
    try {   // nháp chỉ giữ trong sessionStorage (mất khi đóng tab), không ghi lên máy chủ
      const dr = JSON.parse(sessionStorage.getItem(DRAFT) || 'null');
      if (dr) for (const [k, v] of Object.entries(dr)) { const i = f.elements[k]; if (i) i.type === 'checkbox' ? (i.checked = !!v) : (i.value = v); }
    } catch { /* nháp hỏng: bỏ qua */ }
    f.addEventListener('input', () => { const b = {}; for (const i of f.elements) if (i.name && i.type !== 'checkbox') b[i.name] = i.value; else if (i.name) b[i.name] = i.checked; sessionStorage.setItem(DRAFT, JSON.stringify(b)); });
    detail.querySelector('#cancel').onclick = () => { sessionStorage.removeItem(DRAFT); detail.innerHTML = ''; };
    detail.querySelector('#cam').onclick = async () => { const img = await capture(detail.querySelector('#camhost')); if (img) { photo = img; detail.querySelector('#phinfo').textContent = 'Đã chụp ảnh'; } };
    f.onsubmit = async (e) => {
      e.preventDefault(); const body = App.form(f);
      let r = await App.api('/api/reception/patients', 'POST', body);
      if (!r.created) {
        const msg = r.duplicates.map(d => `${d.code} ${d.full_name} (${d.reason})`).join('\n');
        if (!confirm('Có thể trùng hồ sơ:\n' + msg + '\n\nBấm OK nếu vẫn là người mới.')) return;
        r = await App.api('/api/reception/patients', 'POST', { ...body, confirm_new: true });
      }
      sessionStorage.removeItem(DRAFT);
      if (photo) await App.api(`/api/reception/patients/${r.id}/photo`, 'PUT', { data_url: photo }).catch(() => App.toast('Chưa lưu được ảnh', true));
      if (r.warnings?.length) App.toast(r.warnings.join('; '), true); else App.toast('Đã tạo ' + r.code);
      show(r.id);
    };
  }

  el.querySelector('#go').onclick = search; el.querySelector('#q').addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
  el.querySelector('#new').onclick = form;
  el.querySelector('#dups')?.addEventListener('click', async () => {
    const rows = await App.api('/api/reception/patients/duplicates');
    detail.innerHTML = `<div class="card"><h3>Hồ sơ nghi trùng</h3>${rows.length ? `<table><tr><th>Hồ sơ A</th><th>Hồ sơ B</th><th>Lý do</th><th></th></tr>${rows.map(x => `<tr><td>${E(x.a.code)} ${E(x.a.full_name)}</td><td>${E(x.b.code)} ${E(x.b.full_name)}</td><td>${E(x.reason)} (${x.score})</td>
      <td><button data-a="${x.a.id}" data-b="${x.b.id}">Gộp (giữ bên trái)</button></td></tr>`).join('')}</table>` : App.empty('Không có hồ sơ nghi trùng', 'check')}</div>`;
    detail.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Gộp hồ sơ? Có thể hoàn tác trong 30 ngày.')) return;
      const reason = prompt('Lý do gộp hồ sơ (bắt buộc):'); if (!reason) return;
      // cả hai hồ sơ đã có bệnh án: cần bác sĩ khác xác nhận trước (POST /patients/merge/approve)
      await App.api('/api/reception/patients/merge', 'POST', { primary_id: +b.dataset.a, secondary_id: +b.dataset.b, reason }); App.toast('Đã gộp'); show(b.dataset.a);
    }));
  });
  search();
});
