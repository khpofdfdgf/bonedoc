// Điều phối giao thuốc: bảng đơn theo trạng thái, gán người giao / đối tác vận chuyển, theo dõi, đơn quá hạn, giao lại, hoàn kho, báo cáo.
App.view('dl_dispatch', async (el, App) => {
  const load = (n) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = `/modules/${n}.js`; s.onload = ok; s.onerror = no; document.body.append(s); });
  if (!window.DL) await load('dl_common');
  const { esc, api, money, date } = App, DL = window.DL, ic = (n) => App.icon(n, 16);
  const FILTERS = [['', 'Tất cả'], ['packed', 'Chờ gán'], ['assigned', 'Đã gán'], ['in_transit', 'Đang giao'], ['failed', 'Thất bại'], ['delivered', 'Đã giao'], ['returned', 'Đã hoàn kho'], ['cancelled', 'Đã hủy']];
  let st = { status: '', q: '', overdue: false, sel: null };
  const call = async (fn) => { try { return await fn(); } catch { return null; } };

  async function render() {
    const qs = new URLSearchParams(); if (st.status) qs.set('status', st.status); if (st.q) qs.set('q', st.q); if (st.overdue) qs.set('overdue', '1');
    const [stats, rows] = await Promise.all([api('/api/delivery/stats'), api('/api/delivery/list?' + qs)]);
    const n = (k) => stats.by_status[k] || 0;
    el.innerHTML = `<div class="stats">
        <div class="stat"><div class="label">Chờ gán</div><div class="value">${n('packed')}</div></div>
        <div class="stat"><div class="label">Đang giao</div><div class="value">${n('in_transit') + n('assigned')}</div></div>
        <div class="stat"><div class="label">Quá hạn</div><div class="value" style="${stats.overdue ? 'color:var(--bad)' : ''}">${stats.overdue}</div></div>
        <div class="stat"><div class="label">Thất bại chờ xử lý</div><div class="value">${n('failed')}</div></div>
        <div class="stat"><div class="label">Giao hôm nay</div><div class="value">${stats.delivered_today}</div></div>
        <div class="stat"><div class="label">Giữ lạnh đang giao</div><div class="value">${stats.cold_active}</div></div></div>
      <div class="toolbar"><select id="f" aria-label="Lọc trạng thái">${FILTERS.map(([k, v]) => `<option value="${k}" ${k === st.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <input id="q" placeholder="Tìm mã, tên, địa chỉ, SĐT" value="${esc(st.q)}" style="min-width:220px">
        <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="od" ${st.overdue ? 'checked' : ''}> Chỉ đơn quá hạn</label>
        <span class="grow"></span><button id="rep" class="ghost">${ic('chart')} Báo cáo</button><button id="rf">${ic('refresh')} Làm mới</button></div>
      <div id="detail"></div>
      <div class="card">${rows.length ? `<table><tr><th>Mã</th><th>Người nhận / địa chỉ</th><th>Trạng thái</th><th>Người giao</th><th class="num">Thu hộ</th><th class="num">Phí</th><th>Lần</th><th>Hẹn</th></tr>
        ${rows.map(x => `<tr data-id="${x.id}" style="cursor:pointer;${x.id === st.sel ? 'background:var(--brand-soft)' : ''}"><td><b>${esc(x.code)}</b>${x.requires_cold ? ' <span class="tag">Lạnh</span>' : ''}</td>
          <td>${esc(x.recipient_name || '')} <span class="muted">${esc(x.recipient_phone || '')}</span><br><span class="muted">${esc(x.address || '')}</span></td>
          <td>${DL.tag(x.status)}${x.overdue ? ' <span class="tag bad">Quá hạn</span>' : ''}</td>
          <td>${esc(x.shipper_name || (x.carrier_partner_id ? 'Đối tác #' + x.carrier_partner_id : '—'))}</td>
          <td class="num">${x.cod_amount ? money(x.cod_amount) : ''}</td><td class="num">${money(x.fee)}</td><td>${x.attempts}/${x.max_attempts}</td><td>${esc(date(x.scheduled_at))}</td></tr>`).join('')}</table>` : App.empty('Không có đơn giao nào', 'truck')}</div>
      <div id="report"></div>`;
    el.querySelector('#f').onchange = (e) => { st.status = e.target.value; render(); };
    el.querySelector('#q').onkeydown = (e) => { if (e.key === 'Enter') { st.q = e.target.value.trim(); render(); } };
    el.querySelector('#od').onchange = (e) => { st.overdue = e.target.checked; render(); };
    el.querySelector('#rf').onclick = render;
    el.querySelector('#rep').onclick = report;
    el.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => { st.sel = Number(tr.dataset.id); render(); });
    if (st.sel) await detail(st.sel);
  }

  async function detail(id) {
    const r = await call(() => api('/api/delivery/' + id)); const box = el.querySelector('#detail'); if (!r) return;
    const d = r.delivery, st2 = d.status;
    const [shippers, carriers] = ['packed', 'assigned', 'failed'].includes(st2)
      ? await Promise.all([api('/api/delivery/shippers?branch_id=' + d.branch_id), api('/api/delivery/carriers')]) : [[], []];
    const canAssign = ['packed', 'assigned'].includes(st2) || (st2 === 'failed' && d.attempts < d.max_attempts);
    box.innerHTML = `<div class="card"><div class="toolbar"><h3 style="margin:0">${esc(d.code)}</h3>${DL.tag(st2)}${d.overdue ? '<span class="tag bad">Quá hạn</span>' : ''}${d.requires_cold ? '<span class="tag">Giữ lạnh</span>' : ''}
        <span class="grow"></span><button class="ghost btn-icon" id="x" title="Đóng" aria-label="Đóng">${ic('x')}</button></div>
      <div class="grid">
        <div><b>${esc(d.recipient_name || '')}</b> · ${esc(d.recipient_phone || '')}<br>${esc(d.address || '')}<br><span class="muted">${esc(d.note || '')}</span><br>
          Thu hộ: <b>${money(d.cod_amount)}</b> · Phí giao: ${money(d.fee)} · Lần giao ${d.attempts}/${d.max_attempts}<br>
          Người giao: ${esc(r.shipper_name || (d.carrier_partner_id ? 'Đối tác #' + d.carrier_partner_id : '—'))}
          ${r.otp ? `<br>Mã nhận hàng: gửi ${r.otp.sends} lần tới ${esc(r.otp.to_masked)}, sai ${r.otp.wrong} lần ${r.otp.locked ? '<span class="tag bad">Đã khóa</span>' : ''}` : ''}</div>
        <div><b>Thuốc trong đơn</b>${r.items?.length ? `<ul style="margin:4px 0 0;padding-left:18px">${r.items.map(i => `<li>${esc(i.name)} × ${esc(i.quantity)} ${esc(i.unit || '')}${['narcotic', 'psychotropic', 'precursor'].includes(i.control_class) ? ' <span class="tag bad">KSĐB</span>' : ''}</li>`).join('')}</ul>` : '<div class="muted">Không có danh sách thuốc (đơn không từ đơn kê)</div>'}</div></div>
      ${r.blocks.map(b => `<div class="card warn" style="margin-top:10px">${esc(b.message)}</div>`).join('')}
      ${r.warnings.map(w => `<div class="card" style="margin-top:10px;background:var(--brand-soft)">${ic('alert-triangle')} ${esc(w.message)}</div>`).join('')}
      ${canAssign ? `<div class="form-grid" style="margin-top:12px">
        <label>Người giao<select id="u"><option value="">— chọn —</option>${shippers.map(s => `<option value="${s.id}" ${s.id === d.assigned_to ? 'selected' : ''}>${esc(s.full_name)} (${s.open} đơn)</option>`).join('')}</select></label>
        <label>Hoặc đối tác vận chuyển<select id="c"><option value="">— không —</option>${carriers.map(c => `<option value="${c.partner_id}" ${c.partner_id === d.carrier_partner_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label>Hẹn giao<input type="datetime-local" id="sch" value="${esc((d.scheduled_at || '').slice(0, 16))}"></label></div>` : ''}
      <div class="toolbar" style="margin-top:10px">
        ${canAssign ? `<button class="pri" id="as">${ic('user-check')} ${st2 === 'failed' ? 'Cho giao lại' : st2 === 'assigned' ? 'Đổi người giao' : 'Gán giao'}</button>` : ''}
        ${st2 === 'in_transit' ? `<button id="otp">${ic('refresh')} Gửi mã nhận hàng mới / mở khóa</button>` : ''}
        ${st2 === 'failed' ? `<button class="danger" id="ret">${ic('package')} Hoàn về kho</button>` : ''}
        ${['packed', 'assigned'].includes(st2) ? `<button class="ghost" id="rq">${ic('banknote')} Tính lại phí</button><button class="danger" id="cn">${ic('x')} Hủy đơn</button>` : ''}</div>
      <h3 style="margin-top:14px">Dòng thời gian</h3>${DL.timeline(r.events) || '<span class="muted">Chưa có</span>'}
      ${r.proofs.length ? `<h3 style="margin-top:14px">Bằng chứng giao</h3><table><tr><th>Loại</th><th>Thời điểm</th><th>Người nhận / lý do</th><th></th></tr>${r.proofs.map(p => `<tr><td>${p.kind === 'delivered' ? '<span class="tag ok">Đã giao</span>' : '<span class="tag bad">Thất bại</span>'}</td><td>${esc(date(p.at))}</td>
        <td>${esc(p.recipient_name || '')} ${esc(p.relation || '')} ${esc(DL.reasons[p.reason] || p.reason || '')}</td>
        <td>${p.has_photo && r.can.view_proof ? `<button data-p="${p.id}">${ic('eye')} Xem ảnh</button>` : p.purged_at ? '<span class="muted">Đã tự xóa</span>' : ''}</td></tr>`).join('')}</table>` : ''}</div>`;
    const $ = (s) => box.querySelector(s);
    $('#x').onclick = () => { st.sel = null; box.innerHTML = ''; render(); };
    box.querySelectorAll('[data-p]').forEach(b => b.onclick = () => DL.viewProof(id, Number(b.dataset.p)));
    const body = () => ({ user_id: $('#u')?.value ? Number($('#u').value) : undefined, carrier_partner_id: $('#c')?.value ? Number($('#c').value) : undefined, scheduled_at: $('#sch')?.value || undefined });
    const run = async (url, b, msg) => { if (await call(() => api(url, 'POST', b))) { App.toast(msg); render(); } };
    if ($('#as')) $('#as').onclick = () => run(`/api/delivery/${id}/${st2 === 'failed' ? 'redeliver' : 'assign'}`, body(), 'Đã gán');
    if ($('#otp')) $('#otp').onclick = () => run(`/api/delivery/${id}/otp`, {}, 'Đã gửi mã mới');
    if ($('#ret')) $('#ret').onclick = () => { const why = prompt('Lý do hoàn về kho'); if (why) run(`/api/delivery/${id}/return`, { reason: why }, 'Đã hoàn về kho'); };
    if ($('#cn')) $('#cn').onclick = () => { const why = prompt('Lý do hủy đơn'); if (why) run(`/api/delivery/${id}/cancel`, { reason: why }, 'Đã hủy'); };
    if ($('#rq')) $('#rq').onclick = () => {
      const km = prompt('Khoảng cách (km), để trống nếu tính theo khu vực'), val = prompt('Giá trị đơn (₫) để xét miễn phí', '0');
      if (val !== null) run(`/api/delivery/${id}/requote`, { distance_km: km === '' || km === null ? undefined : Number(km), order_value: Number(val) || 0 }, 'Đã tính lại phí');
    };
  }

  async function report() {
    const r = await call(() => api('/api/delivery/report')); if (!r) return;
    el.querySelector('#report').innerHTML = `<div class="card"><h3>Báo cáo ${esc(r.from)} đến ${esc(r.to)}</h3>
      <div class="stats"><div class="stat"><div class="label">Tổng đơn</div><div class="value">${r.total}</div></div><div class="stat"><div class="label">Tỷ lệ giao thành công</div><div class="value">${r.success_rate == null ? '—' : r.success_rate + '%'}</div></div>
      <div class="stat"><div class="label">Thời gian giao TB</div><div class="value">${r.avg_minutes == null ? '—' : r.avg_minutes + ' phút'}</div></div><div class="stat"><div class="label">Thu hộ</div><div class="value">${money(r.cod_collected)}</div></div></div>
      <table><tr><th>Người giao / đối tác</th><th class="num">Đã giao</th><th class="num">Thất bại</th><th class="num">Hoàn kho</th><th class="num">Thu hộ</th></tr>
      ${r.per_shipper.map(s => `<tr><td>${esc(s.name)}</td><td class="num">${s.delivered}</td><td class="num">${s.failed}</td><td class="num">${s.returned}</td><td class="num">${money(s.cod)}</td></tr>`).join('')}</table></div>`;
  }
  await render();
});
