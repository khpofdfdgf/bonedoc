// Tab "Xét nghiệm & CĐHA": kỹ thuật viên nhận mẫu, nhập/trả kết quả; bác sĩ xem kết quả và cảnh báo nguy kịch.
// Khoảng tham chiếu bỏ trống sẽ được điền theo giới và tuổi của bệnh nhân.
App.view('clin_lab', async (el, App) => {
  const E = App.esc, A = '/api/clinical/lab';
  const tech = App.hasRole('technician'), doctor = App.hasRole('doctor');
  const STAGES = { ordered: 'Chờ lấy mẫu', collected: 'Đã lấy mẫu', in_progress: 'Đang làm', resulted: 'Chờ duyệt', approved: 'Đã trả kết quả' };
  const FLAG = { N: '', L: '↓ thấp', H: '↑ cao', LL: '↓↓ NGUY KỊCH', HH: '↑↑ NGUY KỊCH', A: 'bất thường' };
  const GENDER = { male: 'Nam', female: 'Nữ', other: 'Khác', M: 'Nam', F: 'Nữ' };
  const f = { date: '', stage: '', category: '', q: '' };
  const $ = (s, r = el) => r.querySelector(s);

  async function load() {
    const qs = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const [rows, alerts] = await Promise.all([App.api(`${A}/worklist?${qs}`), doctor ? App.api(`${A}/alerts?open=1`) : []]);
    const cnt = (s) => rows.filter(o => o.stage === s).length;
    el.innerHTML = `${alerts.length ? `<div class="card" role="alert" style="border-left:4px solid var(--bad);background:var(--bad-bg)"><h3 style="color:var(--bad)">${App.icon('alert-triangle')} Kết quả nguy kịch cần xử trí</h3>
        ${alerts.map(a => `<p style="margin:4px 0"><b>${E(a.message)}</b> <button class="ghost" data-ack="${E(a.id)}">${App.icon('check', 14)} Đã xem</button></p>`).join('')}</div>` : ''}
      <div class="stats"><div class="stat"><span class="label">Chờ lấy mẫu</span><span class="value">${cnt('ordered')}</span></div><div class="stat"><span class="label">Đang thực hiện</span><span class="value">${cnt('collected') + cnt('in_progress')}</span></div>
        <div class="stat"><span class="label">Chờ duyệt</span><span class="value">${cnt('resulted')}</span></div><div class="stat"><span class="label">Đã trả kết quả</span><span class="value">${cnt('approved')}</span></div></div>
      <div class="toolbar"><input id="fq" placeholder="Tìm tên, mã BN, dịch vụ, mã mẫu" value="${E(f.q)}" style="min-width:240px"><input type="date" id="fd" value="${E(f.date)}" aria-label="Ngày chỉ định">
        <select id="fs" aria-label="Trạng thái"><option value="">Mọi trạng thái</option>${Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${f.stage === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <select id="fc" aria-label="Nhóm"><option value="">Xét nghiệm + CĐHA</option><option value="lab" ${f.category === 'lab' ? 'selected' : ''}>Xét nghiệm</option><option value="imaging" ${f.category === 'imaging' ? 'selected' : ''}>CĐHA</option></select>
        <button class="ghost" id="rf">${App.icon('refresh')} Làm mới</button><span class="grow"></span><button class="ghost" id="mwl">${App.icon('scan')} Danh sách chờ chụp (DICOM, mô phỏng)</button></div>
      <div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Mã BN</th><th>Họ tên</th><th class="num">Năm sinh</th><th>Giới</th><th>Chỉ định</th><th>Ghi chú / CĐ sơ bộ</th><th>Mã vạch</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${rows.map(o => `<tr><td>${E(o.patient_code)}</td><td><b>${E(o.full_name)}</b></td><td class="num">${E(o.birth_year)}</td><td>${E(GENDER[o.gender] || '')}</td><td>${E(o.service_name)} <span class="muted">${o.category === 'imaging' ? 'CĐHA' : 'XN'}</span></td>
        <td>${E([o.order_note, o.dx_hint].filter(Boolean).join(' · '))}</td><td>${E(o.sample_code || o.order_barcode || '')}</td>
        <td><span class="tag ${o.critical ? 'bad' : o.stage === 'approved' ? 'ok' : 'warn'}">${E(STAGES[o.stage] || o.stage)}</span></td>
        <td>${tech && o.stage === 'ordered' ? `<button data-collect="${E(o.id)}">${App.icon('flask', 14)} Nhận mẫu</button>` : ''}
            ${tech && o.stage === 'collected' ? `<button data-start="${E(o.id)}">${App.icon('timer', 14)} Bắt đầu</button>` : ''}
            ${tech && ['collected', 'in_progress', 'resulted'].includes(o.stage) ? `<button data-result="${E(o.id)}" data-cat="${E(o.category)}" data-pid="${E(o.patient_code)}" class="pri">${App.icon('edit', 14)} Nhập kết quả</button>` : ''}
            ${tech && o.stage === 'resulted' ? `<button data-approve="${E(o.id)}">${App.icon('check', 14)} Duyệt</button>` : ''}
            ${o.stage === 'approved' ? `<button data-view="${E(o.id)}">${App.icon('eye', 14)} Xem</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có chỉ định phù hợp', 'flask')}</div>
      <div id="detail"></div>`;
    $('#fq').addEventListener('change', (e) => { f.q = e.target.value; load(); });
    $('#fd').addEventListener('change', (e) => { f.date = e.target.value; load(); });
    $('#fs').addEventListener('change', (e) => { f.stage = e.target.value; load(); });
    $('#fc').addEventListener('change', (e) => { f.category = e.target.value; load(); });
    $('#rf').addEventListener('click', load);
    $('#mwl').addEventListener('click', showMwl);
    const act = (attr, fn) => el.querySelectorAll(`[${attr}]`).forEach(b => b.addEventListener('click', () => fn(b)));
    act('data-ack', async (b) => { await App.api(`${A}/alerts/${b.dataset.ack}/ack`, 'POST', {}); load(); });
    act('data-collect', async (b) => { const r = await App.api(`${A}/${b.dataset.collect}/collect`, 'POST', {}); App.toast(`Đã nhận mẫu ${r.sample_code}`); load(); });
    act('data-start', async (b) => { await App.api(`${A}/${b.dataset.start}/start`, 'POST', {}); load(); });
    act('data-approve', async (b) => { await App.api(`${A}/${b.dataset.approve}/approve`, 'POST', {}); App.toast('Đã duyệt'); load(); });
    act('data-result', (b) => resultForm(b.dataset.result, b.dataset.cat));
    act('data-view', (b) => view(b.dataset.view));
  }

  async function showMwl() {
    const r = await App.api('/api/clinical/imaging/mwl');
    $('#detail').innerHTML = `<div class="card"><div class="toolbar" style="margin:0 0 8px"><h3 style="margin:0">${App.icon('scan')} Danh sách chờ chụp (DICOM Modality Worklist)</h3><span class="tag warn">mô phỏng</span></div>
      <p class="muted" style="margin-top:0">${E(r.note)}</p>
      ${r.items.length ? `<div class="table-wrap"><table><thead><tr><th>Mã tiếp nhận</th><th>Bệnh nhân</th><th>Sinh</th><th>Giới</th><th>Máy</th><th>Chỉ định</th><th>Lý do chụp</th></tr></thead><tbody>${r.items.map(i => `<tr><td>${E(i.AccessionNumber)}</td><td>${E(i.PatientName)} <span class="muted">${E(i.PatientID)}</span></td>
        <td>${E(i.PatientBirthDate)}</td><td>${E(i.PatientSex)}</td><td>${E(i.Modality)}</td><td>${E(i.RequestedProcedureDescription)}</td><td>${E(i.ReasonForTheRequestedProcedure)}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có chỉ định chờ chụp', 'scan')}</div>`;
  }

  function resultForm(id, cat, correct) {
    const d = $('#detail');
    d.innerHTML = `<form class="card" id="rf2"><h3>${App.icon('edit')} ${correct ? 'Bản đính chính' : 'Nhập kết quả'}</h3>
      ${correct ? '<label>Lý do đính chính<input name="reason" required style="width:100%"></label>' : ''}
      ${cat === 'lab' ? `<div class="table-wrap"><table><thead><tr><th>Chỉ số</th><th>Giá trị</th><th>Đơn vị</th><th>Tham chiếu thấp</th><th>Tham chiếu cao</th><th>Nguy kịch thấp</th><th>Nguy kịch cao</th><th></th></tr></thead><tbody id="vals"></tbody></table></div>
        <div class="toolbar" style="margin:8px 0"><button type="button" id="addv">${App.icon('plus', 14)} Thêm chỉ số</button><span class="muted">Bỏ trống khoảng tham chiếu để hệ thống điền theo giới và tuổi (nếu có trong danh mục).</span></div>`
        : '<label>Mô tả<textarea name="description" placeholder="Mô tả hình ảnh"></textarea></label>'}
      <label>Kết luận${cat === 'imaging' ? ' (bắt buộc)' : ''}<textarea name="conclusion" ${cat === 'imaging' ? 'required' : ''}></textarea></label>
      <div class="toolbar" style="margin:8px 0 0"><button class="pri">${App.icon('save')} Lưu kết quả</button><button type="button" class="ghost" id="cx">Hủy</button></div></form>`;
    const vals = $('#vals', d);
    const addRow = () => {
      if (!vals) return;
      const tr = document.createElement('tr');
      tr.innerHTML = ['name', 'value', 'unit', 'ref_low', 'ref_high', 'crit_low', 'crit_high'].map((n, i) => `<td><input name="${n}" ${i >= 3 ? 'type="number" step="any"' : ''} style="width:${i === 0 ? '150' : '84'}px" aria-label="${n}"></td>`).join('')
        + `<td><button type="button" class="btn-icon ghost" title="Bỏ dòng" aria-label="Bỏ dòng">${App.icon('trash', 14)}</button></td>`;
      tr.querySelector('button').addEventListener('click', () => tr.remove());
      vals.appendChild(tr);
    };
    addRow(); const av = $('#addv', d); if (av) av.addEventListener('click', addRow);
    $('#cx', d).addEventListener('click', () => { d.innerHTML = ''; });
    $('#rf2', d).addEventListener('submit', async (ev) => {
      ev.preventDefault(); const fm = ev.target; const body = { conclusion: fm.elements.conclusion.value, description: fm.elements.description?.value };
      if (correct) body.reason = fm.elements.reason.value;
      if (cat === 'lab') body.values = [...vals.querySelectorAll('tr')].map(r => Object.fromEntries([...r.querySelectorAll('input')].map(i => [i.name, i.value]))).filter(v => v.name);
      await App.api(`${A}/${id}/${correct ? 'correct' : 'result'}`, 'POST', body); App.toast('Đã lưu'); load();
    });
  }

  async function view(id) {
    const o = await App.api(`${A}/${id}`); const d = $('#detail');
    d.innerHTML = `<div class="card"><h3>${App.icon('file-medical')} ${E(o.service_name)} — ${E(o.full_name)} <span class="muted">(${E(o.sample_code || o.order_barcode || '')})</span></h3>
      ${(o.values || []).length ? `<div class="table-wrap"><table><thead><tr><th>Chỉ số</th><th class="num">Kết quả</th><th>Đơn vị</th><th>Tham chiếu</th><th>Cờ</th></tr></thead><tbody>${o.values.map(v => `<tr><td>${E(v.name)}</td><td class="num"><b ${v.flag !== 'N' ? 'style="color:var(--bad)"' : ''}>${E(v.value)}</b></td><td>${E(v.unit)}</td>
        <td>${E(v.ref_low ?? '')} - ${E(v.ref_high ?? '')}</td><td>${v.flag === 'N' ? '' : `<span class="tag ${v.flag.length === 2 ? 'bad' : 'warn'}">${E(FLAG[v.flag])}</span>`}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${o.description ? `<p>${E(o.description)}</p>` : ''}${o.conclusion ? `<p><b>Kết luận:</b> ${E(o.conclusion)}</p>` : ''}${o.result_text ? `<p>${E(o.result_text)}</p>` : ''}
      ${(o.corrections || []).map(c => `<p class="muted">Đính chính ${E(App.date(c.at))} bởi ${E(c.by_name)}: ${E(c.reason)}</p>`).join('')}
      ${tech && o.stage === 'approved' ? `<div class="toolbar" style="margin:8px 0 0"><button id="corr">${App.icon('edit', 14)} Đính chính</button></div>` : ''}</div>`;
    const cb = $('#corr', d); if (cb) cb.addEventListener('click', () => resultForm(id, o.category, true));
  }
  await load();
});
