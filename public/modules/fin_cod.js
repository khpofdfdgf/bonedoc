// Tab "Thu hộ (COD)" (finance): thu ngân nhận tiền người giao nộp cuối ca, đối chiếu từng đơn.
// Đủ -> "Nhận đủ" (ghi sổ quỹ tiền mặt); lệch -> "Ghi nhận lệch" (bắt buộc ghi chú). Không dùng onclick nội tuyến (CSP).
App.view('fin_cod', async (el, App) => {
  const api = (u, m, b) => App.api('/api/finance/cod' + u, m, b);
  const FLAG = { ok: ['ok', 'Khớp'], not_delivered: ['bad', 'Chưa giao'], no_cod: ['warn', 'Không thu hộ'], duplicate: ['bad', 'Đã nhận ở phiếu khác'], missing: ['bad', 'Không thấy đơn'] };
  const ST = { submitted: ['warn', 'Chờ nhận'], received: ['ok', 'Đã nhận đủ'], disputed: ['bad', 'Lệch'] };
  let status = 'submitted', sel = null, shift = null;

  function ask(title, fields) {   // hộp nhập thay cho prompt()
    return new Promise((resolve) => {
      const d = document.createElement('dialog'); d.className = 'card';
      d.innerHTML = `<form method="dialog"><h3>${App.esc(title)}</h3><div class="form-grid">${fields.map(f => `<label>${App.esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" value="${App.esc(f.value ?? '')}" ${f.required ? 'required' : ''}></label>`).join('')}</div>
        <div class="toolbar"><button class="pri" value="ok">${App.icon('check', 16)} Đồng ý</button><button type="button" class="ghost" data-x>${App.icon('x', 16)} Hủy</button></div></form>`;
      document.body.append(d);
      const done = (v) => { d.close(); d.remove(); resolve(v); };
      d.querySelector('[data-x]').onclick = () => done(null);
      d.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
      d.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(App.form(e.target)); };
      d.showModal(); d.querySelector('input')?.focus();
    });
  }

  el.innerHTML = `<div class="toolbar"><span id="shift"></span><select id="st" aria-label="Trạng thái"><option value="submitted">Chờ nhận</option><option value="received">Đã nhận đủ</option><option value="disputed">Lệch</option><option value="all">Tất cả</option></select>
    <button id="rf" class="ghost">${App.icon('refresh', 16)} Làm mới</button></div>
    <div class="card" id="list"></div><div id="detail"></div>`;
  const $ = (s) => el.querySelector(s);

  async function loadShift() {
    const r = await App.api('/api/finance/shifts/current');
    shift = r.shift;
    $('#shift').innerHTML = shift ? `<span class="tag ok">${App.icon('check', 14)} Ca đang mở: quầy ${App.esc(shift.counter)} · quỹ ${App.money(r.cash_balance)}</span>` : `<span class="tag warn">${App.icon('alert-triangle', 14)} Chưa mở ca: cần mở ca ở tab Sổ quỹ & ca trước khi nhận tiền</span>`;
  }
  async function list() {
    const rows = await api('/handovers?status=' + status);
    $('#list').innerHTML = `<h3>${App.icon('truck', 18)} Phiếu nộp tiền thu hộ</h3>${rows.length ? `<div><table><thead><tr><th>Mã phiếu</th><th>Người giao</th><th class="num">Số đơn</th><th class="num">Người giao nộp</th><th class="num">Theo đơn đã giao</th><th class="num">Chênh lệch</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${rows.map(h => `<tr class="${sel === h.id ? 'on' : ''}"><td>${App.esc(h.code || '#' + h.id)}</td><td>${App.esc(h.shipper_name)}</td><td class="num">${h.delivery_count}</td><td class="num">${App.money(h.amount)}</td><td class="num">${App.money(h.expected)}</td>
      <td class="num">${h.diff ? `<span class="tag bad">${App.money(h.diff)}</span>` : '0'}</td><td><span class="tag ${(ST[h.status] || ['warn'])[0]}">${App.esc((ST[h.status] || [0, h.status])[1])}</span></td>
      <td><button class="ghost" data-h="${h.id}">${App.icon('eye', 16)} Đối chiếu</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có phiếu nộp tiền', 'truck')}`;
    $('#list').querySelectorAll('[data-h]').forEach(b => b.onclick = () => open(Number(b.dataset.h)));
  }
  async function open(id) {
    sel = id;
    const d = await api('/handovers/' + id), h = d.handover, pending = h.status === 'submitted';
    $('#detail').innerHTML = `<div class="card"><h3>Phiếu ${App.esc(h.code || '#' + h.id)} · ${App.esc(h.shipper_name)} <span class="tag ${(ST[h.status] || ['warn'])[0]}">${App.esc((ST[h.status] || [0, h.status])[1])}</span></h3>
      <div class="stats"><div class="stat"><div class="label">Người giao nộp</div><div class="value">${App.money(h.amount)}</div></div><div class="stat"><div class="label">Theo các đơn đã giao</div><div class="value">${App.money(d.expected)}</div></div>
      <div class="stat"><div class="label">Chênh lệch</div><div class="value">${d.diff ? `<span class="tag bad">${App.money(d.diff)}</span>` : 'Khớp'}</div></div>${h.received_amount != null ? `<div class="stat"><div class="label">Thực nhận</div><div class="value">${App.money(h.received_amount)}</div></div>` : ''}</div>
      <div><table><thead><tr><th>Đơn</th><th>Người nhận</th><th>Trạng thái đơn</th><th class="num">Tiền thu hộ</th><th>Đối chiếu</th></tr></thead><tbody>
      ${d.lines.map(l => `<tr><td>${App.esc(l.code || '#' + l.delivery_id)}</td><td>${App.esc(l.recipient_name || '')}</td><td>${App.esc(l.status || '-')}</td><td class="num">${App.money(l.cod_amount)}</td><td><span class="tag ${(FLAG[l.flag] || ['warn'])[0]}">${App.esc((FLAG[l.flag] || [0, l.flag])[1])}</span></td></tr>`).join('')}</tbody></table></div>
      ${h.note ? `<p><b>Ghi chú:</b> ${App.esc(h.note)}</p>` : ''}${h.cashbook_ref ? `<p class="muted">Sổ quỹ: ${App.esc(h.cashbook_ref)}</p>` : ''}
      ${pending ? `<div class="toolbar"><button class="pri" id="ok" ${d.ok ? '' : 'disabled'} title="${d.ok ? '' : 'Có đơn không khớp: dùng Ghi nhận lệch'}">${App.icon('check', 16)} Nhận đủ ${App.money(h.amount)}</button>
        <button class="danger" id="bad">${App.icon('alert-triangle', 16)} Ghi nhận lệch</button></div>` : ''}</div>`;
    $('#ok')?.addEventListener('click', async () => {
      try { await api(`/handovers/${id}/receive`, 'POST', {}); App.toast('Đã nhận tiền và ghi sổ quỹ'); } catch { return; }
      await refresh();
    });
    $('#bad')?.addEventListener('click', async () => {
      const v = await ask('Ghi nhận lệch', [{ name: 'received_amount', label: 'Số tiền thực nhận (₫)', type: 'number', value: 0, required: true }, { name: 'note', label: 'Ghi chú (bắt buộc, ≥ 5 ký tự)', required: true }]);
      if (!v) return;
      try { await api(`/handovers/${id}/dispute`, 'POST', { received_amount: Number(v.received_amount), note: v.note }); App.toast('Đã ghi nhận lệch'); } catch { return; }
      await refresh();
    });
    $('#detail').scrollIntoView?.({ block: 'nearest' });
  }
  async function refresh() { await loadShift(); await list(); if (sel) await open(sel).catch(() => { $('#detail').innerHTML = ''; }); }
  $('#st').onchange = (e) => { status = e.target.value; sel = null; $('#detail').innerHTML = ''; list(); };
  $('#rf').onclick = refresh;
  await loadShift(); await list();
  const first = $('#list [data-h]'); if (first) open(Number(first.dataset.h));   // mở sẵn phiếu đầu tiên để thu ngân đối chiếu ngay
});
