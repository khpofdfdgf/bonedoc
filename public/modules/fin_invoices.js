// Tab "Hóa đơn điện tử" (finance): hóa đơn, hợp đồng công ty, bảo hiểm tư nhân. Nhà cung cấp HĐĐT là MOCK: chưa có giá trị pháp lý.
App.view('fin_invoices', async (el, App) => {
  const canFix = App.hasRole('accountant') || App.hasRole('manager');
  const api = (u, m, b) => App.api('/api/finance' + u, m, b);
  const ST = { draft: ['warn', 'Nháp'], issued: ['ok', 'Đã phát hành'], cancelled: ['bad', 'Đã hủy'], replaced: ['warn', 'Đã thay thế'] };
  const KD = { original: 'Gốc', replacement: 'Thay thế', adjustment: 'Điều chỉnh' };
  let tab = 'inv';

  function ask(title, fields) {   // hộp nhập thay cho prompt()
    return new Promise((resolve) => {
      const d = document.createElement('dialog'); d.className = 'card';
      d.innerHTML = `<form method="dialog"><h3>${App.esc(title)}</h3><div class="form-grid">${fields.map(f => `<label>${App.esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" ${f.required ? 'required' : ''}></label>`).join('')}</div>
        <div class="toolbar"><button class="pri">${App.icon('check', 16)} Đồng ý</button><button type="button" class="ghost" data-x>${App.icon('x', 16)} Hủy</button></div></form>`;
      document.body.append(d);
      const done = (v) => { d.close(); d.remove(); resolve(v); };
      d.querySelector('[data-x]').onclick = () => done(null);
      d.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
      d.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(App.form(e.target)); };
      d.showModal(); d.querySelector('input')?.focus();
    });
  }
  async function patientPicker(box, onPick) {   // tìm bệnh nhân qua danh sách lượt khám
    box.innerHTML = `<div class="toolbar"><input type="search" placeholder="Tìm bệnh nhân (tên/mã)" aria-label="Tìm bệnh nhân"><button class="ghost" data-go>${App.icon('search', 16)} Tìm</button><select aria-label="Bệnh nhân"><option value="">-- Chọn bệnh nhân --</option></select></div>`;
    const inp = box.querySelector('input'), sel = box.querySelector('select');
    const find = async () => { const r = await api(`/visits?date=all&q=${encodeURIComponent(inp.value)}`); const seen = new Map(r.map(v => [v.patient_id, v.patient_name])); sel.innerHTML = '<option value="">-- Chọn bệnh nhân --</option>' + [...seen].map(([id, n]) => `<option value="${id}">${App.esc(n)}</option>`).join(''); };
    box.querySelector('[data-go]').onclick = find; inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } };
    sel.onchange = () => onPick(Number(sel.value) || null);
  }

  el.innerHTML = `<div class="tabs" role="tablist"><button data-t="inv" role="tab">${App.icon('invoice', 16)} Hóa đơn</button><button data-t="ct" role="tab">${App.icon('briefcase', 16)} Hợp đồng công ty</button><button data-t="pol" role="tab">${App.icon('shield', 16)} Bảo hiểm tư nhân</button></div><div id="body"></div>`;
  const body = el.querySelector('#body');
  el.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; draw(); });
  const draw = () => { el.querySelectorAll('.tabs [data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); }); return ({ inv, ct, pol })[tab](); };

  // ---------- Hóa đơn
  async function inv() {
    const [list, paid] = await Promise.all([api('/invoices'), api('/receipts?status=paid')]);
    const used = new Set(list.filter(i => i.kind === 'original' && ['draft', 'issued'].includes(i.state)).map(i => i.receipt_id));
    const todo = paid.filter(r => !used.has(r.id) && r.patient_due > 0);
    const pending = list.filter(i => i.provider_status === 'pending_retry').length;
    body.innerHTML = `<p class="tag warn">${App.icon('alert-triangle', 14)} Chế độ mô phỏng (mock): cần đăng ký nhà cung cấp HĐĐT và cơ quan thuế để phát hành thật. Cấu trúc XML chưa đối chiếu với mẫu của nhà cung cấp.</p>
      <div class="stats"><div class="stat"><div class="label">Phiếu chờ xuất hóa đơn</div><div class="value">${todo.length}</div></div><div class="stat"><div class="label">Hóa đơn đã phát hành</div><div class="value">${list.filter(i => i.state === 'issued').length}</div></div><div class="stat"><div class="label">Chờ gửi lại nhà cung cấp</div><div class="value">${pending}</div></div></div>
      <div class="card"><h3>Phiếu thu chờ xuất hóa đơn</h3>${todo.length ? `<div><table><thead><tr><th>Phiếu</th><th>Người bệnh</th><th class="num">Số tiền</th><th></th></tr></thead><tbody>${todo.map(r => `<tr><td>${App.esc(r.code)}</td><td>${App.esc(r.patient_name)}</td><td class="num">${App.money(r.patient_due)}</td><td><button data-n="${r.id}">${App.icon('invoice', 16)} Xuất hóa đơn</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có phiếu chờ xuất hóa đơn', 'invoice')}</div>
      <div class="card"><h3>Danh sách hóa đơn</h3><div class="toolbar"><button id="rt" ${pending ? '' : 'disabled'}>${App.icon('refresh', 16)} Gửi lại hóa đơn lỗi</button></div>
      ${list.length ? `<div><table><thead><tr><th>Ký hiệu</th><th class="num">Số</th><th>Loại</th><th>Người mua</th><th class="num">Tổng</th><th>Trạng thái</th><th>Nhà cung cấp</th><th></th></tr></thead><tbody>
      ${list.map(i => `<tr><td>${App.esc(i.symbol)}</td><td class="num">${i.number ?? ''}</td><td>${KD[i.kind]}</td><td>${App.esc(i.buyer_name)}${i.source ? ` <span class="tag warn">đơn ${App.esc(i.source)} #${App.esc(i.source_id)}</span>` : ''}</td><td class="num">${App.money(i.total)}</td><td><span class="tag ${ST[i.state][0]}">${ST[i.state][1]}</span></td>
      <td>${i.provider_status === 'accepted' ? 'Mã CQT ' + App.esc((i.cqt_code || '').slice(0, 8)) + '…' : i.provider_status === 'pending_retry' ? '<span class="tag bad">Chờ gửi lại</span>' : ''}</td><td><button class="btn-icon ghost" data-v="${i.id}" title="Xem" aria-label="Xem">${App.icon('eye')}</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có hóa đơn', 'invoice')}</div><div id="d"></div>`;
    body.querySelectorAll('[data-n]').forEach(b => b.onclick = () => newInv(b.dataset.n));
    body.querySelectorAll('[data-v]').forEach(b => b.onclick = () => view(b.dataset.v));
    body.querySelector('#rt').onclick = async () => { const r = await api('/invoices/retry-all', 'POST', {}); App.toast(`Thử lại ${r.retried}, thành công ${r.accepted}`); inv(); };
  }
  function newInv(rid) {
    body.querySelector('#d').innerHTML = `<form class="card" id="f"><h3>Thông tin người mua</h3><div class="form-grid"><label>Tên người mua (trống = tên bệnh nhân)<input name="buyer_name"></label><label>Đơn vị<input name="buyer_org"></label>
      <label>Mã số thuế<input name="buyer_tax_code"></label><label>Địa chỉ<input name="buyer_address"></label><label>Email<input name="buyer_email"></label></div><div class="toolbar"><button class="pri">${App.icon('check', 16)} Phát hành</button></div></form>`;
    body.querySelector('#f').onsubmit = async (e) => { e.preventDefault(); const b = App.form(e.target); for (const k in b) if (!b[k]) delete b[k]; const r = await api('/invoices', 'POST', { ...b, receipt_id: Number(rid) }); App.toast('Đã phát hành số ' + r.number); inv(); };
  }
  async function view(id) {
    const i = await api('/invoices/' + id), ok = i.number != null && i.state === 'issued';
    body.querySelector('#d').innerHTML = `<div class="card"><h3>${App.esc(i.symbol)} · số ${i.number ?? '(nháp)'} · ${KD[i.kind]}</h3>
      <p>Người bán: ${App.esc(i.seller_name || '')} · MST ${App.esc(i.seller_tax_code || '')}<br>Người mua: ${App.esc(i.buyer_name)} ${App.esc(i.buyer_org || '')} ${i.buyer_tax_code ? 'MST ' + App.esc(i.buyer_tax_code) : ''}</p>
      <div><table><thead><tr><th>Tên</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th><th class="num">VAT</th></tr></thead><tbody>${i.lines.map(l => `<tr><td>${App.esc(l.name)}</td><td class="num">${l.qty}</td><td class="num">${App.money(l.unit_price)}</td><td class="num">${App.money(l.amount)}</td><td class="num">${l.vat_rate == null ? 'KCT' : Math.round(l.vat_rate * 100) + '%'}</td></tr>`).join('')}</tbody></table></div>
      <p>Tổng: <b>${App.money(i.total)}</b> (${App.esc(i.total_words)}) · VAT ${App.money(i.vat_amount)}</p>
      ${i.provider_error ? `<p class="tag bad">${App.esc(i.provider_error)}</p>` : ''}${i.adjustments.length ? `<p>Điều chỉnh: ${i.adjustments.map(a => `số ${a.number} (${App.money(a.total)})`).join(', ')}</p>` : ''}
      ${i.events.map(e => `<p class="muted">${App.esc(e.action)}: ${App.esc(e.reason)}</p>`).join('')}
      <div class="toolbar">${i.has_xml ? `<a href="/api/finance/invoices/${i.id}/xml" target="_blank" rel="noopener">${App.icon('download', 16)} Tải XML (mô phỏng)</a>` : ''}
      ${i.number == null ? `<button data-a="issue">${App.icon('check', 16)} Phát hành</button>` : ''}${i.provider_status === 'pending_retry' ? `<button data-a="retry">${App.icon('refresh', 16)} Gửi lại</button>` : ''}
      ${ok && canFix ? `<button data-a="replace">Thay thế</button><button data-a="adjust">Điều chỉnh</button><button class="danger" data-a="cancel">${App.icon('x', 16)} Hủy</button>` : ''}</div>
      <p class="muted">Hóa đơn đã phát hành không sửa trực tiếp: chỉ thay thế/điều chỉnh/hủy kèm lý do và biên bản.</p></div>`;
    body.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const a = b.dataset.a; let payload = {};
      if (['replace', 'adjust', 'cancel'].includes(a)) {
        const f = [{ name: 'reason', label: 'Lý do', required: true }, { name: 'minutes', label: 'Nội dung biên bản thỏa thuận hai bên', required: true }];
        if (a === 'replace') f.push({ name: 'buyer_name', label: 'Tên người mua mới (trống = giữ nguyên)' });
        if (a === 'adjust') f.push({ name: 'amount', label: 'Số tiền điều chỉnh (âm = giảm)', type: 'number', required: true }, { name: 'name', label: 'Nội dung điều chỉnh' });
        const v = await ask({ replace: 'Thay thế hóa đơn', adjust: 'Điều chỉnh hóa đơn', cancel: 'Hủy hóa đơn' }[a], f); if (!v) return;
        payload = { ...v }; for (const k in payload) if (payload[k] === '' || payload[k] == null) delete payload[k]; if (payload.amount != null) payload.amount = Number(payload.amount); if (a === 'adjust' && !payload.name) payload.name = 'Điều chỉnh';
      }
      await api(`/invoices/${id}/${a}`, 'POST', payload); App.toast('Xong'); inv();
    });
  }

  // ---------- Hợp đồng công ty
  async function ct() {
    const list = await api('/contracts');
    body.innerHTML = `${canFix ? `<form class="card" id="f"><h3>${App.icon('plus', 18)} Hợp đồng khám sức khỏe mới</h3><div class="form-grid"><label>Mã hợp đồng<input name="code" required></label><label>Công ty<input name="company_name" required></label><label>Mã số thuế<input name="tax_code"></label>
      <label>Địa chỉ<input name="address"></label><label>Số người theo hợp đồng<input type="number" name="max_heads" min="0"></label><label>Đơn giá/người (₫)<input type="number" name="price_per_head" min="0"></label>
      <label>Hiệu lực từ<input type="date" name="valid_from"></label><label>Đến<input type="date" name="valid_to"></label></div><div class="toolbar"><button class="pri">${App.icon('save', 16)} Tạo hợp đồng</button></div></form>` : ''}
      <div class="card"><h3>Hợp đồng công ty</h3>${list.length ? `<div><table><thead><tr><th>Mã</th><th>Công ty</th><th class="num">Danh sách</th><th class="num">Đã khám</th><th class="num">Đã ghi nhận</th><th class="num">Chưa xuất HĐ</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${list.map(k => `<tr><td>${App.esc(k.code)}</td><td>${App.esc(k.company_name)}</td><td class="num">${k.members}${k.max_heads ? '/' + k.max_heads : ''}</td><td class="num">${k.examined}</td><td class="num">${App.money(k.billed_total)}</td><td class="num">${App.money(k.uninvoiced)}</td><td><span class="tag ${k.status === 'active' ? 'ok' : 'bad'}">${k.status === 'active' ? 'Đang hiệu lực' : 'Đã đóng'}</span></td>
      <td><button data-k="${k.id}">${App.icon('eye', 16)} Chi tiết</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có hợp đồng', 'briefcase')}</div><div id="d"></div>`;
    body.querySelector('#f')?.addEventListener('submit', async (e) => { e.preventDefault(); const b = App.form(e.target); for (const k in b) if (b[k] === '' || b[k] == null) delete b[k]; await api('/contracts', 'POST', b); App.toast('Đã tạo hợp đồng'); ct(); });
    body.querySelectorAll('[data-k]').forEach(b => b.onclick = () => ctView(b.dataset.k));
  }
  async function ctView(id) {
    const { contract: k, members } = await api(`/contracts/${id}/summary`);
    const d = body.querySelector('#d');
    d.innerHTML = `<div class="card"><h3>${App.esc(k.company_name)} · ${App.esc(k.code)}</h3>
      <div class="stats"><div class="stat"><div class="label">Người trong danh sách</div><div class="value">${k.members}${k.max_heads ? '/' + k.max_heads : ''}</div></div><div class="stat"><div class="label">Đã khám</div><div class="value">${k.examined}</div></div>
      <div class="stat"><div class="label">Giá trị dự kiến</div><div class="value">${App.money(k.expected_total)}</div></div><div class="stat"><div class="label">Thực tế ghi nhận</div><div class="value">${App.money(k.billed_total)}</div></div></div>
      <div id="pp"></div>${members.length ? `<div><table><thead><tr><th>Mã</th><th>Người lao động</th><th class="num">Số lượt khám</th></tr></thead><tbody>${members.map(m => `<tr><td>${App.esc(m.code)}</td><td>${App.esc(m.full_name)}</td><td class="num">${m.visits}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có người lao động trong danh sách', 'users')}
      <div class="toolbar">${canFix ? `<a href="/api/finance/contracts/${k.id}/statement?format=csv" target="_blank" rel="noopener">${App.icon('download', 16)} Bảng kê (CSV)</a><button class="pri" id="iv" ${k.uninvoiced ? '' : 'disabled'}>${App.icon('invoice', 16)} Xuất hóa đơn cho công ty (${App.money(k.uninvoiced)})</button>
      <button class="ghost" id="cl">${k.status === 'active' ? 'Đóng hợp đồng' : 'Mở lại'}</button>` : ''}</div>
      <p class="muted">Gắn lượt khám vào hợp đồng ở màn hình Thu ngân: phần người bệnh trả sẽ do công ty chi trả, người lao động không phải thanh toán tại quầy.</p></div>`;
    let pick = null;
    patientPicker(d.querySelector('#pp'), (id2) => { pick = id2; });
    const add = document.createElement('button'); add.innerHTML = `${App.icon('user-plus', 16)} Thêm vào danh sách`; add.onclick = async () => { if (!pick) return App.toast('Chọn bệnh nhân', true); await api(`/contracts/${id}/members`, 'POST', { patient_ids: [pick] }); App.toast('Đã thêm'); ctView(id); };
    d.querySelector('#pp .toolbar').append(add);
    d.querySelector('#iv')?.addEventListener('click', async () => { const r = await api(`/contracts/${id}/invoice`, 'POST', {}); App.toast(`Đã xuất hóa đơn số ${r.number}`); ctView(id); });
    d.querySelector('#cl')?.addEventListener('click', async () => { await api('/contracts/' + id, 'PUT', { status: k.status === 'active' ? 'closed' : 'active' }); ctView(id); });
  }

  // ---------- Bảo hiểm tư nhân
  async function pol() {
    body.innerHTML = `<div class="card"><h3>${App.icon('shield', 18)} Hợp đồng bảo hiểm tư nhân của bệnh nhân</h3><div id="pp"></div><div id="pl"></div></div>`;
    patientPicker(body.querySelector('#pp'), async (pid) => {
      const pl = body.querySelector('#pl'); if (!pid) { pl.innerHTML = ''; return; }
      const list = await api('/policies?patient_id=' + pid);
      pl.innerHTML = `${list.length ? `<div><table><thead><tr><th>Hãng</th><th>Số hợp đồng/thẻ</th><th>Hiệu lực</th><th class="num">Hạn mức</th><th class="num">Còn lại</th><th class="num">Đồng chi trả</th><th></th></tr></thead><tbody>${list.map(p => `<tr><td>${App.esc(p.insurer_name)}</td><td>${App.esc(p.policy_no)}</td><td>${App.esc(p.valid_from || '...')} → ${App.esc(p.valid_to || '...')}</td><td class="num">${App.money(p.limit_total)}</td><td class="num">${App.money(p.remaining)}</td><td class="num">${Math.round(p.copay_pct * 100)}%</td>
        <td>${canFix ? `<a href="/api/finance/policies/${p.id}/claim?format=csv" target="_blank" rel="noopener">${App.icon('download', 16)} Bảng kê CSV</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Bệnh nhân chưa có hợp đồng bảo hiểm tư nhân', 'shield')}
        <form id="f"><div class="form-grid"><label>Hãng bảo hiểm<input name="insurer_name" required></label><label>Số hợp đồng/thẻ<input name="policy_no" required></label><label>Hạn mức (₫)<input type="number" name="limit_total" min="1" required></label>
        <label>Đồng chi trả của người bệnh (0..1)<input type="number" name="copay_pct" min="0" max="1" step="0.05" value="0"></label><label>Hiệu lực từ<input type="date" name="valid_from"></label><label>Đến<input type="date" name="valid_to"></label></div>
        <div class="toolbar"><button class="pri">${App.icon('plus', 16)} Thêm hợp đồng bảo hiểm</button></div></form>
        <p class="muted">Dùng khi thu ngân: chọn hợp đồng ở màn hình Thu ngân; phần vượt hạn mức quyền lợi tự chuyển cho người bệnh. Chưa kết nối cổng hãng bảo hiểm.</p>`;
      pl.querySelector('#f').onsubmit = async (e) => { e.preventDefault(); const b = App.form(e.target); for (const k in b) if (b[k] === '' || b[k] == null) delete b[k]; await api('/policies', 'POST', { ...b, patient_id: pid }); App.toast('Đã thêm'); body.querySelector('#pp select').dispatchEvent(new Event('change')); };
    });
  }
  draw();
});
