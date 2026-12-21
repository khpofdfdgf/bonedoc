App.view('adm_integrations', async (el, App) => {
  const e = App.esc, I = App.icon;
  const TABS = [['bhyt', 'Thẻ BHYT'], ['lis', 'Máy xét nghiệm'], ['api', 'API và Webhook'], ['lang', 'Ngôn ngữ']];
  let tab = 'bhyt';
  const MOCK = '<p class="muted">Chế độ giả lập (mock): chưa kết nối bên ngoài. Dùng thật cần đăng ký với nhà cung cấp/cơ quan.</p>';
  const stTag = (s) => ({ accepted: 'ok', valid: 'ok', matched: 'ok', approved: 'ok', 'mock-sent': 'ok', rejected: 'bad', expired: 'bad', invalid_format: 'bad', error: 'bad', failed: 'bad', mismatch: 'bad' }[s] || 'warn');
  const tag = (s) => `<span class="tag ${stTag(s)}">${e(s)}</span>`;
  const once = (title, label, value) => `<div class="card"><h3>${e(title)}</h3><p>${e(label)}</p><p><code>${e(value)}</code></p><p class="muted">Chỉ hiện một lần. Hãy sao chép và lưu ngay.</p></div>`;

  const shell = () => {
    el.innerHTML = `<div class="tabs">${TABS.map(([k, l]) => `<button class="${k === tab ? 'pri' : 'ghost'}" data-t="${k}">${e(l)}</button>`).join('')}</div><div id="body"></div>`;
    el.querySelector('.tabs').addEventListener('click', (ev) => { const k = ev.target.closest('button[data-t]')?.dataset.t; if (k) { tab = k; shell(); draw(); } });
  };
  const body = () => el.querySelector('#body');
  const draw = () => ({ bhyt, lis, api, lang }[tab])(body());

  // ---------- BHYT
  const can = (...rs) => { const u = App.user?.roles; const l = Array.isArray(u) ? u : String(u || '').split(','); return rs.some(x => l.includes(x)); };
  async function bhyt(box) {
    if (!can('cashier', 'receptionist', 'manager', 'accountant')) { box.innerHTML = MOCK + '<div class="card">' + I('lock') + ' Tra cứu thẻ và hồ sơ giám định BHYT chứa dữ liệu khám bệnh, dành cho thu ngân, kế toán, quản lý, tiếp tân. Cấu hình phần này không thuộc vai trò quản trị; hãy dùng tài khoản có vai trò phù hợp.</div>'; return; }
    const d = await App.api('/api/adm/bhyt/claims').catch(() => ({ claims: [], stats: { total: 0, rejected: 0, accepted: 0, reject_rate: 0 } }));
    box.innerHTML = `${MOCK}
      <div class="card"><h3>Kiểm tra thẻ BHYT</h3><form id="cf" class="form-grid"><label>Mã thẻ (15 ký tự)<input name="card_no" required maxlength="20"></label>
        <label>Họ tên (đối chiếu)<input name="full_name"></label><label>Ngày sinh<input name="dob" type="date"></label>
        <div><button class="pri">${I('search')} Kiểm tra</button></div></form><div id="cres"></div></div>
      <div class="stats"><div class="stat"><div class="label">Hồ sơ giám định</div><div class="value">${d.stats.total}</div></div>
        <div class="stat"><div class="label">Được chấp nhận</div><div class="value">${d.stats.accepted}</div></div>
        <div class="stat"><div class="label">Bị từ chối</div><div class="value">${d.stats.rejected}</div></div>
        <div class="stat"><div class="label">Tỷ lệ lỗi (%)</div><div class="value">${d.stats.reject_rate}</div></div></div>
      <div class="card"><h3>Hồ sơ giám định (bảng kê XML)</h3>
        <form id="bf" class="toolbar"><input name="visit_id" type="number" placeholder="Mã lượt khám (số)" required><button class="pri">${I('file-medical')} Dựng hồ sơ</button></form>
        <div id="errs"></div>
        ${d.claims.length ? `<table><tr><th>Lượt khám</th><th>Bệnh nhân</th><th>Trạng thái</th><th class="num">Tổng chi</th><th>Lý do từ chối / lỗi</th><th></th></tr>${d.claims.map(c => `<tr data-id="${c.id}">
          <td>${e(c.visit_code)}</td><td>${e(c.patient_code)}</td><td>${tag(c.status)}</td><td class="num">${App.money ? App.money(c.total) : e(c.total)}</td>
          <td>${e(c.reject_reason || '')}${c.errors.length ? `<span class="tag warn">${c.errors.length} lỗi lược đồ</span>` : ''}</td>
          <td><div class="toolbar">${c.status === 'draft' ? `<button class="ghost" data-a="submit">${I('upload')} Gửi</button>` : ''}${c.status === 'rejected' ? `<button class="ghost" data-a="resubmit">${I('refresh')} Gửi lại</button>` : ''}
          <button class="ghost" data-a="xml">${I('download')} XML</button></div></td></tr>`).join('')}</table>` : App.empty('Chưa có hồ sơ giám định', 'file-medical')}</div>`;
    box.querySelector('#cf').onsubmit = async (ev) => {
      ev.preventDefault(); const r = await App.api('/api/adm/bhyt/check-card', 'POST', App.form(ev.target));
      box.querySelector('#cres').innerHTML = `<p>${tag(r.status)} ${e(r.message || '')}</p>${r.benefit_pct != null ? `<p>Mức hưởng ${e(r.benefit_level)}: <b>${e(r.benefit_pct)}%</b>. Mã đối tượng ${e(r.object_code)}, tỉnh ${e(r.province_code)}.</p>` : ''}
        ${r.valid_to ? `<p>Hạn thẻ: ${e(r.valid_from || '')} đến ${e(r.valid_to)}</p>` : ''}
        ${r.history?.length ? `<table><tr><th>Lượt khám 5 năm</th><th>Ngày</th><th>Lý do</th></tr>${r.history.map(h => `<tr><td>${e(h.code)}</td><td>${e(h.date)}</td><td>${e(h.reason || '')}</td></tr>`).join('')}</table>` : ''}
        <p class="muted">${e(r.note || '')}</p>`;
    };
    const showErr = (errs) => { box.querySelector('#errs').innerHTML = errs?.length ? `<table><tr><th>Phần</th><th>Dòng</th><th>Trường</th><th>Lỗi</th></tr>${errs.map(x => `<tr><td>${e(x.section)}</td><td>${e(x.row ?? '')}</td><td>${e(x.field)}</td><td>${e(x.message)}</td></tr>`).join('')}</table>` : ''; };
    box.querySelector('#bf').onsubmit = async (ev) => { ev.preventDefault(); const r = await App.api('/api/adm/bhyt/claims/build', 'POST', { visit_id: Number(App.form(ev.target).visit_id) }); App.toast(r.ok ? 'Đã dựng hồ sơ' : 'Hồ sơ còn lỗi', !r.ok); if (r.ok) bhyt(box); else showErr(r.errors); };
    box.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', async (ev) => {
      const a = ev.target.closest('button[data-a]')?.dataset.a; if (!a) return; const id = tr.dataset.id;
      if (a === 'xml') return window.open(`/api/adm/bhyt/claims/${id}/xml`, '_blank');
      try { const r = await App.api(`/api/adm/bhyt/claims/${id}/${a}`, 'POST'); App.toast(r.status === 'accepted' ? 'Cổng giả lập chấp nhận' : 'Bị từ chối: ' + r.reject_reason, r.status !== 'accepted'); bhyt(box); }
      catch (x) { App.toast(x.message || 'Lỗi', true); }
    }));
  }

  // ---------- LIS
  async function lis(box) {
    const [devs, msgs, alerts] = await Promise.all([App.api('/api/adm/lis/devices'), App.api('/api/adm/lis/messages'), App.api('/api/adm/lis/alerts?open=1')]);
    box.innerHTML = `${MOCK}<p class="muted">Kết nối RS232/TCP thật và PACS/DICOM cần thiết bị và đăng ký; chưa làm. Máy gửi HL7/ASTM qua bộ chuyển đổi tới /api/adm/lis/ingest.</p>
      ${alerts.length ? `<div class="card"><h3>Cảnh báo chưa xử lý</h3>${alerts.map(a => `<p data-al="${a.id}"><span class="tag ${a.kind === 'critical' ? 'bad' : 'warn'}">${e(a.kind)}</span> ${e(a.message)} <button class="ghost" data-ack="${a.id}">${I('check')} Đã xử lý</button></p>`).join('')}</div>` : ''}
      <div class="card"><h3>Máy xét nghiệm</h3><form id="df" class="form-grid"><label>Tên máy<input name="name" required></label>
        <label>Giao thức<select name="protocol"><option value="hl7">HL7 v2</option><option value="astm">ASTM</option></select></label>
        <div><button class="pri">${I('plus')} Thêm máy</button></div></form><div id="newkey"></div>
        ${devs.length ? `<table><tr><th>Máy</th><th>Giao thức</th><th>Khóa</th><th>Lần cuối thấy</th><th></th></tr>${devs.map(x => `<tr data-id="${x.id}"><td>${e(x.name)}</td><td>${e(x.protocol)}</td><td><code>${e(x.key_prefix)}…</code></td>
          <td>${e(x.last_seen || 'chưa kết nối')}</td><td><button class="ghost" data-a="hb">${I('refresh')} Kiểm tra kết nối</button></td></tr>`).join('')}</table>` : App.empty('Chưa có máy', 'flask')}</div>
      <div class="card"><h3>Kết quả nhận từ máy (chờ duyệt)</h3>${msgs.length ? `<table><tr><th>#</th><th>Máy</th><th>Hướng</th><th>Mẫu</th><th>Trạng thái</th><th>Nhận lúc</th><th></th></tr>${msgs.map(m => `<tr data-m="${m.id}"><td>${m.id}</td><td>${e(m.device_name)}</td><td>${e(m.direction)}</td><td>${e(m.sample_code || '')}</td><td>${tag(m.status)}</td><td>${e(m.created_at)}</td>
        <td><button class="ghost" data-a="view">${I('eye')} Xem</button>${m.status === 'matched' ? ` <button class="pri" data-a="approve">${I('check')} Duyệt</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có thông điệp', 'flask')}<div id="mview"></div>
        <p class="muted">Kết quả từ máy luôn chờ kỹ thuật viên duyệt; thiết bị không tự duyệt. Mẫu gắn bằng mã vạch, không nhập tay.</p></div>`;
    box.querySelector('#df').onsubmit = async (ev) => { ev.preventDefault(); const r = await App.api('/api/adm/lis/devices', 'POST', App.form(ev.target)); await lis(box); box.querySelector('#newkey').innerHTML = once('Khóa thiết bị mới', 'Header X-Device-Key:', r.key); };
    box.querySelectorAll('[data-ack]').forEach(b => b.addEventListener('click', async () => { await App.api(`/api/adm/lis/alerts/${b.dataset.ack}/ack`, 'POST'); lis(box); }));
    box.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', async (ev) => {
      if (!ev.target.closest('[data-a="hb"]')) return; const r = await App.api(`/api/adm/lis/devices/${tr.dataset.id}/heartbeat-check`, 'POST');
      App.toast(r.offline ? `Máy mất kết nối (ngưỡng ${r.threshold_minutes} phút)` : 'Máy đang kết nối', r.offline); lis(box);
    }));
    box.querySelectorAll('tr[data-m]').forEach(tr => tr.addEventListener('click', async (ev) => {
      const a = ev.target.closest('button[data-a]')?.dataset.a; if (!a) return; const id = tr.dataset.m;
      if (a === 'approve') { try { const r = await App.api(`/api/adm/lis/messages/${id}/approve`, 'POST'); App.toast(r.note); lis(box); } catch (x) { App.toast(x.message || 'Lỗi', true); } return; }
      const m = await App.api('/api/adm/lis/messages/' + id);
      box.querySelector('#mview').innerHTML = `<table><tr><th>Chỉ số</th><th>Giá trị</th><th>Đơn vị</th><th>Tham chiếu</th><th>Cờ</th></tr>${(m.results || []).map(x => `<tr><td>${e(x.name || x.device_code)}</td>
        <td style="${x.abnormal ? 'font-weight:700;color:var(--bad, var(--danger))' : ''}">${e(x.value)}</td><td>${e(x.unit || '')}</td><td>${e(x.ref_low ?? '')} - ${e(x.ref_high ?? '')}</td><td>${x.critical ? '<span class="tag bad">Nguy kịch</span>' : x.abnormal ? `<span class="tag warn">${e(x.flag)}</span>` : '<span class="tag ok">N</span>'}</td></tr>`).join('')}</table>`;
    }));
  }

  // ---------- API + webhook
  async function api(box) {
    let keys, hooks, info, dels;
    try { [keys, hooks, info, dels] = await Promise.all([App.api('/api/adm/api-keys'), App.api('/api/adm/webhooks'), App.api('/api/adm/api-scopes'), App.api('/api/adm/webhooks/deliveries')]); }
    catch (x) { box.innerHTML = `<div class="card"><p>${App.icon('lock')} ${e(x.message || 'Gói thuê bao chưa có tính năng API.')}</p></div>`; return; }
    const checks = (name, list) => Object.entries(list).map(([k, l]) => `<label style="display:flex;flex-direction:row;align-items:center;gap:6px"><input type="checkbox" style="width:auto" name="${name}" value="${e(k)}"> ${e(k)} <span class="muted">${e(l || '')}</span></label>`).join('');
    box.innerHTML = `<p class="muted">Tài liệu: <a href="/api/open/v1/openapi.json" target="_blank">/api/open/v1/openapi.json</a>. Xác thực Authorization: Bearer ck_...</p>
      <div class="card"><h3>Khóa API</h3><form id="kf" class="form-grid"><label>Tên (đối tác)<input name="name" required></label><label>Giới hạn/phút<input name="rate_limit" type="number" value="60" min="1"></label>
        <label>Hết hạn<input name="expires_at" type="date"></label><fieldset style="grid-column:1/-1"><legend>Phạm vi quyền</legend>${checks('scope', info.scopes)}</fieldset><div><button class="pri">${I('key')} Tạo khóa</button></div></form><div id="newkey"></div>
        ${keys.length ? `<table><tr><th>Tên</th><th>Tiền tố</th><th>Phạm vi</th><th class="num">Hạn mức</th><th>Lần dùng cuối</th><th>Trạng thái</th><th></th></tr>${keys.map(k => `<tr data-id="${k.id}"><td>${e(k.name)}</td><td><code>${e(k.prefix)}…</code></td><td>${k.scopes.map(s => `<span class="tag">${e(s)}</span>`).join(' ')}</td>
          <td class="num">${k.rate_limit}</td><td>${e(k.last_used_at || '')}</td><td>${k.revoked_at ? '<span class="tag bad">Đã thu hồi</span>' : '<span class="tag ok">Hiệu lực</span>'}</td>
          <td>${k.revoked_at ? '' : `<button class="danger" data-a="revoke">${I('x')} Thu hồi</button>`}</td></tr>`).join('')}</table>` : App.empty('Chưa có khóa', 'key')}</div>
      <div class="card"><h3>Webhook</h3><form id="wf" class="form-grid"><label>URL nhận<input name="url" type="url" required placeholder="https://"></label>
        <fieldset style="grid-column:1/-1"><legend>Sự kiện</legend>${checks('event', Object.fromEntries(info.events.map(x => [x, ''])))}</fieldset><div><button class="pri">${I('plus')} Thêm webhook</button> <button type="button" class="ghost" id="disp">${I('upload')} Gửi hàng đợi (mock)</button></div></form><div id="newsec"></div>
        ${hooks.length ? `<table><tr><th>URL</th><th>Sự kiện</th><th>Trạng thái</th></tr>${hooks.map(h => `<tr><td>${e(h.url)}</td><td>${h.events.map(s => `<span class="tag">${e(s)}</span>`).join(' ')}</td><td>${h.active ? '<span class="tag ok">Bật</span>' : '<span class="tag warn">Tắt</span>'}</td></tr>`).join('')}</table>` : App.empty('Chưa có webhook', 'link')}
        ${dels.length ? `<h3>Lượt gửi gần đây</h3><table><tr><th>#</th><th>Sự kiện</th><th>Trạng thái</th><th class="num">Lần thử</th><th>Lỗi</th></tr>${dels.slice(0, 20).map(x => `<tr><td>${x.id}</td><td>${e(x.event)}</td><td>${tag(x.status)}</td><td class="num">${x.attempts}</td><td>${e(x.last_error || '')}</td></tr>`).join('')}</table>` : ''}</div>`;
    const picked = (f, n) => [...f.querySelectorAll(`input[name=${n}]:checked`)].map(i => i.value);
    box.querySelector('#kf').onsubmit = async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target); o.scopes = picked(ev.target, 'scope'); delete o.scope; o.rate_limit = Number(o.rate_limit) || 60; if (!o.expires_at) delete o.expires_at;
      const r = await App.api('/api/adm/api-keys', 'POST', o); await api(box); box.querySelector('#newkey').innerHTML = once('Khóa API mới', 'Dùng làm Bearer token:', r.key);
    };
    box.querySelector('#wf').onsubmit = async (ev) => {
      ev.preventDefault(); const o = { url: App.form(ev.target).url, events: picked(ev.target, 'event') };
      const r = await App.api('/api/adm/webhooks', 'POST', o); await api(box); box.querySelector('#newsec').innerHTML = once('Secret webhook', 'Ký HMAC-SHA256 header X-Clinic-Signature:', r.secret);
    };
    box.querySelector('#disp').onclick = async () => { const r = await App.api('/api/adm/webhooks/dispatch', 'POST'); App.toast(`Đã gửi ${r.sent}, thử lại ${r.retry}, lỗi ${r.failed} (mock)`); api(box); };
    box.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', async (ev) => {
      if (!ev.target.closest('[data-a="revoke"]') || !confirm('Thu hồi khóa này? Có hiệu lực ngay.')) return;
      await App.api(`/api/adm/api-keys/${tr.dataset.id}/revoke`, 'POST'); App.toast('Đã thu hồi'); api(box);
    }));
  }

  // ---------- Ngôn ngữ
  async function lang(box, code = 'en') {
    const rows = await App.api('/api/adm/i18n/' + code);
    box.innerHTML = `<div class="card"><h3>Từ điển giao diện</h3><div class="toolbar"><label>Ngôn ngữ <select id="lg"><option value="en">English (en)</option><option value="vi">Tiếng Việt (vi)</option></select></label>
      <button class="ghost" id="csv">${I('upload')} Nhập CSV</button><input id="csvf" type="file" accept=".csv,text/csv" hidden><button class="pri" id="sv">${I('save')} Lưu thay đổi</button></div>
      <p class="muted">Định dạng ngày dd/MM/yyyy, số kiểu Việt Nam (1.234.567,89), tiền VND. Đổi ngôn ngữ giao diện cần hỗ trợ ở khung chính (public/core.js). Hiện chỉ lưu từ điển.</p>
      ${rows.length ? `<table><tr><th>Khóa</th><th>Mặc định</th><th>Bản dịch ghi đè</th></tr>${rows.map(x => `<tr data-k="${e(x.key)}"><td><code>${e(x.key)}</code></td><td>${e(x.default || '')}</td><td><input value="${e(x.override ?? '')}" placeholder="${e(x.default || '')}"></td></tr>`).join('')}</table>` : App.empty('Chưa có mục nào. Nhập CSV (cột key,text).', 'info')}</div>`;
    const sel = box.querySelector('#lg'); sel.value = code; sel.onchange = () => lang(box, sel.value);
    box.querySelector('#sv').onclick = async () => {
      const entries = {}; box.querySelectorAll('tr[data-k]').forEach(tr => { const v = tr.querySelector('input').value; if (v !== (rows.find(x => x.key === tr.dataset.k).override ?? '')) entries[tr.dataset.k] = v; });
      const r = await App.api('/api/adm/i18n/' + code, 'PUT', { entries }); App.toast(`Đã lưu ${r.count} mục`); lang(box, code);
    };
    box.querySelector('#csv').onclick = () => box.querySelector('#csvf').click();
    box.querySelector('#csvf').onchange = async (ev) => { const f = ev.target.files[0]; if (!f) return; const r = await App.api('/api/adm/i18n/' + code, 'PUT', { csv: await f.text() }); App.toast(`Đã nhập ${r.count} mục`); lang(box, code); };
  }

  shell(); draw();
});
