// Tab "Đọc kết quả CĐHA" (KB-22): danh sách chỉ định hình ảnh, nhập mô tả/kết luận từ mẫu, duyệt (ký mô phỏng), liên kết PACS, xem ảnh DICOM.
// Trình xem DICOM tích hợp chỉ đọc DICOM không nén (little endian, 8/16 bit, đơn sắc); ảnh nén cần mở bằng PACS.
App.view('clin_imaging', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const $ = (s, r = el) => r.querySelector(s);
  const $$ = (s, r = el) => [...r.querySelectorAll(s)];
  const ST = { pending: ['warn', 'Chờ đọc'], draft: ['warn', 'Nháp'], approved: ['ok', 'Đã duyệt'] };
  const f = { status: '', q: '' };
  let tpl = [];

  async function list() {
    const rows = await App.api(`${A}/imaging/reports?status=${f.status}&q=${encodeURIComponent(f.q)}`);
    const n = (s) => rows.filter(x => x.report_status === s).length;
    el.innerHTML = `<div class="stats"><div class="stat"><span class="label">Chờ đọc</span><span class="value">${n('pending')}</span></div><div class="stat"><span class="label">Nháp</span><span class="value">${n('draft')}</span></div><div class="stat"><span class="label">Đã duyệt</span><span class="value">${n('approved')}</span></div></div>
      <form id="ff" class="toolbar"><input name="q" placeholder="Bệnh nhân, mã hoặc dịch vụ" value="${E(f.q)}"><select name="status" aria-label="Trạng thái"><option value="">Tất cả</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v[1]}</option>`).join('')}</select>
        <button class="pri">${App.icon('filter')} Lọc</button></form>
      <div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Lúc chỉ định</th><th>Bệnh nhân</th><th>Dịch vụ</th><th>Mã phiếu</th><th>Ảnh</th><th>Trạng thái</th><th></th></tr></thead><tbody>${rows.map(x =>
        `<tr><td>${E(String(x.created_at).slice(0, 16))}</td><td><b>${E(x.full_name)}</b> <span class="muted">${E(x.patient_code)}</span></td><td>${E(x.service_name)}</td><td>${E(x.accession || '')}</td><td>${E(x.studies)}</td>
        <td><span class="tag ${ST[x.report_status][0]}">${ST[x.report_status][1]}</span></td><td><button data-id="${E(x.id)}">${App.icon('edit', 14)} Mở</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có chỉ định cần đọc', 'camera')}</div>`;
    $('#ff').addEventListener('submit', (ev) => { ev.preventDefault(); Object.assign(f, App.form(ev.target)); list(); });
    $$('button[data-id]').forEach(b => b.addEventListener('click', () => detail(b.dataset.id)));
  }

  async function detail(id) {
    const d = await App.api(`${A}/imaging/${id}/report`);
    if (!tpl.length) tpl = await App.api(`${A}/imaging/templates`);
    const r = d.report, locked = d.report_status === 'approved';
    el.innerHTML = `<div class="toolbar"><button class="ghost" id="back">${App.icon('arrow-left')} Danh sách</button><span class="tag ${ST[d.report_status][0]}">${ST[d.report_status][1]}</span></div>
      <div class="card"><h3>${E(d.order.service_name)} - ${E(d.order.full_name)} <span class="muted">${E(d.order.patient_code)}</span></h3>
        <p class="muted">${d.order.dx_hint ? `Chẩn đoán sơ bộ: ${E(d.order.dx_hint)}. ` : ''}${d.order.order_note ? `Ghi chú chỉ định: ${E(d.order.order_note)}` : ''}</p>
        <form id="rf" class="form-grid" style="grid-template-columns:1fr">
          <label>Mẫu báo cáo<select name="template_key" ${locked ? 'disabled' : ''}><option value="">Chọn mẫu để điền sẵn…</option>${tpl.map(t => `<option value="${E(t.key)}">${E(t.name)} (${E(t.modality)})</option>`).join('')}</select></label>
          <label>Mô tả hình ảnh<textarea name="description" rows="6" ${locked ? 'readonly' : ''}>${E(r?.description || '')}</textarea></label>
          <label>Kết luận<textarea name="conclusion" rows="3" ${locked ? 'readonly' : ''}>${E(r?.conclusion || '')}</textarea></label>
          ${locked ? `<p class="muted">Duyệt bởi ${E(r.approved_by)} lúc ${E(String(r.approved_at).slice(0, 16))}. Chữ ký mô phỏng ${E(r.signature)} (chưa có giá trị pháp lý, cần nhà cung cấp chữ ký số).</p>`
            : `<div class="toolbar"><button class="pri" type="submit">${App.icon('save')} Lưu nháp</button><button type="button" id="ap" ${r ? '' : 'disabled'}>${App.icon('signature', 14)} Duyệt và ký</button></div>`}</form></div>
      <div class="card"><h3>${App.icon('camera')} Ảnh và PACS</h3>${d.studies.length ? `<div class="table-wrap"><table><thead><tr><th>Loại</th><th>Mã</th><th></th></tr></thead><tbody>${d.studies.map(s =>
        `<tr><td>${s.kind === 'pacs' ? 'PACS' : 'Tệp đính kèm'}</td><td>${E(s.study_uid || ('Tệp #' + s.attachment_id))}</td><td>${s.kind === 'pacs'
          ? (s.open_url ? `<a href="${E(s.open_url)}" target="_blank" rel="noopener noreferrer"><button type="button">${App.icon('external', 14)} Mở trên PACS</button></a>` : '<span class="muted">Chưa cấu hình URL PACS (quản trị)</span>')
          : `<button type="button" data-view="${E(s.attachment_id)}">${App.icon('eye', 14)} Xem ảnh</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Chưa liên kết ảnh.</p>'}
        <form id="sf" class="toolbar"><input name="study_uid" placeholder="Study Instance UID (ví dụ 1.2.840.113619...)" style="min-width:280px"><input name="attachment_id" type="number" min="1" placeholder="hoặc mã tệp đính kèm" style="width:190px">
          <button>${App.icon('link', 14)} Liên kết ảnh</button></form><div id="viewer"></div></div>`;
    $('#back').addEventListener('click', list);
    const form = $('#rf');
    form.elements.template_key.addEventListener('change', (ev) => {
      const t = tpl.find(x => x.key === ev.target.value); if (!t) return;
      if ((form.elements.description.value.trim() || form.elements.conclusion.value.trim()) && !confirm('Thay nội dung đang nhập bằng mẫu?')) return;
      form.elements.description.value = t.description; form.elements.conclusion.value = t.conclusion;
    });
    if (!locked) {
      form.addEventListener('submit', async (ev) => { ev.preventDefault(); const b = App.form(form); await App.api(`${A}/imaging/${id}/report`, 'POST', { template_key: b.template_key || undefined, description: b.description, conclusion: b.conclusion }); App.toast('Đã lưu nháp'); detail(id); });
      $('#ap').addEventListener('click', async () => {
        const b = App.form(form);
        await App.api(`${A}/imaging/${id}/report`, 'POST', { template_key: b.template_key || undefined, description: b.description, conclusion: b.conclusion });
        await App.api(`${A}/imaging/${id}/approve`, 'POST'); App.toast('Đã duyệt và ký'); detail(id);
      });
    }
    $('#sf').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const b = App.form(ev.target);
      const body = b.attachment_id ? { kind: 'attachment', attachment_id: Number(b.attachment_id) } : { kind: 'pacs', study_uid: b.study_uid };
      await App.api(`${A}/imaging/${id}/studies`, 'POST', body); App.toast('Đã liên kết'); detail(id);
    });
    $$('button[data-view]').forEach(b => b.addEventListener('click', () => viewImage(b.dataset.view)));
  }

  // ---- Trình xem DICOM tối giản: Explicit/Implicit VR little endian không nén, 8/16 bit đơn sắc; có chỉnh cửa sổ (WC/WW).
  async function viewImage(attId) {
    const box = $('#viewer');
    const res = await fetch(`${A}/attachments/${attId}/download`, { headers: { 'X-Requested-With': 'clinic' }, credentials: 'same-origin' });
    if (!res.ok) { box.innerHTML = '<p class="muted">Không tải được tệp.</p>'; return; }
    const buf = await res.arrayBuffer(), type = res.headers.get('content-type') || '';
    if (/^image\/(png|jpeg|webp|gif)/.test(type)) {
      const url = URL.createObjectURL(new Blob([buf], { type }));
      box.innerHTML = `<img src="${url}" alt="Ảnh chẩn đoán" style="max-width:100%;max-height:560px;background:#000;margin-top:8px">`; return;
    }
    const img = parseDicom(buf);
    if (img.error) { box.innerHTML = `<p class="muted">${E(img.error)}</p>`; return; }
    box.innerHTML = `<div class="toolbar" style="margin-top:8px"><label>Độ sáng (WC)<input id="wc" type="range" min="${img.min}" max="${img.max}" value="${img.wc}"></label><label>Tương phản (WW)<input id="ww" type="range" min="1" max="${Math.max(2, img.max - img.min)}" value="${img.ww}"></label><span class="muted">${E(img.rows)} x ${E(img.cols)}</span></div>
      <canvas id="cv" width="${img.cols}" height="${img.rows}" style="max-width:100%;max-height:560px;background:#000" aria-label="Ảnh DICOM"></canvas>`;
    const cv = $('#cv'), ctx = cv.getContext('2d'), out = ctx.createImageData(img.cols, img.rows);
    const draw = () => {
      const wc = Number($('#wc').value), ww = Number($('#ww').value), lo = wc - ww / 2;
      for (let i = 0; i < img.px.length; i++) { let v = (img.px[i] * img.slope + img.icpt - lo) / ww; v = v < 0 ? 0 : v > 1 ? 1 : v; if (img.inv) v = 1 - v; const g = v * 255; out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = g; out.data[i * 4 + 3] = 255; }
      ctx.putImageData(out, 0, 0);
    };
    $('#wc').addEventListener('input', draw); $('#ww').addEventListener('input', draw); draw();
  }
  function parseDicom(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    if (buf.byteLength < 140 || String.fromCharCode(...u8.subarray(128, 132)) !== 'DICM') return { error: 'Không phải tệp DICOM hợp lệ.' };
    let p = 132, explicit = true, tsx = '1.2.840.10008.1.2.1';
    const meta = {};
    const txt = (o, n) => String.fromCharCode(...u8.subarray(o, o + n)).replace(/[\0 ]+$/, '');
    while (p + 8 <= buf.byteLength) {
      const g = dv.getUint16(p, true), e = dv.getUint16(p + 2, true);
      if (g === 0x0002) {
        const vr = txt(p + 4, 2); let len, hdr;
        if (['OB', 'OW', 'SQ', 'UN', 'UT'].includes(vr)) { len = dv.getUint32(p + 8, true); hdr = 12; } else { len = dv.getUint16(p + 6, true); hdr = 8; }
        if (g === 2 && e === 0x0010) tsx = txt(p + hdr, len);
        p += hdr + len; continue;
      }
      break;
    }
    if (tsx === '1.2.840.10008.1.2') explicit = false;
    else if (tsx !== '1.2.840.10008.1.2.1') return { error: 'DICOM nén (' + tsx + ') chưa hiển thị được trên trình xem tích hợp; mở bằng PACS.' };
    let px = null;
    while (p + 8 <= buf.byteLength) {
      const g = dv.getUint16(p, true), e = dv.getUint16(p + 2, true); let vr = '', len, hdr;
      if (explicit) {
        vr = txt(p + 4, 2);
        if (['OB', 'OW', 'OF', 'SQ', 'UN', 'UT', 'UC', 'UR', 'OD', 'OL'].includes(vr)) { len = dv.getUint32(p + 8, true); hdr = 12; } else { len = dv.getUint16(p + 6, true); hdr = 8; }
      } else { len = dv.getUint32(p + 4, true); hdr = 8; }
      const key = ((g << 16) | e) >>> 0;
      if (len === 0xFFFFFFFF) { if (key === 0x7FE00010) return { error: 'Ảnh DICOM đóng gói nén, cần mở bằng PACS.' }; p += hdr; continue; }   // chuỗi không xác định độ dài: đi vào trong
      if (key === 0x7FE00010) { px = [p + hdr, len]; break; }
      const us = () => dv.getUint16(p + hdr, true);
      if (key === 0x00280010) meta.rows = us(); if (key === 0x00280011) meta.cols = us(); if (key === 0x00280100) meta.bits = us(); if (key === 0x00280103) meta.signed = us();
      if (key === 0x00280002) meta.spp = us(); if (key === 0x00280004) meta.photo = txt(p + hdr, len);
      if (key === 0x00281050) meta.wc = parseFloat(txt(p + hdr, len).split('\\')[0]); if (key === 0x00281051) meta.ww = parseFloat(txt(p + hdr, len).split('\\')[0]);
      if (key === 0x00281052) meta.icpt = parseFloat(txt(p + hdr, len)); if (key === 0x00281053) meta.slope = parseFloat(txt(p + hdr, len));
      if (!['SQ'].includes(vr) || len !== 0xFFFFFFFF) p += hdr + len;
    }
    if (!px || !meta.rows || !meta.cols) return { error: 'Không đọc được dữ liệu điểm ảnh.' };
    if ((meta.spp || 1) !== 1) return { error: 'Ảnh màu DICOM chưa hỗ trợ trên trình xem tích hợp; mở bằng PACS.' };
    const n = meta.rows * meta.cols, bits = meta.bits || 16, arr = [];
    const view = bits === 8 ? new Uint8Array(buf, px[0], n) : (meta.signed ? new Int16Array(buf.slice(px[0], px[0] + n * 2)) : new Uint16Array(buf.slice(px[0], px[0] + n * 2)));
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < n; i++) { const v = view[i]; if (v < min) min = v; if (v > max) max = v; arr.push(v); }
    const slope = meta.slope || 1, icpt = meta.icpt || 0;
    return { rows: meta.rows, cols: meta.cols, px: arr, min: min * slope + icpt, max: max * slope + icpt, slope, icpt, inv: meta.photo === 'MONOCHROME1',
      wc: Number.isFinite(meta.wc) ? meta.wc : (min + max) / 2 * slope + icpt, ww: Number.isFinite(meta.ww) && meta.ww > 0 ? meta.ww : Math.max(1, (max - min) * slope) };
  }
  await list();
});
