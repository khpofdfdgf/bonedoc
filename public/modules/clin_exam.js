// Tab "Khám bệnh": hàng chờ bên trái, phiếu khám bên phải (sinh hiệu, bệnh sử, khám theo hệ cơ quan, mẫu chuyên khoa,
// chẩn đoán ICD-10, chỉ định, đơn thuốc, hẹn tái khám, đính kèm). Cảnh báo dị ứng/tương tác hiển thị nổi bật.
App.view('clin_exam', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const $ = (s, r = el) => r.querySelector(s);
  const $$ = (s, r = el) => [...r.querySelectorAll(s)];
  const DISP = { '': '— chọn —', discharge: 'Cho về', followup: 'Hẹn tái khám', refer: 'Chuyển tuyến', admit: 'Nhập viện' };
  const GENDER = { male: 'Nam', female: 'Nữ', other: 'Khác', M: 'Nam', F: 'Nữ' };
  const VITALS = [['temp', 'Nhiệt độ (°C)'], ['pulse', 'Mạch (lần/phút)'], ['bp_sys', 'HA tâm thu (mmHg)'], ['bp_dia', 'HA tâm trương (mmHg)'], ['resp', 'Nhịp thở (lần/phút)'],
    ['spo2', 'SpO₂ (%)'], ['weight', 'Cân nặng (kg)'], ['height', 'Chiều cao (cm)'], ['glucose', 'Đường huyết (mmol/L)']];
  const vitalBad = (k, v) => v !== '' && v != null && ({ temp: v >= 37.5 || v < 35.5, pulse: v > 100 || v < 50, bp_sys: v >= 140, bp_dia: v >= 90, spo2: v < 94 }[k] || false);
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const ageText = (m) => m == null ? '' : m < 36 ? `${m} tháng` : `${Math.floor(m / 12)} tuổi`;

  el.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start">
    <aside id="qside" style="flex:0 0 290px;max-width:100%"></aside><section id="ws" style="flex:1 1 620px;min-width:0"></section></div>`;
  const qside = $('#qside'), ws = $('#ws');

  let activeId = null, S = null, timers = [];
  const alive = () => el.isConnected;
  const clearTimers = () => { timers.forEach(clearInterval); timers = []; };
  const every = (fn, ms) => { const t = setInterval(() => { if (!alive()) { clearInterval(t); return; } fn(); }, ms); timers.push(t); };

  // ---------------------------------------------------------------- Hàng chờ
  async function loadQueue() {
    const rows = await App.api(`${A}/queue`);
    loadQueue.rows = rows;
    if (!qside.isConnected) return;
    qside.innerHTML = `<div class="card"><div class="toolbar"><h3 style="margin:0">${App.icon('list-ordered')} Hàng chờ khám <span class="tag">${rows.length}</span></h3>
      <span class="grow"></span><button class="btn-icon ghost" id="qr" title="Làm mới hàng chờ" aria-label="Làm mới hàng chờ">${App.icon('refresh')}</button></div>
      ${rows.length ? `<div style="display:flex;flex-direction:column;gap:6px">${rows.map(v => `
        <button class="ghost" data-v="${E(v.id)}" style="height:auto;padding:8px 10px;justify-content:space-between;white-space:normal;text-align:left;border:1px solid var(--border-soft);${v.encounter_id && v.encounter_id === activeId ? 'background:var(--brand-soft);' : ''}">
          <span><b>#${E(v.queue_no)} ${E(v.full_name)}</b><br><span class="muted">${E(ageText(v.age_months ?? null) || v.dob || '')} ${E(GENDER[v.gender] || '')} · ${E(v.reason || 'Chưa ghi lý do')}</span></span>
          <span style="display:flex;flex-direction:column;gap:3px;align-items:flex-end">${v.status === 'examining' ? '<span class="tag ok">đang khám</span>' : ''}${v.priority ? '<span class="tag warn">ưu tiên</span>' : ''}${v.has_allergy ? '<span class="tag bad">dị ứng</span>' : ''}</span>
        </button>`).join('')}</div>` : App.empty('Không có bệnh nhân chờ khám', 'users')}</div>`;
    $('#qr', qside).addEventListener('click', loadQueue);
    $$('button[data-v]', qside).forEach(b => b.addEventListener('click', async () => {
      const r = await App.api(`${A}/visits/${b.dataset.v}/start`, 'POST'); await openEncounter(r.encounter_id); loadQueue();
    }));
  }
  if (!ws.innerHTML) ws.innerHTML = `<div class="card">${App.empty('Chọn bệnh nhân ở hàng chờ để bắt đầu khám', 'stethoscope')}</div>`;

  // ---------------------------------------------------------------- Phiếu khám
  const cache = {};
  async function lists() {
    cache.sys ??= await App.api(`${A}/exam-systems`);
    cache.tpls ??= await App.api(`${A}/enc-templates`);
    cache.advice ??= await App.api(`${A}/advice`);
    cache.rxTpls = await App.api(`${A}/templates`);
  }

  async function openEncounter(id) {
    clearTimers(); activeId = id;
    await lists();
    const d = await App.api(`${A}/encounters/${id}`);
    const e = d.encounter;
    S = { id, d, lock: d.locked, exam: { ...(e.exam_json || {}) }, form: { ...(e.form_data || {}) }, tpl: e.form_template, dx: { icd: e.dx_primary_icd || '', text: e.dx_primary_text || '' },
      sec: [...(e.dx_secondary || [])], rx: [], dirty: false, warnings: [] };
    render();
    if (!S.lock) {
      every(() => { if (S.dirty) saveAll(true); }, 30000);   // tự lưu nháp mỗi 30 giây
      every(loadQueue, 60000);
      restoreDraft();
    }
  }

  const draftKey = () => `clin.draft.${S.id}`;
  const basicVals = () => { const f = $('#bf'); return f ? App.form(f) : {}; };
  function stash() {
    if (S.lock) return;
    S.dirty = true;
    try { localStorage.setItem(draftKey(), JSON.stringify({ t: Date.now(), basic: basicVals(), exam: S.exam, form: S.form, tpl: S.tpl?.id ?? null, dx: S.dx, sec: S.sec })); } catch { /* đầy bộ nhớ: bỏ qua */ }
  }
  function restoreDraft() {
    let dr; try { dr = JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch { dr = null; }
    if (!dr) return;
    const same = JSON.stringify(dr.basic) === JSON.stringify(basicVals()) && JSON.stringify(dr.exam) === JSON.stringify(S.exam) && JSON.stringify(dr.form) === JSON.stringify(S.form);
    if (same) return;
    const box = $('#draftbox');
    box.innerHTML = `<div class="card" style="border-left:4px solid var(--warn)"><b>${App.icon('info')} Có bản nháp chưa lưu</b> (${E(new Date(dr.t).toLocaleString('vi-VN'))}).
      <button class="pri" id="dr-ok">Khôi phục</button> <button class="ghost" id="dr-no">Bỏ bản nháp</button></div>`;
    $('#dr-no').addEventListener('click', () => { localStorage.removeItem(draftKey()); box.innerHTML = ''; });
    $('#dr-ok').addEventListener('click', () => {
      for (const [k, v] of Object.entries(dr.basic || {})) { const f = $('#bf')?.elements[k]; if (f && !f.disabled) f.value = v ?? ''; }
      S.exam = dr.exam || {}; S.form = dr.form || {}; S.dx = dr.dx || S.dx; S.sec = dr.sec || [];
      S.tpl = cache.tpls.find(t => t.id === dr.tpl) ? { ...cache.tpls.find(t => t.id === dr.tpl) } : S.tpl;
      box.innerHTML = ''; renderExam(); renderTplFields(); renderDx(); stash(); App.toast('Đã khôi phục bản nháp');
    });
  }

  function render() {
    const { d, lock } = S, e = d.encounter, p = d.patient, v = e.vitals || {};
    const allergy = [p.allergy, e.extra_allergy].filter(Boolean).join('; ');
    const dis = lock ? 'disabled' : '';
    const female = (p.gender === 'female' || p.gender === 'F') && p.age_months >= 120 && p.age_months <= 660;
    const cp = e.copied_from;
    ws.innerHTML = `
    <div id="draftbox"></div>
    <div class="card" style="border-left:4px solid ${allergy ? 'var(--bad)' : 'var(--ok)'}">
      <div class="toolbar"><h3 style="margin:0">${App.icon('user')} ${E(p.full_name)} <span class="muted">${E(p.code)} · ${E(p.dob)} (${E(ageText(p.age_months))}) · ${E(GENDER[p.gender] || '')}</span>
        ${lock ? `<span class="tag ok">${e.status === 'signed' ? 'Đã ký' : 'Đã hoàn tất'}</span>` : '<span class="tag warn">Đang khám</span>'}</h3><span class="grow"></span>
        <a href="${A}/encounters/${E(e.id)}/print" target="_blank" rel="noopener">${App.icon('printer')} In bệnh án</a>
        <button class="ghost" id="hist">${App.icon('clock')} Lịch sử chỉnh sửa</button></div>
      <div id="allergybox">${allergy ? `<p style="margin:6px 0;color:var(--bad);font-weight:700;font-size:15px">${App.icon('alert-triangle')} DỊ ỨNG: ${E(allergy)}</p>` : '<p class="muted" style="margin:6px 0">Chưa ghi nhận dị ứng.</p>'}</div>
      ${p.medical_history ? `<p class="muted" style="margin:0 0 6px">Tiền sử: ${E(p.medical_history)}</p>` : ''}
      ${p.insurance_no ? `<p class="muted" style="margin:0 0 6px">BHYT: ${E(p.insurance_no)} (${E(p.insurance_from || '')} → ${E(p.insurance_to || '')})</p>` : ''}
      ${lock ? '' : `<div class="toolbar" style="margin:6px 0 0"><input id="na" placeholder="Ghi nhận dị ứng mới (tên thuốc/chất)" style="min-width:240px"><button id="naadd">${App.icon('plus')} Ghi vào hồ sơ</button></div>`}
      <div id="alerts"></div></div>
    ${cp && !cp.reviewed ? `<div class="card" style="border-left:4px solid var(--warn)"><b>${App.icon('alert-triangle')} Nội dung sao chép từ lượt khám trước (${E(cp.fields.join(', '))}) chưa được rà soát.</b>
      <button class="pri" id="rev">${App.icon('check')} Tôi đã rà soát</button></div>` : ''}

    <form id="vf" class="card"><h3>${App.icon('heart')} Sinh hiệu</h3>
      <div class="form-grid">${VITALS.map(([k, l]) => `<label>${l}<input name="${k}" type="number" step="any" value="${E(v[k] ?? '')}" ${dis} class="${vitalBad(k, v[k]) ? 'invalid' : ''}"></label>`).join('')}
        ${female ? `<label>Thai kỳ<select name="pregnancy" ${dis}>${[['', '— chưa hỏi —'], ['no', 'Không mang thai'], ['yes', 'Đang mang thai'], ['unknown', 'Không rõ']].map(([k, l]) => `<option value="${k}" ${(e.pregnancy || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}</div>
      <p id="bmi" style="margin:8px 0 0">BMI: <b>${E(v.bmi ?? '—')}</b> ${v.bp_class ? `· HA: <b>${E({ normal: 'bình thường', elevated: 'cao nhẹ', high: 'tăng huyết áp', crisis: 'cơn tăng HA' }[v.bp_class])}</b>` : ''}
        ${(v.flags || []).map(f => `<span class="tag bad">${E({ temp: 'sốt/hạ nhiệt', spo2: 'SpO₂ thấp', pulse: 'mạch bất thường', bp: 'HA cao' }[f] || f)}</span>`).join(' ')}</p>
      ${lock ? '' : `<div class="toolbar" style="margin:10px 0 0"><button class="pri">${App.icon('save')} Lưu sinh hiệu</button></div>`}</form>

    <form id="bf" class="card"><h3>${App.icon('file-medical')} Lý do khám và bệnh sử</h3>
      <div class="form-grid" style="grid-template-columns:1fr">
        <label>Lý do khám<textarea name="reason" ${dis} rows="2">${E(e.reason)}</textarea></label>
        ${lock ? '' : `<div class="toolbar" style="margin:0"><input id="sym" placeholder="Gõ triệu chứng (≥ 2 ký tự, có dấu hoặc không dấu)" list="symlist" style="min-width:280px" autocomplete="off"><datalist id="symlist"></datalist>
          <button type="button" class="ghost" id="symadd">${App.icon('plus')} Thêm vào bệnh sử</button></div>`}
        <label>Bệnh sử<textarea name="history" ${dis} rows="3">${E(e.history)}</textarea></label></div></form>

    <div class="card"><h3>${App.icon('stethoscope')} Khám lâm sàng theo hệ cơ quan</h3>
      ${lock ? '' : `<div class="toolbar"><button type="button" id="allnormal">${App.icon('check')} Tất cả bình thường</button><button type="button" class="ghost" id="clearexam">${App.icon('x')} Xóa phần khám</button>
        <span class="muted">Phần sửa khác mẫu chuẩn được đánh dấu "khác chuẩn".</span></div>`}
      <div id="exam" class="table-wrap"></div></div>

    <div class="card"><h3>${App.icon('clipboard-list')} Mẫu bệnh án chuyên khoa</h3>
      <div class="toolbar"><select id="tpl" ${dis}><option value="">— Không dùng mẫu —</option>${cache.tpls.map(t => `<option value="${E(t.id)}" ${S.tpl?.id === t.id ? 'selected' : ''}>${E(t.name)}</option>`).join('')}</select>
        ${lock ? '' : `<button type="button" class="ghost" id="copyprev">${App.icon('repeat')} Sao chép từ lượt khám trước</button>`}</div>
      <div id="copybox"></div><div id="tplfields" class="form-grid"></div></div>

    <div class="card"><h3>${App.icon('file-medical')} Chẩn đoán ICD-10</h3><div id="dx"></div></div>

    <div class="card"><h3>${App.icon('scan')} Chỉ định cận lâm sàng</h3>
      ${lock ? '' : `<div class="toolbar"><input id="svq" placeholder="Tìm dịch vụ (xét nghiệm, CĐHA, thủ thuật)" style="min-width:260px" autocomplete="off"></div><div id="svr"></div>`}
      <div id="orders" class="table-wrap"></div></div>

    <div class="card"><h3>${App.icon('pill')} Đơn thuốc</h3><div id="rxold"></div>
      ${lock ? '' : `<div id="rxed"></div>`}</div>

    <form id="cf" class="card"><h3>${App.icon('calendar-check')} Kết luận và hẹn tái khám</h3>
      <div class="form-grid"><label style="grid-column:1/-1">Kết luận<textarea name="conclusion" ${dis} rows="2">${E(e.conclusion)}</textarea></label>
        <label>Hướng xử trí<select name="disposition" ${dis}>${Object.entries(DISP).map(([k, l]) => `<option value="${k}" ${(e.disposition || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Ngày tái khám<input name="followup_date" type="date" value="${E(e.followup_date)}" ${dis}></label></div>
      <p class="muted" style="margin:8px 0 0">Ngày tái khám tự tạo lịch nhắc tái khám cho lễ tân.</p></form>

    <div class="card"><h3>${App.icon('file-medical')} Giấy nghỉ ốm, giấy chuyển tuyến</h3><div id="docs"></div></div>
    <div class="card"><h3>${App.icon('upload')} Tệp đính kèm</h3><div id="atts"></div></div>
    <div id="foot" class="card" style="position:sticky;bottom:0;z-index:5"></div>`;

    const bf = $('#bf'), cf = $('#cf');
    [bf, cf].filter(Boolean).forEach(f => { f.addEventListener('input', stash); f.addEventListener('submit', (ev) => ev.preventDefault()); });
    renderExam(); renderTplFields(); renderDx(); renderOrders(); renderRxOld(); renderDocs(); renderAtts(); renderFoot();
    if (!lock) { renderRxEditor(); wireStatic(); }
    $('#hist').addEventListener('click', showRevisions);
    const rev = $('#rev'); if (rev) rev.addEventListener('click', async () => { await App.api(`${A}/encounters/${S.id}/structured`, 'PUT', { reviewed_copy: true }); App.toast('Đã xác nhận rà soát'); openEncounter(S.id); });
    loadAlerts();
  }

  // Cảnh báo kết quả xét nghiệm nguy kịch chưa xem
  async function loadAlerts() {
    try {
      const al = await App.api(`${A}/lab/alerts?open=1`);
      const mine = al.filter(a => a.message.includes(S.d.patient.code));
      $('#alerts').innerHTML = mine.map(a => `<p style="margin:6px 0;color:var(--bad);font-weight:600">${App.icon('alert-triangle')} ${E(a.message)} <button class="ghost" data-ack="${E(a.id)}">Đã xem</button></p>`).join('');
      $$('[data-ack]').forEach(b => b.addEventListener('click', async () => { await App.api(`${A}/lab/alerts/${b.dataset.ack}/ack`, 'POST', {}); loadAlerts(); }));
    } catch { /* không có quyền xem cảnh báo */ }
  }

  function wireStatic() {
    const vf = $('#vf'), update = () => {
      const f = App.form(vf);
      for (const [k] of VITALS) vf.elements[k].classList.toggle('invalid', !!vitalBad(k, f[k]));
      const bmi = f.weight > 0 && f.height > 0 ? Math.round(f.weight / ((f.height / 100) ** 2) * 10) / 10 : null;
      $('#bmi b').textContent = bmi ?? '—';
    };
    vf.addEventListener('input', update);
    vf.addEventListener('submit', async (ev) => { ev.preventDefault(); await saveVitals(); renderFoot(); });
    $('#naadd').addEventListener('click', async () => {
      const t = $('#na').value.trim(); if (!t) return;
      const r = await App.api(`${A}/encounters/${S.id}/allergy`, 'POST', { text: t });
      S.d.patient.allergy = r.allergy; $('#na').value = ''; App.toast('Đã ghi dị ứng vào hồ sơ');
      $('#allergybox').innerHTML = `<p style="margin:6px 0;color:var(--bad);font-weight:700;font-size:15px">${App.icon('alert-triangle')} DỊ ỨNG: ${E([r.allergy, S.d.encounter.extra_allergy].filter(Boolean).join('; '))}</p>`;
      $('#allergybox').closest('.card').style.borderLeftColor = 'var(--bad)'; checkRx();
    });
    const sym = $('#sym'), symDl = $('#symlist');
    sym.addEventListener('input', debounce(async () => {
      if (sym.value.trim().length < 2) { symDl.innerHTML = ''; return; }
      const r = await App.api(`${A}/symptoms?q=${encodeURIComponent(sym.value.trim())}`);
      symDl.innerHTML = r.map(x => `<option value="${E(x)}"></option>`).join('');
    }, 150));
    $('#symadd').addEventListener('click', () => {
      const t = sym.value.trim(); if (!t) return;
      const h = $('#bf').elements.history; h.value = h.value ? `${h.value.replace(/[\s,;]+$/, '')}, ${t.toLowerCase()}` : t; sym.value = ''; stash();
    });
    $('#allnormal').addEventListener('click', () => { for (const s of cache.sys) S.exam[s.key] = { normal: true, text: s.normal }; renderExam(); stash(); });
    $('#clearexam').addEventListener('click', () => { S.exam = {}; renderExam(); stash(); });
    $('#tpl').addEventListener('change', (ev) => {
      const t = cache.tpls.find(x => String(x.id) === ev.target.value);
      collectTplValues(); S.tpl = t ? { id: t.id, name: t.name, specialty: t.specialty, version: t.version, fields: t.fields } : null;   // giữ nguyên dữ liệu đã nhập ở trường trùng
      renderTplFields(); stash();
    });
    $('#copyprev').addEventListener('click', copyPrev);
    $('#svq').addEventListener('input', debounce(searchService, 250));
  }

  // ---- Khám theo hệ cơ quan
  function renderExam() {
    const box = $('#exam');
    box.innerHTML = `<table><thead><tr><th style="width:150px;position:static">Hệ cơ quan</th><th style="position:static">Nhận xét</th><th style="width:110px;position:static"></th></tr></thead><tbody>${cache.sys.map(s => {
      const x = S.exam[s.key], changed = x && x.text && x.text !== s.normal;
      return `<tr><td><b>${E(s.name)}</b></td><td><input data-s="${E(s.key)}" value="${E(x?.text ?? '')}" placeholder="${E(s.normal)}" style="width:100%" ${S.lock ? 'disabled' : ''}></td>
        <td>${changed ? '<span class="tag warn">khác chuẩn</span>' : x?.text ? '<span class="tag ok">bình thường</span>' : ''}${S.lock ? '' : ` <button type="button" class="ghost" data-n="${E(s.key)}" title="Điền nội dung bình thường" aria-label="Điền bình thường: ${E(s.name)}">${App.icon('check', 14)}</button>`}</td></tr>`;
    }).join('')}</tbody></table>`;
    $$('input[data-s]', box).forEach(i => i.addEventListener('input', () => {
      const s = cache.sys.find(z => z.key === i.dataset.s);
      if (i.value.trim()) S.exam[s.key] = { normal: i.value === s.normal, text: i.value }; else delete S.exam[s.key];
      const tag = i.closest('tr').children[2]; const ch = i.value.trim() && i.value !== s.normal;
      tag.querySelectorAll('.tag').forEach(t => t.remove()); if (i.value.trim()) tag.insertAdjacentHTML('afterbegin', ch ? '<span class="tag warn">khác chuẩn</span>' : '<span class="tag ok">bình thường</span>');
      stash();
    }));
    $$('button[data-n]', box).forEach(b => b.addEventListener('click', () => { const s = cache.sys.find(z => z.key === b.dataset.n); S.exam[s.key] = { normal: true, text: s.normal }; renderExam(); stash(); }));
  }

  // ---- Mẫu bệnh án
  function collectTplValues() {
    $$('[data-f]').forEach(i => { if (i.value === '') delete S.form[i.dataset.f]; else S.form[i.dataset.f] = i.type === 'number' ? Number(i.value) : i.value; });
  }
  function renderTplFields() {
    const box = $('#tplfields');
    if (!S.tpl) { box.innerHTML = '<p class="muted" style="grid-column:1/-1;margin:0">Chọn một mẫu để nhập theo chuyên khoa. Dữ liệu đã nhập ở trường trùng giữa các mẫu được giữ nguyên khi đổi mẫu.</p>'; return; }
    const dis = S.lock ? 'disabled' : '';
    box.innerHTML = S.tpl.fields.map(f => {
      const val = S.form[f.key] ?? '';
      const inp = f.type === 'select' ? `<select data-f="${E(f.key)}" ${dis}><option value=""></option>${f.options.map(o => `<option ${String(val) === o ? 'selected' : ''}>${E(o)}</option>`).join('')}</select>`
        : f.type === 'textarea' ? `<textarea data-f="${E(f.key)}" ${dis} rows="2">${E(val)}</textarea>`
        : `<input data-f="${E(f.key)}" type="${f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}" step="any" value="${E(val)}" ${dis}>`;
      return `<label>${E(f.label)}${inp}</label>`;
    }).join('');
    $$('[data-f]', box).forEach(i => i.addEventListener('input', () => { collectTplValues(); stash(); }));
  }
  async function copyPrev() {
    const box = $('#copybox');
    const r = await App.api(`${A}/records/${S.d.patient.id}`);
    const prev = r.encounters.filter(x => x.id !== S.id);
    if (!prev.length) { box.innerHTML = '<p class="muted">Bệnh nhân chưa có lượt khám trước.</p>'; return; }
    box.innerHTML = `<div class="toolbar"><select id="cpsrc">${prev.map(x => `<option value="${E(x.id)}">${E(App.date(x.registered_at))} — ${E(x.dx_primary_text || x.reason || '')}</option>`).join('')}</select>
      ${[['history', 'Bệnh sử'], ['exam', 'Khám lâm sàng'], ['form_data', 'Dữ liệu mẫu']].map(([k, l]) => `<label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" value="${k}" ${k !== 'form_data' ? 'checked' : ''}> ${l}</label>`).join('')}
      <button type="button" class="pri" id="cpdo">Sao chép</button></div><p class="muted" style="margin-top:0">Nội dung sao chép được đánh dấu và phải rà soát trước khi kết thúc khám.</p>`;
    $('#cpdo').addEventListener('click', async () => {
      const fields = $$('#copybox input[type=checkbox]:checked').map(i => i.value);
      await saveAll(true);
      await App.api(`${A}/encounters/${S.id}/copy-from`, 'POST', { source_id: Number($('#cpsrc').value), fields });
      App.toast('Đã sao chép; hãy rà soát nội dung'); openEncounter(S.id);
    });
  }

  // ---- Chẩn đoán ICD-10
  function icdPicker(input, out, onPick) {
    input.addEventListener('input', debounce(async () => {
      if (input.value.trim().length < 2) { out.innerHTML = ''; return; }
      const r = await App.api(`${A}/icd10?q=${encodeURIComponent(input.value.trim())}`);
      out.innerHTML = r.length ? `<div style="display:flex;flex-direction:column;gap:2px;margin:4px 0">${r.slice(0, 8).map(x => `<button type="button" class="ghost" data-c="${E(x.code)}" data-t="${E(x.name)}" style="justify-content:flex-start;height:auto;padding:5px 8px;white-space:normal;text-align:left"><b>${E(x.code)}</b> — ${E(x.name)}</button>`).join('')}</div>` : '<p class="muted">Không thấy mã phù hợp</p>';
      $$('button[data-c]', out).forEach(b => b.addEventListener('click', () => { onPick({ icd: b.dataset.c, text: b.dataset.t }); out.innerHTML = ''; input.value = ''; }));
    }, 200));
  }
  function renderDx() {
    const box = $('#dx'), lock = S.lock;
    box.innerHTML = `<div class="form-grid" style="grid-template-columns:1fr 1fr;align-items:start">
      <div><div class="muted">Chẩn đoán chính (bắt buộc để hoàn tất khám)</div>
        ${S.dx.icd ? `<p style="margin:4px 0"><span class="tag ok" style="font-size:14px"><b>${E(S.dx.icd)}</b> ${E(S.dx.text)}</span> ${lock ? '' : `<button type="button" class="btn-icon ghost" id="dxclr" title="Bỏ chẩn đoán chính" aria-label="Bỏ chẩn đoán chính">${App.icon('x', 14)}</button>`}</p>` : '<p class="muted" style="margin:4px 0">Chưa chọn</p>'}
        ${lock ? '' : '<input id="dx1" placeholder="Gõ mã hoặc tên bệnh, ví dụ: tăng huyết áp" style="width:100%" autocomplete="off"><div id="dx1r"></div>'}</div>
      <div><div class="muted">Chẩn đoán kèm theo</div>
        ${S.sec.map((x, i) => `<p style="margin:4px 0"><span class="tag"><b>${E(x.icd)}</b> ${E(x.text)}</span> ${lock ? '' : `<button type="button" class="btn-icon ghost" data-rm="${i}" title="Bỏ" aria-label="Bỏ chẩn đoán kèm theo ${E(x.icd)}">${App.icon('x', 14)}</button>`}</p>`).join('')}
        ${lock ? '' : '<input id="dx2" placeholder="Thêm chẩn đoán kèm theo" style="width:100%" autocomplete="off"><div id="dx2r"></div>'}</div></div>`;
    if (lock) return;
    icdPicker($('#dx1'), $('#dx1r'), (x) => { S.dx = x; S.sec = S.sec.filter(y => y.icd !== x.icd); renderDx(); stash(); });
    icdPicker($('#dx2'), $('#dx2r'), (x) => { if (x.icd !== S.dx.icd && !S.sec.some(y => y.icd === x.icd)) S.sec.push(x); renderDx(); stash(); });
    const c = $('#dxclr'); if (c) c.addEventListener('click', () => { S.dx = { icd: '', text: '' }; renderDx(); stash(); });
    $$('[data-rm]', box).forEach(b => b.addEventListener('click', () => { S.sec.splice(Number(b.dataset.rm), 1); renderDx(); stash(); }));
  }

  // ---- Chỉ định CLS
  function renderOrders() {
    const rows = S.d.orders;
    $('#orders').innerHTML = rows.length ? `<table><thead><tr><th>Dịch vụ</th><th>Mã vạch</th><th>Trạng thái</th><th>Kết quả</th><th></th></tr></thead><tbody>${rows.map(o => `<tr><td>${E(o.service_name)}</td><td>${E(o.barcode || '')}</td>
      <td><span class="tag ${o.status === 'done' ? 'ok' : o.status === 'cancelled' ? 'bad' : 'warn'}">${E({ ordered: 'Đã chỉ định', done: 'Có kết quả', cancelled: 'Đã hủy' }[o.status] || o.status)}</span></td>
      <td>${E(o.result)}</td><td>${!S.lock && o.status === 'ordered' ? `<button type="button" class="ghost" data-oc="${E(o.id)}">${App.icon('x', 14)} Hủy</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin:0">Chưa có chỉ định.</p>';
    $$('[data-oc]').forEach(b => b.addEventListener('click', async () => {
      const reason = prompt('Lý do hủy chỉ định:'); if (!reason) return;
      await App.api(`${A}/orders/${b.dataset.oc}/cancel`, 'POST', { reason }); App.toast('Đã hủy chỉ định'); refresh();
    }));
  }
  async function searchService() {
    const q = $('#svq').value.trim(); if (!q) { $('#svr').innerHTML = ''; return; }
    const r = await App.api(`${A}/services?q=${encodeURIComponent(q)}`);
    $('#svr').innerHTML = r.length ? `<div style="display:flex;flex-direction:column;gap:2px;margin-bottom:8px">${r.slice(0, 8).map(x => `<div class="toolbar" style="margin:0"><span class="grow">${E(x.name)} <span class="muted">${E(x.category)} · ${E(App.money(x.price))}</span></span>
      <button type="button" data-sv="${E(x.id)}">${App.icon('plus', 14)} Chỉ định</button></div>`).join('')}</div>` : '<p class="muted">Không thấy dịch vụ</p>';
    $$('[data-sv]').forEach(b => b.addEventListener('click', async () => {
      const note = prompt('Ghi chú chỉ định / chẩn đoán sơ bộ cho kỹ thuật viên (có thể bỏ trống):') ?? '';
      const body = { service_id: Number(b.dataset.sv), note: note || undefined, dx_hint: note || undefined };
      let r2 = await App.api(`${A}/encounters/${S.id}/orders`, 'POST', body);
      for (let i = 0; i < 3 && r2 && r2.needs_confirmation; i++) {
        if (!confirm(`${r2.warning}\nVẫn chỉ định?`)) return;
        r2 = await App.api(`${A}/encounters/${S.id}/orders`, 'POST', { ...body, confirm_duplicate: true, confirm_warnings: true });
      }
      if (r2.ok) { App.toast(`Đã chỉ định (mã vạch ${r2.barcode || ''})`); $('#svq').value = ''; $('#svr').innerHTML = ''; refresh(); }
    }));
  }

  // ---- Đơn thuốc
  function renderRxOld() {
    const rows = S.d.prescriptions;
    $('#rxold').innerHTML = rows.length ? rows.map(r => `<div class="card" style="margin-bottom:8px;background:var(--surface-2)"><div class="toolbar" style="margin:0"><b>${E(r.code)}</b>
      <span class="tag ${r.status === 'cancelled' ? 'bad' : 'ok'}">${E({ issued: 'Đã kê', dispensed: 'Đã phát', partially_dispensed: 'Phát một phần', cancelled: 'Đã hủy' }[r.status] || r.status)}</span>
      ${r.rx_type !== 'normal' ? `<span class="tag warn">${E({ narcotic: 'Gây nghiện', psychotropic: 'Hướng thần' }[r.rx_type] || r.rx_type)}</span>` : ''}
      ${r.national_rx_code ? `<span class="tag ok" title="Mã liên thông đơn thuốc quốc gia (mô phỏng)">${E(r.national_rx_code)}</span>` : ''}
      <span class="grow"></span><a href="${A}/prescriptions/${E(r.id)}/print" target="_blank" rel="noopener">${App.icon('printer')} In đơn</a>
      ${!S.lock && r.status === 'issued' ? `<button type="button" class="ghost" data-rc="${E(r.id)}">${App.icon('x', 14)} Hủy đơn</button>` : ''}</div>
      <div class="muted">${r.items.map(i => `${E(i.active_ingredient)} ${E(i.strength)} × ${E(i.quantity)} ${E(i.unit)} (${E(i.dose)}, ${E(i.frequency)}, ${E(i.days)} ngày)`).join(' · ')}</div>
      ${r.advice ? `<div class="muted">Lời dặn: ${E(r.advice)}</div>` : ''}${r.delivery ? `<div><span class="tag ok">${App.icon('truck', 14)} Giao tận nơi</span> ${E(r.delivery.recipient_name)}, ${E(r.delivery.phone)}, ${E(r.delivery.address)}</div>` : ''}</div>`).join('') : '<p class="muted" style="margin:0 0 8px">Chưa có đơn thuốc.</p>';
    $$('[data-rc]').forEach(b => b.addEventListener('click', async () => {
      const reason = prompt('Lý do hủy đơn:'); if (!reason) return;
      await App.api(`${A}/prescriptions/${b.dataset.rc}/cancel`, 'POST', { reason }); App.toast('Đã hủy đơn'); refresh();
    }));
  }
  const rxRowOf = (d, extra = {}) => ({ drug_id: d.id ?? d.drug_id, name: d.name ?? d.drug_name, ai: d.active_ingredient, strength: d.strength, unit: d.unit, stock: d.stock ?? null,
    inactive: !!d.inactive, out_of_stock: !!d.out_of_stock, per_dose: '', times_per_day: '', days: '', route: d.route || 'uống', instructions: '', mg_per_kg: '', ...extra });
  function renderRxEditor() {
    const box = $('#rxed');
    box.innerHTML = `<h3 style="font-size:14px">Kê đơn mới</h3>
      <div class="toolbar"><input id="drq" placeholder="Tìm thuốc theo tên hoặc hoạt chất" style="min-width:260px" autocomplete="off">
        <select id="rxtpl"><option value="">Áp dụng đơn mẫu…</option>${cache.rxTpls.map(t => `<option value="${E(t.id)}">${E(t.name)}${t.shared ? ' (chung)' : ''}</option>`).join('')}</select>
        <button type="button" class="ghost" id="rxprev">${App.icon('repeat')} Kê lại đơn cũ</button></div>
      <div id="drr"></div><div id="rxprevbox"></div>
      <div id="rxrows" class="table-wrap"></div>
      <div id="rxw"></div>
      <label style="display:block">Lời dặn dùng thuốc<textarea id="rxadv" rows="2" placeholder="Lời dặn in trên đơn"></textarea></label>
      <fieldset class="card" style="margin:8px 0"><legend style="padding:0 6px"><label style="flex-direction:row;align-items:center;gap:6px;display:flex"><input type="checkbox" id="dlv_on"> ${App.icon('truck', 16)} Giao thuốc tận nơi</label></legend>
        <p class="muted" id="dlv_hint" style="margin:0 0 6px">Không áp dụng cho đơn có thuốc gây nghiện, hướng thần, tiền chất hoặc nhóm kiểm soát đặc biệt khác. Dược sĩ sẽ đóng gói và giao sau khi khám xong.</p>
        <div class="form-grid" id="dlv_f" hidden>
          <label>Người nhận<input id="dlv_name" maxlength="120" value="${E(S.d.patient?.full_name || '')}"></label>
          <label>Số điện thoại<input id="dlv_phone" inputmode="tel" maxlength="16" value="${E(S.d.patient?.phone || '')}"></label>
          <label>Địa chỉ giao<input id="dlv_addr" maxlength="300" value="${E(S.d.patient?.address || '')}"></label>
          <label>Ghi chú giao hàng<input id="dlv_note" maxlength="300" placeholder="Ví dụ: gọi trước khi đến"></label></div></fieldset>
      <div class="toolbar" style="margin-top:6px">${cache.advice.slice(0, 10).map(a => `<button type="button" class="ghost" data-adv="${E(a.text)}" style="height:auto;padding:3px 8px;white-space:normal;text-align:left;border:1px solid var(--border-soft)">${E(a.text)}</button>`).join('')}</div>
      <div class="toolbar"><button type="button" class="pri" id="rxgo">${App.icon('pill')} Kê đơn</button><button type="button" id="rxsave">${App.icon('save')} Lưu thành đơn mẫu</button></div>`;
    $('#dlv_on').addEventListener('change', (ev) => { $('#dlv_f').hidden = !ev.target.checked; });
    renderRxRows();
    $('#drq').addEventListener('input', debounce(searchDrug, 250));
    $$('[data-adv]').forEach(b => b.addEventListener('click', () => { const t = $('#rxadv'); t.value = t.value ? `${t.value}\n${b.dataset.adv}` : b.dataset.adv; }));
    $('#rxtpl').addEventListener('change', async (ev) => {
      if (!ev.target.value) return;
      const r = await App.api(`${A}/templates/${ev.target.value}/expand`);
      for (const it of r.items) S.rx.push(rxRowOf(it, { per_dose: it.per_dose ?? '', times_per_day: it.times_per_day ?? '', days: it.days ?? '', route: it.route || 'uống', instructions: it.instructions || '' }));
      if (r.advice) $('#rxadv').value = r.advice;
      ev.target.value = ''; renderRxRows(); checkRx();
    });
    $('#rxprev').addEventListener('click', async () => {
      const r = await App.api(`${A}/records/${S.d.patient.id}`);
      const list = r.encounters.flatMap(x => x.prescriptions.filter(p => p.status !== 'cancelled').map(p => ({ ...p, at: x.registered_at })));
      $('#rxprevbox').innerHTML = list.length ? `<div class="toolbar"><select id="rxps">${list.map(p => `<option value="${E(p.id)}">${E(p.code)} — ${E(App.date(p.at))}</option>`).join('')}</select><button type="button" class="pri" id="rxpgo">Dùng lại</button></div>` : '<p class="muted">Chưa có đơn cũ.</p>';
      const go = $('#rxpgo'); if (go) go.addEventListener('click', async () => {
        const x = await App.api(`${A}/prescriptions/${$('#rxps').value}/expand`);
        for (const it of x.items) {
          const num = (s) => { const m = String(s || '').match(/[\d]+(?:[.,]\d+)?/); return m ? Number(m[0].replace(',', '.')) : ''; };
          S.rx.push(rxRowOf(it, { per_dose: num(it.dose), times_per_day: num(it.frequency), days: it.days, route: it.route, instructions: it.instructions || '' }));
        }
        if (x.advice) $('#rxadv').value = x.advice;
        $('#rxprevbox').innerHTML = ''; renderRxRows(); checkRx();
      });
    });
    $('#rxsave').addEventListener('click', async () => {
      if (!S.rx.length) return App.toast('Chưa có thuốc trong đơn', true);
      const name = prompt('Tên đơn mẫu:'); if (!name) return;
      await App.api(`${A}/templates`, 'POST', { name, advice: $('#rxadv').value || null, items: S.rx.map(rxItem) });
      App.toast('Đã lưu đơn mẫu'); cache.rxTpls = await App.api(`${A}/templates`);
    });
    $('#rxgo').addEventListener('click', prescribe);
  }
  const rxItem = (r) => ({ drug_id: r.drug_id, per_dose: r.per_dose === '' ? undefined : Number(r.per_dose), times_per_day: Number(r.times_per_day), days: Number(r.days), route: r.route || undefined,
    instructions: r.instructions || undefined, mg_per_kg: r.per_dose === '' && r.mg_per_kg !== '' ? Number(r.mg_per_kg) : undefined });
  const rxReady = (r) => r.drug_id && !r.inactive && (r.per_dose !== '' || r.mg_per_kg !== '') && Number(r.times_per_day) > 0 && Number(r.days) > 0;
  async function searchDrug() {
    const q = $('#drq').value.trim(); if (!q) { $('#drr').innerHTML = ''; return; }
    const r = await App.api(`${A}/drugs?q=${encodeURIComponent(q)}`);
    $('#drr').innerHTML = r.length ? `<div style="display:flex;flex-direction:column;gap:2px;margin-bottom:8px">${r.slice(0, 8).map(x => `<div class="toolbar" style="margin:0"><span class="grow"><b>${E(x.name)}</b> <span class="muted">${E(x.active_ingredient)} ${E(x.strength)} · ${E(x.dosage_form || '')}</span>
      ${x.stock == null ? '' : `<span class="tag ${x.stock > 0 ? 'ok' : 'bad'}">tồn ${E(x.stock)}</span>`}${x.control_class && x.control_class !== 'normal' ? ` <span class="tag warn">${E(x.control_class)}</span>` : ''}</span>
      <button type="button" data-dr='${E(JSON.stringify({ id: x.id, name: x.name, active_ingredient: x.active_ingredient, strength: x.strength, unit: x.unit, route: x.route, stock: x.stock }))}'>${App.icon('plus', 14)} Thêm</button></div>`).join('')}</div>` : '<p class="muted">Không thấy thuốc</p>';
    $$('[data-dr]').forEach(b => b.addEventListener('click', () => {
      const x = JSON.parse(b.dataset.dr);
      if (S.rx.some(r => r.drug_id === x.id)) return App.toast('Thuốc đã có trong đơn', true);
      S.rx.push(rxRowOf(x)); $('#drq').value = ''; $('#drr').innerHTML = ''; renderRxRows();
    }));
  }
  function renderRxRows() {
    const box = $('#rxrows'); if (!box) return;
    box.innerHTML = S.rx.length ? `<table><thead><tr><th>Thuốc</th><th class="num">Liều/lần</th><th class="num">Lần/ngày</th><th class="num">Ngày</th><th class="num">SL</th><th>Đường</th><th>Cách dùng</th><th class="num">mg/kg</th><th></th></tr></thead><tbody>${S.rx.map((r, i) => {
      const qty = r.per_dose !== '' && r.times_per_day && r.days ? Math.ceil(Number(r.per_dose) * Number(r.times_per_day) * Number(r.days)) : '';
      return `<tr data-i="${i}"><td><b>${E(r.name)}</b><br><span class="muted">${E(r.ai)} ${E(r.strength)}</span>
        ${r.inactive ? '<br><span class="tag bad">ngừng sử dụng: cần thay thế</span>' : r.out_of_stock ? '<br><span class="tag warn">hết hàng</span>' : r.stock != null ? `<br><span class="tag ok">tồn ${E(r.stock)}</span>` : ''}</td>
        <td class="num"><input data-k="per_dose" type="number" step="any" min="0" value="${E(r.per_dose)}" style="width:70px"></td>
        <td class="num"><input data-k="times_per_day" type="number" min="1" value="${E(r.times_per_day)}" style="width:60px"></td>
        <td class="num"><input data-k="days" type="number" min="1" value="${E(r.days)}" style="width:60px"></td>
        <td class="num"><b>${E(qty)}</b> ${E(r.unit || '')}</td>
        <td><input data-k="route" value="${E(r.route)}" style="width:80px"></td>
        <td><input data-k="instructions" value="${E(r.instructions)}" placeholder="vd: sau ăn" style="width:130px"></td>
        <td class="num"><input data-k="mg_per_kg" type="number" step="any" min="0" value="${E(r.mg_per_kg)}" style="width:70px" title="Liều mg/kg mỗi lần (trẻ em): bấm Tính để quy đổi theo cân nặng"> <button type="button" class="ghost" data-calc="${i}" title="Tính liều theo cân nặng" aria-label="Tính liều theo cân nặng">${App.icon('refresh', 14)}</button></td>
        <td><button type="button" class="btn-icon ghost" data-del="${i}" title="Bỏ thuốc" aria-label="Bỏ thuốc ${E(r.name)}">${App.icon('trash', 14)}</button></td></tr>`;
    }).join('')}</tbody></table>` : '';
    const recheck = debounce(checkRx, 600);
    $$('input[data-k]', box).forEach(inp => inp.addEventListener('input', () => {
      const r = S.rx[Number(inp.closest('tr').dataset.i)]; r[inp.dataset.k] = inp.value;
      if (inp.dataset.k === 'mg_per_kg') r.per_dose = r.per_dose;
      const qty = r.per_dose !== '' && r.times_per_day && r.days ? Math.ceil(Number(r.per_dose) * Number(r.times_per_day) * Number(r.days)) : '';
      inp.closest('tr').querySelector('td.num:nth-child(5) b').textContent = qty; recheck();
    }));
    $$('[data-del]', box).forEach(b => b.addEventListener('click', () => { S.rx.splice(Number(b.dataset.del), 1); renderRxRows(); checkRx(); }));
    $$('[data-calc]', box).forEach(b => b.addEventListener('click', async () => {
      const r = S.rx[Number(b.dataset.calc)];
      if (!(Number(r.mg_per_kg) > 0) || !(Number(r.times_per_day) > 0)) return App.toast('Nhập mg/kg mỗi lần và số lần/ngày', true);
      const c = await App.api(`${A}/encounters/${S.id}/dose-calc`, 'POST', { drug_id: r.drug_id, mg_per_kg: Number(r.mg_per_kg), times_per_day: Number(r.times_per_day), days: Number(r.days) || 1 });
      r.per_dose = c.per_dose_units; App.toast(`Cân nặng ${c.weight} kg: ${c.per_dose_mg} mg/lần = ${c.per_dose_units} ${r.unit || 'đơn vị'}`); renderRxRows(); checkRx();
    }));
  }
  const WARN_CLASS = { contraindicated: 'bad', severe: 'bad', moderate: 'warn', minor: 'warn' };
  const WARN_KIND = { allergy: 'DỊ ỨNG', interaction: 'TƯƠNG TÁC', duplicate: 'TRÙNG HOẠT CHẤT', max_dose: 'QUÁ LIỀU' };
  async function checkRx() {
    const box = $('#rxw'); if (!box) return;
    const ready = S.rx.filter(rxReady);
    if (!ready.length || ready.length !== S.rx.filter(r => !r.inactive).length) { S.warnings = []; box.innerHTML = ''; return; }
    let r; try { r = await App.api(`${A}/encounters/${S.id}/check-rx`, 'POST', { items: ready.map(rxItem) }); } catch { return; }
    S.warnings = r.warnings;
    box.innerHTML = r.warnings.length ? `<div class="card" role="alert" style="border-left:4px solid var(--bad);background:var(--bad-bg)"><h3 style="color:var(--bad)">${App.icon('alert-triangle')} Cảnh báo kê đơn</h3>
      ${r.warnings.map(w => `<div style="margin-bottom:8px"><span class="tag ${WARN_CLASS[w.severity] || 'warn'}">${E(WARN_KIND[w.kind] || w.kind)}</span> <b>${E(w.message)}</b>
        ${w.blocking ? `<br><input data-reason="${E(w.key)}" placeholder="Lý do vẫn kê (bắt buộc, được ghi lại)" style="width:100%;margin-top:4px">` : ''}</div>`).join('')}</div>` : '';
  }
  async function prescribe() {
    if (!S.rx.length) return App.toast('Chưa có thuốc trong đơn', true);
    const inactive = S.rx.filter(r => r.inactive); if (inactive.length) return App.toast(`Thuốc ngừng sử dụng: ${inactive.map(r => r.name).join(', ')}. Hãy thay thế hoặc bỏ khỏi đơn`, true);
    if (!S.rx.every(rxReady)) return App.toast('Mỗi thuốc cần liều, số lần/ngày và số ngày', true);
    if (!S.dx.icd) return App.toast('Cần chọn chẩn đoán chính (ICD-10) trước khi kê đơn', true);
    await saveAll(true);
    const reasons = {};
    $$('[data-reason]').forEach(i => { if (i.value.trim()) reasons[i.dataset.reason] = i.value.trim(); });
    const body = { items: S.rx.map(rxItem), advice: $('#rxadv').value || undefined, followup_date: $('#cf').elements.followup_date.value || undefined, override_reasons: reasons };
    if ($('#dlv_on')?.checked) body.delivery = { requested: true, recipient_name: $('#dlv_name').value, phone: $('#dlv_phone').value, address: $('#dlv_addr').value, note: $('#dlv_note').value };
    let r = await App.api(`${A}/encounters/${S.id}/prescribe`, 'POST', body);
    if (r.needs_confirmation) {
      await checkRx();
      S.warnings.filter(w => w.blocking).forEach(w => { const i = $(`[data-reason="${w.key}"]`); if (i && reasons[w.key]) i.value = reasons[w.key]; });
      const first = $('[data-reason]'); if (first) first.focus();
      return App.toast('Cần nhập lý do cho các cảnh báo trước khi kê đơn', true);
    }
    if (r.ok) { App.toast('Đã kê đơn'); S.rx = []; refresh(); }
  }

  // ---- Giấy nghỉ ốm / chuyển tuyến
  function renderDocs() {
    const docs = S.d.documents, lock = S.lock;
    $('#docs').innerHTML = `${docs.length ? `<div class="table-wrap"><table><thead><tr><th>Số</th><th>Loại</th><th>Trạng thái</th><th></th></tr></thead><tbody>${docs.map(x => `<tr><td>${E(x.code)}</td><td>${x.doc_type === 'sick_leave' ? 'Giấy nghỉ ốm' : 'Giấy chuyển tuyến'}</td>
      <td><span class="tag ${x.status === 'issued' ? 'ok' : 'bad'}">${x.status === 'issued' ? 'Đã cấp' : 'Đã hủy'}</span></td>
      <td><a href="${A}/documents/${E(x.id)}/print" target="_blank" rel="noopener">${App.icon('printer', 14)} In</a>
        ${x.status === 'issued' ? ` <button type="button" class="ghost" data-sg="${E(x.id)}">${App.icon('key', 14)} Ký số (mô phỏng)</button> <button type="button" class="ghost" data-dc="${E(x.id)}">${App.icon('x', 14)} Hủy</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0 0 8px">Chưa cấp giấy.</p>'}
      ${S.d.encounter.dx_primary_icd ? `<details><summary><b>${App.icon('plus', 14)} Cấp giấy mới</b></summary>
        <form id="slf" class="form-grid" style="margin:8px 0"><h4 style="grid-column:1/-1;margin:0">Giấy nghỉ ốm</h4><label>Từ ngày<input name="from_date" type="date" required></label><label>Đến ngày<input name="to_date" type="date" required></label>
          <label>Đơn vị làm việc<input name="employer" required></label><label style="grid-column:1/-1">Ghi chú<input name="note"></label><div><button class="pri">${App.icon('check')} Cấp giấy nghỉ ốm</button></div></form>
        <form id="rff" class="form-grid" style="margin:8px 0"><h4 style="grid-column:1/-1;margin:0">Giấy chuyển tuyến</h4><label>Nơi chuyển đến<input name="to_facility" required></label><label>Mã cơ sở nhận (BHYT, 5 số)<input name="to_facility_code" maxlength="5"></label>
          <label>Phương tiện<input name="transport"></label><label style="grid-column:1/-1">Lý do chuyển tuyến<input name="reason" required></label><label style="grid-column:1/-1">Tóm tắt (tự điền từ bệnh án nếu bỏ trống)<textarea name="summary" rows="2"></textarea></label>
          <div><button class="pri">${App.icon('check')} Cấp giấy chuyển tuyến</button></div></form></details>` : '<p class="muted" style="margin:0">Cần có chẩn đoán chính trước khi cấp giấy.</p>'}`;
    $$('[data-dc]').forEach(b => b.addEventListener('click', async () => { const reason = prompt('Lý do hủy giấy:'); if (!reason) return; await App.api(`${A}/documents/${b.dataset.dc}/cancel`, 'POST', { reason }); refresh(); }));
    $$('[data-sg]').forEach(b => b.addEventListener('click', async () => { const r = await App.api(`${A}/documents/${b.dataset.sg}/sign`, 'POST'); App.toast(r.note); }));
    const issue = async (form, type) => {
      let body = { doc_type: type, ...App.form(form) }; Object.keys(body).forEach(k => body[k] === '' && delete body[k]);
      let r = await App.api(`${A}/encounters/${S.id}/documents`, 'POST', body);
      if (r.needs_confirmation && confirm(`${r.warning}. Vẫn cấp giấy?`)) r = await App.api(`${A}/encounters/${S.id}/documents`, 'POST', { ...body, confirm_overlap: true });
      if (r.id) { App.toast(`Đã cấp giấy ${r.code}`); refresh(); }
    };
    const sl = $('#slf'); if (sl) sl.addEventListener('submit', (ev) => { ev.preventDefault(); issue(sl, 'sick_leave'); });
    const rf = $('#rff'); if (rf) rf.addEventListener('submit', (ev) => { ev.preventDefault(); issue(rf, 'referral'); });
  }

  // ---- Tệp đính kèm
  const fileB64 = (blob) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(blob); });
  function renderAtts() {
    const list = S.d.attachments || [];
    $('#atts').innerHTML = `${list.length ? `<div class="table-wrap"><table><thead><tr><th>Tên tệp</th><th class="num">Dung lượng</th><th></th></tr></thead><tbody>${list.map(a => `<tr><td>${E(a.name)}</td><td class="num">${E((a.size / 1048576).toFixed(2))} MB</td>
      <td><a href="${A}/attachments/${E(a.id)}/download">${App.icon('download', 14)} Tải về</a> <button type="button" class="ghost" data-ad="${E(a.id)}">${App.icon('trash', 14)} Xóa</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0 0 8px">Chưa có tệp.</p>'}
      <div class="toolbar"><input type="file" id="atf" accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.dcm,.txt,.csv,.docx,.xlsx"><button type="button" id="atgo">${App.icon('upload')} Tải lên</button><span id="atp" class="muted"></span></div>
      <p class="muted" style="margin:0">Tối đa 20 MB. Định dạng: PDF, ảnh, DICOM, văn bản, Word, Excel. Tệp được mã hóa khi lưu; mỗi lần xem/tải được ghi nhật ký.</p>`;
    $$('[data-ad]').forEach(b => b.addEventListener('click', async () => { const reason = prompt('Lý do xóa tệp:'); if (!reason) return; await App.api(`${A}/attachments/${b.dataset.ad}/delete`, 'POST', { reason }); refresh(); }));
    $('#atgo').addEventListener('click', async () => {
      const f = $('#atf').files[0]; if (!f) return App.toast('Chọn tệp trước', true);
      const init = await App.api(`${A}/encounters/${S.id}/attachments`, 'POST', { name: f.name, size: f.size });
      for (let n = 0; n < init.parts; n++) {
        $('#atp').textContent = `Đang tải ${n + 1}/${init.parts}…`;
        await App.api(`${A}/attachments/${init.id}/parts/${n}`, 'PUT', { data: await fileB64(f.slice(n * init.part_size, (n + 1) * init.part_size)) });
      }
      await App.api(`${A}/attachments/${init.id}/complete`, 'POST', {}); App.toast('Đã tải lên'); refresh();
    });
  }

  // ---- Thanh thao tác
  function renderFoot() {
    const e = S.d.encounter, foot = $('#foot');
    if (S.lock) {
      foot.innerHTML = `<h3>Bổ sung và ký</h3>${S.d.addenda.map(a => `<p style="margin:4px 0"><b>${E(App.date(a.at))} ${E(a.by_name)}:</b> ${E(a.content)} <i class="muted">(${E(a.reason)})</i></p>`).join('')}
        <form id="af" class="form-grid" style="grid-template-columns:1fr 2fr auto;align-items:end"><label>Lý do<input name="reason" required></label><label>Nội dung bổ sung<input name="content" required></label><button>${App.icon('plus')} Thêm bổ sung</button></form>
        <div class="toolbar" style="margin:10px 0 0">${e.status === 'completed' ? `<button id="sign" class="pri">${App.icon('key')} Ký bệnh án</button>` : '<span class="tag ok">Đã ký</span>'}
          <button type="button" id="ver" class="ghost">${App.icon('shield')} Kiểm tra toàn vẹn</button></div>`;
      $('#af').addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api(`${A}/encounters/${S.id}/addendum`, 'POST', App.form(ev.target)); App.toast('Đã thêm bổ sung'); refresh(); });
      const sg = $('#sign'); if (sg) sg.addEventListener('click', async () => { await App.api(`${A}/encounters/${S.id}/sign`, 'POST'); App.toast('Đã ký bệnh án'); refresh(); });
      $('#ver').addEventListener('click', async () => { const r = await App.api(`${A}/encounters/${S.id}/verify`); App.toast(r.signed ? (r.valid ? 'Bệnh án nguyên vẹn, chữ ký hợp lệ' : 'CẢNH BÁO: nội dung đã thay đổi sau khi ký') : 'Bệnh án chưa ký', !r.valid && r.signed); });
      return;
    }
    foot.innerHTML = `<div class="toolbar" style="margin:0"><span id="savestat" class="muted">Tự lưu nháp mỗi 30 giây</span><span class="grow"></span>
      <button type="button" id="save">${App.icon('save')} Lưu bệnh án</button><button type="button" class="pri" id="fin">${App.icon('check')} Kết thúc khám</button></div>`;
    $('#save').addEventListener('click', async () => { await saveAll(false); });
    $('#fin').addEventListener('click', async () => {
      if (!S.dx.icd) return App.toast('Cần chẩn đoán chính (ICD-10) để kết thúc khám', true);
      if (!await saveAll(true)) return;
      const r = await App.api(`${A}/encounters/${S.id}/finish`, 'POST', {});
      if (r.ok) { try { localStorage.removeItem(draftKey()); } catch { /* bỏ qua */ } App.toast('Đã kết thúc khám'); clearTimers(); await openEncounter(S.id); loadQueue(); }
    });
  }

  async function showRevisions() {
    const r = await App.api(`${A}/encounters/${S.id}/revisions`);
    const names = { reason: 'Lý do khám', history: 'Bệnh sử', exam: 'Khám', conclusion: 'Kết luận', vitals: 'Sinh hiệu', dx_primary_icd: 'Chẩn đoán', disposition: 'Hướng xử trí', followup_date: 'Ngày tái khám' };
    const tgt = $('#draftbox');
    tgt.innerHTML = `<div class="card"><div class="toolbar"><h3 style="margin:0">${App.icon('clock')} Lịch sử chỉnh sửa (${r.revisions.length} phiên bản)</h3><span class="grow"></span><button class="ghost" id="hx">${App.icon('x')} Đóng</button></div>
      ${r.revisions.length ? `<div class="table-wrap"><table><thead><tr><th>Lúc</th><th>Người sửa</th><th>Trường</th><th>Giá trị trước đó</th></tr></thead><tbody>${r.revisions.slice().reverse().map(x => `<tr><td>${E(App.date(x.at))}</td><td>${E(x.by_name)}</td>
        <td>${E(x.fields.split(',').map(f => names[f.replace('copy:', '')] || f).join(', '))}</td><td class="muted">${E(Object.entries(x.before).map(([k, v]) => `${names[k] || k}: ${typeof v === 'object' ? JSON.stringify(v) : v ?? ''}`).join(' | ')).slice(0, 300)}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có chỉnh sửa', 'clock')}</div>`;
    $('#hx').addEventListener('click', () => { tgt.innerHTML = ''; });
    tgt.scrollIntoView({ block: 'nearest' });
  }

  // ---------------------------------------------------------------- Lưu
  async function saveVitals() {
    const vf = $('#vf'); const f = App.form(vf); const body = {}; for (const [k] of VITALS) body[k] = f[k];
    let r = await App.api(`${A}/encounters/${S.id}/vitals`, 'PUT', body);
    if (r.needs_confirmation) { if (!confirm('Giá trị bất thường:\n' + r.issues.join('\n') + '\nVẫn lưu?')) return false; r = await App.api(`${A}/encounters/${S.id}/vitals`, 'PUT', { ...body, confirm: true }); }
    if (r.ok) {
      Object.assign(S.d.encounter.vitals, r.vitals);
      $('#bmi').innerHTML = `BMI: <b>${E(r.vitals.bmi ?? '—')}</b> ${r.vitals.bp_class ? `· HA: <b>${E({ normal: 'bình thường', elevated: 'cao nhẹ', high: 'tăng huyết áp', crisis: 'cơn tăng HA' }[r.vitals.bp_class])}</b>` : ''} ${(r.vitals.flags || []).map(x => `<span class="tag bad">${E({ temp: 'sốt/hạ nhiệt', spo2: 'SpO₂ thấp', pulse: 'mạch bất thường', bp: 'HA cao' }[x] || x)}</span>`).join(' ')}`;
      App.toast('Đã lưu sinh hiệu');
    }
    return !!r.ok;
  }
  async function saveAll(quiet) {
    if (S.lock) return true;
    try {
      const b = basicVals(), c = App.form($('#cf')), vf = App.form($('#vf'));
      const body = { reason: b.reason, history: b.history, conclusion: c.conclusion, disposition: c.disposition || '', followup_date: c.followup_date || '',
        dx_primary_icd: S.dx.icd || '', dx_secondary: S.sec.map(x => ({ icd: x.icd, text: x.text })) };
      await App.api(`${A}/encounters/${S.id}`, 'PUT', body);
      collectTplValues();
      const st = { form_data: S.form, template_id: S.tpl ? S.tpl.id : null };
      if (Object.keys(S.exam).length || S.d.encounter.exam_json) st.exam_json = S.exam;   // không ghi đè phần khám dạng chữ cũ khi chưa dùng hệ cơ quan
      if (vf.pregnancy !== undefined) st.pregnancy = vf.pregnancy || null;
      await App.api(`${A}/encounters/${S.id}/structured`, 'PUT', st);
      const v = S.d.encounter.vitals || {}; if (VITALS.some(([k]) => (vf[k] ?? null) !== (v[k] ?? null))) { if (!await saveVitals()) return false; }
      S.dirty = false; try { localStorage.removeItem(draftKey()); } catch { /* bỏ qua */ }
      const st2 = $('#savestat'); if (st2) st2.textContent = `Đã lưu lúc ${new Date().toLocaleTimeString('vi-VN')}`;
      if (!quiet) App.toast('Đã lưu bệnh án');
      return true;
    } catch { return false; }
  }
  async function refresh() { await saveAll(true); await openEncounter(S.id); }

  await loadQueue();
  const cur = !ws.isConnected ? null : (loadQueue.rows || []).find(v => v.status === 'examining' && v.encounter_id);   // tiếp tục ca đang khám
  if (cur) { await openEncounter(cur.encounter_id); loadQueue(); }
});
