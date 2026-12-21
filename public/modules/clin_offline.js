// Tab "Ngoại tuyến & đồng bộ" (KB-30): tải gói bệnh án đang mở về máy tính bảng, nhập sinh hiệu/bệnh án nháp khi mất mạng, đồng bộ khi có mạng,
// xung đột thì người dùng chọn bản giữ. Dữ liệu cục bộ mã hóa AES-GCM (khóa chỉ nằm trong sessionStorage của tab) và bị xóa sau khi đồng bộ hoặc khi đăng xuất.
// Giới hạn: trang chỉ chạy offline nếu đã được tải trước (chưa có service worker/PWA cache vì cần sửa khung ứng dụng).
App.view('clin_offline', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const $ = (s, r = el) => r.querySelector(s);
  const $$ = (s, r = el) => [...r.querySelectorAll(s)];
  const KEY = 'clin_off_key', STORE = 'clin_off_data:' + (App.user?.id ?? '0');
  const b64 = (u8) => btoa(String.fromCharCode(...u8)), unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function key() {
    let raw = sessionStorage.getItem(KEY);
    if (!raw) { raw = b64(crypto.getRandomValues(new Uint8Array(32))); sessionStorage.setItem(KEY, raw); }
    return crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  async function save(state) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(JSON.stringify(state))));
    localStorage.setItem(STORE, JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
  }
  async function loadState() {
    const s = localStorage.getItem(STORE); if (!s) return { pack: [], ops: [], conflicts: [] };
    try { const o = JSON.parse(s); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await key(), unb64(o.ct)))); }
    catch { localStorage.removeItem(STORE); return { pack: [], ops: [], conflicts: [] }; }   // khóa phiên khác (đã đăng xuất/đóng tab): không đọc được thì xóa
  }
  const wipe = () => { localStorage.removeItem(STORE); sessionStorage.removeItem(KEY); };
  // Đăng xuất: xóa dữ liệu cục bộ (bắt sự kiện bấm nút đăng xuất của khung).
  if (!window.__clinOffLogoutHook) { window.__clinOffLogoutHook = true; document.addEventListener('click', (e) => { if (e.target.closest?.('[data-logout], #logout, .logout')) { Object.keys(localStorage).filter(k => k.startsWith('clin_off_data:')).forEach(k => localStorage.removeItem(k)); sessionStorage.removeItem(KEY); } }, true); }

  let S = await loadState();
  const uid = () => 'op-' + Date.now().toString(36) + '-' + b64(crypto.getRandomValues(new Uint8Array(6))).replace(/[^A-Za-z0-9]/g, 'x');

  async function render(msg) {
    const online = navigator.onLine;
    el.innerHTML = `<div class="toolbar"><span class="tag ${online ? 'ok' : 'warn'}">${online ? 'Có mạng' : 'Đang ngoại tuyến'}</span>
      <button id="dl" ${online ? '' : 'disabled'}>${App.icon('download', 14)} Tải gói bệnh án đang mở</button><button id="sync" class="pri" ${online && (S.ops.length) ? '' : 'disabled'}>${App.icon('refresh', 14)} Đồng bộ (${S.ops.length})</button>
      <button id="wipe" class="ghost">${App.icon('trash', 14)} Xóa dữ liệu cục bộ</button></div>${msg ? `<div class="card">${msg}</div>` : ''}
      ${S.conflicts.length ? `<div class="card warn"><h3>${App.icon('alert-triangle')} Xung đột cần chọn bản giữ</h3>${S.conflicts.map(c => `<div class="card"><b>${E(c.title)}</b> - trường: ${E(c.fields.join(', '))}
        <div class="grid"><div><div class="muted">Bản máy chủ (người khác vừa sửa)</div><pre>${E(JSON.stringify(c.server, null, 1))}</pre></div><div><div class="muted">Bản ngoại tuyến của bạn</div><pre>${E(JSON.stringify(c.data, null, 1))}</pre></div></div>
        <div class="toolbar"><button data-keep="server" data-c="${E(c.client_id)}">Giữ bản máy chủ</button><button class="pri" data-keep="local" data-c="${E(c.client_id)}">Giữ bản của tôi</button></div></div>`).join('')}</div>` : ''}
      <div class="card"><h3>${App.icon('clipboard-list')} Bệnh án đã tải (${S.pack.length})</h3>${S.pack.length ? `<div class="table-wrap"><table><thead><tr><th>Bệnh nhân</th><th>Lượt khám</th><th>Sinh hiệu</th><th></th></tr></thead><tbody>${S.pack.map((p, i) => `<tr><td><b>${E(p.patient.full_name)}</b>${p.patient.allergy ? ` <span class="tag bad">Dị ứng: ${E(p.patient.allergy)}</span>` : ''}</td><td>${E(p.visit_code)}</td>
        <td>${E(['temp', 'pulse', 'bp_sys', 'spo2'].filter(k => p.vitals[k] != null).map(k => `${k}=${p.vitals[k]}`).join(' ') || '—')}</td><td><button data-edit="${i}">${App.icon('edit', 14)} Nhập liệu</button></td></tr>`).join('')}</tbody></table></div>`
        : App.empty('Chưa có gói. Khi còn mạng, bấm "Tải gói bệnh án đang mở" (chỉ gồm bệnh án đã mở).', 'inbox')}</div>
      <div class="card"><h3>Chờ đồng bộ (${S.ops.length})</h3>${S.ops.length ? `<ul>${S.ops.map(o => `<li>${E(o.title)}: ${E(Object.keys(o.data).join(', '))} <span class="muted">${E(o.client_at.slice(11, 16))}</span></li>`).join('')}</ul>` : '<p class="muted">Không có thay đổi chờ gửi.</p>'}</div><div id="ed"></div>`;
    $('#dl').addEventListener('click', async () => { const r = await App.api(`${A}/offline/pack`); S.pack = r.items; await save(S); render(`Đã tải ${r.items.length} bệnh án.`); });
    $('#wipe').addEventListener('click', async () => { if (S.ops.length && !confirm('Còn thay đổi chưa đồng bộ sẽ mất. Xóa?')) return; wipe(); S = { pack: [], ops: [], conflicts: [] }; render('Đã xóa dữ liệu cục bộ.'); });
    $('#sync').addEventListener('click', doSync);
    $$('[data-edit]').forEach(b => b.addEventListener('click', () => edit(Number(b.dataset.edit))));
    $$('[data-keep]').forEach(b => b.addEventListener('click', async () => {
      const c = S.conflicts.find(x => x.client_id === b.dataset.c);
      const r = await App.api(`${A}/sync/resolve`, 'POST', { client_id: c.client_id, keep: b.dataset.keep });
      S.conflicts = S.conflicts.filter(x => x !== c); await save(S); render(r.ok ? 'Đã xử lý xung đột.' : `Chưa áp dụng được: ${E(r.status)}`);
    }));
  }
  function edit(i) {
    const p = S.pack[i];
    $('#ed').innerHTML = `<form id="ef" class="card"><h3>${E(p.patient.full_name)}</h3><div class="form-grid">${[['temp', 'Nhiệt độ (°C)'], ['pulse', 'Mạch'], ['bp_sys', 'HA tâm thu'], ['bp_dia', 'HA tâm trương'], ['spo2', 'SpO2 (%)'], ['weight', 'Cân nặng (kg)']].map(([k, l]) => `<label>${l}<input name="v_${k}" inputmode="decimal" value="${E(p.vitals[k] ?? '')}"></label>`).join('')}</div>
      ${p.can_edit_draft ? `<div class="form-grid" style="grid-template-columns:1fr 1fr"><label>Bệnh sử<textarea name="d_history" rows="3">${E(p.draft.history)}</textarea></label><label>Khám lâm sàng<textarea name="d_exam" rows="3">${E(p.draft.exam)}</textarea></label></div>` : ''}
      <div class="toolbar"><button class="pri">${App.icon('save')} Lưu cục bộ</button></div></form>`;
    $('#ef').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = App.form(ev.target), at = new Date().toISOString();
      const vit = {}; for (const k of ['temp', 'pulse', 'bp_sys', 'bp_dia', 'spo2', 'weight']) { const v = f['v_' + k]; if (v !== '' && v != null && String(v) !== String(p.vitals[k] ?? '')) vit[k] = Number(String(v).replace(',', '.')); }
      const dr = {}; for (const k of ['history', 'exam']) if (f['d_' + k] != null && f['d_' + k] !== (p.draft[k] ?? '')) dr[k] = f['d_' + k];
      if (Object.keys(vit).length) S.ops.push({ client_id: uid(), type: 'vitals', encounter_id: p.encounter_id, base_rev: p.base_rev, data: vit, client_at: at, title: `${p.patient.full_name} - sinh hiệu` });
      if (Object.keys(dr).length) S.ops.push({ client_id: uid(), type: 'draft', encounter_id: p.encounter_id, base_rev: p.base_rev, data: dr, client_at: at, title: `${p.patient.full_name} - bệnh án nháp` });
      await save(S); render('Đã lưu cục bộ, chờ đồng bộ.');
    });
  }
  async function doSync() {
    const sent = S.ops.slice();
    const r = await App.api(`${A}/sync`, 'POST', { ops: sent.map(({ title, ...o }) => o) });
    const by = Object.fromEntries(r.results.map(x => [x.client_id, x]));
    const keep = [], notes = [];
    for (const o of sent) {
      const x = by[o.client_id];
      if (!x) { keep.push(o); continue; }
      if (x.status === 'applied') continue;
      if (x.status === 'conflict') { S.conflicts.push({ client_id: o.client_id, title: o.title, fields: x.fields, server: x.server, data: o.data }); continue; }
      if (x.status === 'needs_review') { o.data = { ...o.data, confirm: true }; keep.push(o); notes.push(`${E(o.title)}: chỉ số bất thường (${E((x.issues || []).join('; '))}). Bấm đồng bộ lại để xác nhận.`); continue; }
      notes.push(`${E(o.title)}: ${E(x.error || x.status)}`);   // lỗi vĩnh viễn (bệnh án khóa, không đủ quyền): báo người dùng, bỏ khỏi hàng chờ
    }
    S.ops = keep;
    if (!S.ops.length && !S.conflicts.length) { S.pack = []; wipe(); notes.push('Đã đồng bộ đủ, dữ liệu cục bộ đã được xóa.'); } else await save(S);
    render(notes.join('<br>') || 'Đã đồng bộ.');
  }
  window.addEventListener('online', () => { if (el.isConnected) render('Đã có mạng trở lại.'); });
  window.addEventListener('offline', () => { if (el.isConnected) render('Mất mạng: thay đổi được lưu cục bộ.'); });
  render();
});
