// Tab "Sơ đồ răng & hình vẽ" (KB-07): sơ đồ răng FDI theo từng mặt răng, lịch sử tình trạng răng, hình vẽ chú thích trên hình giải phẫu, in.
// Sơ đồ SVG do máy chủ dựng (mỗi mặt răng có data-t, data-s); trang này gắn sự kiện bấm, không dùng onclick nội tuyến.
App.view('clin_dental', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const $ = (s, r = el) => r.querySelector(s);
  const $$ = (s, r = el) => [...r.querySelectorAll(s)];
  const meta = await App.api(`${A}/dental/meta`);
  const isDoctor = App.hasRole('doctor');
  const S = { pid: null, patient: null, encId: null, dentition: 'permanent', staged: [], sel: null, strokes: [], labels: [], base: meta.bases[0].key, color: 'red' };
  const condLabel = Object.fromEntries(meta.conditions.map(c => [c.key, c.label]));

  el.innerHTML = `<form id="sf" class="toolbar"><input name="q" placeholder="Tìm bệnh nhân: họ tên, mã hoặc số điện thoại" required minlength="2" style="min-width:300px">
    <button class="pri">${App.icon('search')} Tìm</button><select id="enc" aria-label="Lượt khám đang mở để ghi nhận" ${isDoctor ? '' : 'hidden'}></select></form>
    <div id="found"></div><div id="work"></div>`;
  await loadOpen();
  $('#sf').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const rows = await App.api(`${A}/records?q=${encodeURIComponent(App.form(ev.target).q)}`);
    $('#found').innerHTML = `<div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Mã</th><th>Họ tên</th><th>Ngày sinh</th><th></th></tr></thead><tbody>${rows.map(p =>
      `<tr><td>${E(p.code)}</td><td><b>${E(p.full_name)}</b></td><td>${E(p.dob)}</td><td><button data-id="${E(p.id)}" data-name="${E(p.full_name)}">${App.icon('eye', 14)} Mở sơ đồ</button></td></tr>`).join('')}</tbody></table></div>`
      : App.empty('Không tìm thấy bệnh nhân trong phạm vi của bạn', 'search')}</div>`;
    $$('button[data-id]', $('#found')).forEach(b => b.addEventListener('click', () => { S.pid = Number(b.dataset.id); S.patient = b.dataset.name; S.staged = []; S.sel = null; open(); }));
  });

  async function loadOpen() {
    if (!isDoctor) return;
    const q = await App.api(`${A}/queue?all=1`);
    const mine = q.filter(x => x.encounter_id && x.status === 'examining');
    $('#enc').innerHTML = `<option value="">Chọn lượt khám đang mở để ghi…</option>${mine.map(x => `<option value="${E(x.encounter_id)}" data-p="${E(x.patient_id)}" data-n="${E(x.full_name)}">${E(x.code)} - ${E(x.full_name)}</option>`).join('')}`;
    if (mine.length) { $('#enc').value = mine[0].encounter_id; S.encId = Number(mine[0].encounter_id); S.pid = mine[0].patient_id; S.patient = mine[0].full_name; open(); }
    else $('#work').innerHTML = App.empty('Tìm bệnh nhân hoặc chọn lượt khám đang mở để xem sơ đồ răng', 'clipboard-list');
    $('#enc').addEventListener('change', (ev) => {
      S.encId = Number(ev.target.value) || null;
      const o = ev.target.selectedOptions[0];
      if (S.encId && o.dataset.p) { S.pid = Number(o.dataset.p); S.patient = o.dataset.n; S.staged = []; open(); }
    });
  }

  async function open() {
    const d = await App.api(`${A}/patients/${S.pid}/dental?dentition=${S.dentition}`);
    const canWrite = isDoctor && S.encId;
    $('#work').innerHTML = `<div class="card"><h3>${App.icon('clipboard-list')} ${E(S.patient)}</h3>
      <div class="toolbar"><div class="tabs" role="tablist" style="margin:0"><button data-d="permanent" class="${S.dentition === 'permanent' ? 'on' : ''}">Người lớn</button><button data-d="primary" class="${S.dentition === 'primary' ? 'on' : ''}">Trẻ em (răng sữa)</button></div>
        <span class="muted">Bấm vào mặt răng để chọn. Răng cả hàm (mất, nhổ, implant, bọc sứ, điều trị tủy) chọn vạch ngoài răng.</span></div>
      <div id="chart" style="overflow-x:auto">${d.svg}</div>
      ${canWrite ? `<form id="mk" class="form-grid" style="margin-top:8px"><label>Răng - mặt<input id="sel" readonly placeholder="Chưa chọn"></label>
        <label>Tình trạng<select name="condition">${meta.conditions.map(c => `<option value="${E(c.key)}" data-whole="${c.whole ? 1 : 0}">${E(c.label)}</option>`).join('')}</select></label>
        <label>Thủ thuật / ghi chú<input name="procedure" maxlength="200"></label>
        <div class="toolbar" style="align-self:end"><button class="pri" type="submit">${App.icon('plus', 14)} Thêm vào danh sách</button></div></form>
        <div id="staged"></div>` : `<p class="muted">${isDoctor ? 'Chọn một lượt khám đang mở ở trên để ghi nhận tình trạng răng.' : 'Chỉ bác sĩ được ghi nhận.'}</p>`}
      </div>
      <div class="card"><h3>Lịch sử tình trạng răng</h3>${d.history.length ? `<div class="table-wrap"><table><thead><tr><th>Lúc</th><th>Răng</th><th>Mặt</th><th>Tình trạng</th><th>Ghi chú</th><th>Người ghi</th><th></th></tr></thead><tbody>${d.history.map(h =>
        `<tr ${h.voided_at ? 'style="opacity:.55;text-decoration:line-through"' : ''}><td>${E(String(h.at).slice(0, 16))}</td><td>${E(h.tooth)}</td><td>${E(meta.surfaces[h.surface])}</td><td>${E(condLabel[h.condition])}</td><td>${E(h.procedure_note || h.note || '')}</td><td>${E(h.by_name)}</td>
        <td>${!h.voided_at && isDoctor ? `<button class="ghost btn-icon" data-void="${E(h.id)}" title="Vô hiệu dấu này" aria-label="Vô hiệu dấu này">${App.icon('x', 14)}</button>` : (h.void_reason ? E(h.void_reason) : '')}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có ghi nhận tình trạng răng', 'clipboard-list')}</div>
      <div id="draw"></div>`;
    $$('.tabs button[data-d]').forEach(b => b.addEventListener('click', () => { S.dentition = b.dataset.d; open(); }));
    $$('#chart [data-t]').forEach(n => n.addEventListener('click', () => {
      S.sel = { tooth: n.dataset.t, surface: n.dataset.s };
      const inp = $('#sel'); if (inp) inp.value = `${S.sel.tooth} - ${meta.surfaces[S.sel.surface]}`;
      $$('#chart [data-t]').forEach(x => { x.style.outline = ''; });
      $$(`#chart [data-t="${S.sel.tooth}"][data-s="${S.sel.surface}"]`).forEach(x => { x.style.stroke = 'var(--brand)'; x.style.strokeWidth = '2.5'; });
    }));
    $$('button[data-void]').forEach(b => b.addEventListener('click', async () => {
      const reason = prompt('Lý do vô hiệu dấu răng này?'); if (!reason) return;
      await App.api(`${A}/dental/${b.dataset.void}/void`, 'POST', { reason }); App.toast('Đã vô hiệu'); open();
    }));
    const mk = $('#mk');
    if (mk) {
      mk.addEventListener('submit', (ev) => {
        ev.preventDefault();
        if (!S.sel) return App.toast('Chọn mặt răng trên sơ đồ trước', true);
        const f = App.form(mk), whole = mk.elements.condition.selectedOptions[0].dataset.whole === '1';
        S.staged.push({ tooth: S.sel.tooth, surface: whole ? 'W' : (S.sel.surface === 'W' ? 'W' : S.sel.surface), condition: f.condition, procedure: f.procedure || undefined });
        renderStaged();
      });
      renderStaged();
    }
    renderDraw();
  }
  function renderStaged() {
    const box = $('#staged'); if (!box) return;
    box.innerHTML = S.staged.length ? `<div class="table-wrap"><table><thead><tr><th>Răng</th><th>Mặt</th><th>Tình trạng</th><th></th></tr></thead><tbody>${S.staged.map((m, i) => `<tr><td>${E(m.tooth)}</td><td>${E(meta.surfaces[m.surface])}</td><td>${E(condLabel[m.condition])}</td>
      <td><button class="ghost btn-icon" data-rm="${i}" title="Bỏ dòng" aria-label="Bỏ dòng">${App.icon('x', 14)}</button></td></tr>`).join('')}</tbody></table></div>
      <div class="toolbar"><button class="pri" id="savemk">${App.icon('save')} Lưu ${S.staged.length} dấu vào bệnh án</button></div>` : '';
    $$('[data-rm]', box).forEach(b => b.addEventListener('click', () => { S.staged.splice(Number(b.dataset.rm), 1); renderStaged(); }));
    const sv = $('#savemk', box);
    if (sv) sv.addEventListener('click', async () => { await App.api(`${A}/encounters/${S.encId}/dental`, 'POST', { marks: S.staged }); S.staged = []; App.toast('Đã lưu'); open(); });
  }

  // ---- Hình vẽ minh họa
  async function renderDraw() {
    const box = $('#draw'); if (!S.encId && !isDoctor) { box.innerHTML = ''; return; }
    const list = S.encId ? await App.api(`${A}/encounters/${S.encId}/drawings`) : [];
    const base = meta.bases.find(b => b.key === S.base);
    box.innerHTML = `<div class="card"><h3>${App.icon('edit')} Hình vẽ minh họa trong bệnh án</h3>${S.encId ? `
      <div class="toolbar"><select id="base" aria-label="Hình nền">${meta.bases.map(b => `<option value="${E(b.key)}" ${b.key === S.base ? 'selected' : ''}>${E(b.label)}</option>`).join('')}</select>
        <select id="col" aria-label="Màu nét">${meta.colors.map(c => `<option value="${E(c)}" ${c === S.color ? 'selected' : ''}>${E({ red: 'Đỏ', blue: 'Xanh dương', green: 'Xanh lá', black: 'Đen' }[c])}</option>`).join('')}</select>
        <input id="ttl" placeholder="Tiêu đề hình" maxlength="100"><input id="lbl" placeholder="Chú thích (bấm vào hình để đặt)" maxlength="60">
        <button class="ghost" id="undo">${App.icon('arrow-left', 14)} Hoàn tác</button><button class="pri" id="savedr">${App.icon('save')} Lưu hình</button></div>
      <svg id="cv" viewBox="0 0 100 140" style="width:100%;max-width:300px;touch-action:none;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);color:var(--muted);cursor:crosshair" role="img" aria-label="Vùng vẽ">${base.svg}<g id="ink"></g></svg>`
      : '<p class="muted">Chọn lượt khám đang mở để vẽ.</p>'}
      <div class="toolbar" style="margin-top:10px">${list.map(d => `<figure style="margin:0;max-width:160px"><div>${d.svg}</div><figcaption class="muted">${E(d.title || d.base_label)}<br>${E(d.by_name || '')}</figcaption></figure>`).join('')}</div>
      ${S.encId ? `<a href="${A}/encounters/${S.encId}/dental/print" target="_blank" rel="noopener"><button type="button" class="ghost">${App.icon('printer', 14)} In sơ đồ và hình vẽ</button></a>` : ''}</div>`;
    if (!S.encId) return;
    box.querySelector('#base').addEventListener('change', (ev) => { S.base = ev.target.value; S.strokes = []; S.labels = []; renderDraw(); });
    box.querySelector('#col').addEventListener('change', (ev) => { S.color = ev.target.value; });
    const cv = box.querySelector('#cv'), ink = box.querySelector('#ink'), COL = { red: 'var(--bad)', blue: 'var(--info)', green: 'var(--ok)', black: 'var(--text)' };
    const pt = (ev) => { const r = cv.getBoundingClientRect(); return [Math.round((ev.clientX - r.left) / r.width * 1000) / 10, Math.round((ev.clientY - r.top) / r.height * 1400) / 10]; };
    const paint = () => {
      ink.innerHTML = S.strokes.map(s => `<polyline fill="none" stroke="${COL[s.color]}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" points="${s.pts.map(p => p.join(',')).join(' ')}"/>`).join('') +
        S.labels.map(l => `<text x="${l.x}" y="${l.y}" font-size="4.5" fill="currentColor" style="fill:var(--text)">${E(l.text)}</text>`).join('');
    };
    let cur = null, moved = false;
    cv.addEventListener('pointerdown', (ev) => { cv.setPointerCapture(ev.pointerId); cur = { color: S.color, w: 1.2, pts: [pt(ev)] }; S.strokes.push(cur); moved = false; });
    cv.addEventListener('pointermove', (ev) => { if (!cur) return; const p = pt(ev); const l = cur.pts[cur.pts.length - 1]; if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) > 0.6 && cur.pts.length < 500) { cur.pts.push(p); moved = true; paint(); } });
    cv.addEventListener('pointerup', (ev) => {
      if (!cur) return;
      if (!moved) { S.strokes.pop(); const t = box.querySelector('#lbl').value.trim(); if (t) { const p = pt(ev); S.labels.push({ x: p[0], y: p[1], text: t }); box.querySelector('#lbl').value = ''; } }
      cur = null; paint();
    });
    box.querySelector('#undo').addEventListener('click', () => { if (S.labels.length && !S.strokes.length) S.labels.pop(); else S.strokes.pop(); paint(); });
    box.querySelector('#savedr').addEventListener('click', async () => {
      if (!S.strokes.length && !S.labels.length) return App.toast('Hình vẽ trống', true);
      await App.api(`${A}/encounters/${S.encId}/drawings`, 'POST', { base: S.base, title: box.querySelector('#ttl').value || undefined, strokes: S.strokes.filter(s => s.pts.length >= 2), labels: S.labels });
      S.strokes = []; S.labels = []; App.toast('Đã lưu hình vẽ'); renderDraw();
    });
    paint();
  }
});
