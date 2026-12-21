// Tab "Thu ngân" (finance): tìm bệnh nhân/lượt khám -> các khoản, phần BHYT, phần người bệnh trả -> thu -> in phiếu.
// Không dùng onclick nội tuyến (CSP). Mọi dữ liệu chèn HTML qua App.esc.
App.view('fin_billing', async (el, App) => {
  const METHODS = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', qr: 'QR', card: 'Thẻ (POS)', advance: 'Trừ tạm ứng' };
  const STATE = { unpaid: ['warn', 'Chưa thu'], partial: ['warn', 'Thu một phần'], paid: ['ok', 'Đã thu đủ'], cancelled: ['bad', 'Đã hủy'], refunded: ['bad', 'Đã hoàn'] };
  const PAYER = { bhyt: 'BHYT', self: 'Viện phí' };
  const isMgr = App.hasRole('manager');
  const api = (u, m, b) => App.api('/api/finance' + u, m, b);
  let shift = null, vid = null, policyId = '', timer = null;

  // Hộp nhập nhanh thay cho prompt(): trả về object hoặc null nếu hủy.
  function ask(title, fields) {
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

  el.innerHTML = `<div class="toolbar"><span id="shift"></span>
      <input id="s" class="grow" type="search" placeholder="Tìm tên/mã bệnh nhân, mã lượt khám" aria-label="Tìm bệnh nhân hoặc lượt khám" autocomplete="off">
      <input type="date" id="d" value="${App.today()}" aria-label="Ngày khám"><label><input type="checkbox" id="all"> Mọi ngày</label>
      <button id="go" class="ghost">${App.icon('search', 16)} Tìm</button></div>
    <div class="card" id="list"></div><div id="work"></div><div id="rc"></div>
    <details class="card" id="adm"><summary>${App.icon('shield', 16)} Phê duyệt và hoàn tiền</summary><div id="admbody"></div></details>`;
  const $ = (s) => el.querySelector(s);

  async function loadShift() {
    const cur = await api('/shifts/current'); shift = cur.shift;
    $('#shift').innerHTML = shift ? `<span class="tag ok">${App.icon('check', 14)} Ca #${shift.id} · quầy ${App.esc(shift.counter)} · quỹ ${App.money(cur.cash_balance)}</span>`
      : `<span class="tag warn">${App.icon('alert-triangle', 14)} Chưa mở ca</span> <button class="pri" id="open">${App.icon('plus', 16)} Mở ca (Q1)</button>`;
    $('#open')?.addEventListener('click', async () => { await api('/shifts/open', 'POST', { counter: 'Q1' }); App.toast('Đã mở ca'); await loadShift(); if (vid) work(vid); });
  }
  async function loadList() {
    const s = $('#s').value.trim(), date = $('#all').checked ? 'all' : ($('#d').value || App.today());
    const rows = await api(`/visits?date=${date}${s ? '&q=' + encodeURIComponent(s) : ''}`);
    $('#list').innerHTML = rows.length ? `<div><table><thead><tr><th>Mã lượt</th><th>Người bệnh</th><th>Đối tượng</th><th>Trạng thái</th><th class="num">Phiếu thu</th><th></th></tr></thead><tbody>
      ${rows.map(v => `<tr><td>${App.esc(v.code)}</td><td>${App.esc(v.patient_name)} <span class="muted">${App.esc(v.patient_code || '')}</span></td><td>${App.esc(PAYER[v.payer] || v.payer)}</td><td>${App.esc(v.status)}</td><td class="num">${v.receipts}</td>
      <td><button class="pri" data-v="${v.id}">${App.icon('banknote', 16)} Thu tiền</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có lượt khám phù hợp', 'search');
    el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { policyId = ''; work(b.dataset.v); });
    return rows;
  }

  async function work(id) {
    vid = id;
    const w = $('#work');
    const b = await api(`/visits/${id}/billing${policyId ? '?policy_id=' + policyId : ''}`);
    const [pk, contracts] = await Promise.all([api('/package-sales?patient_id=' + b.patient.id).catch(() => []), b.receipts.length || b.third ? [] : api('/contracts').catch(() => [])]);
    const packs = pk.filter(s => s.status === 'active');
    const packLeft = (code) => packs.find(s => s.items.some(i => i.code === code && i.left > 0));
    const disabled = b.lines.length && shift ? '' : 'disabled';
    w.innerHTML = `<div class="card"><h3>${App.icon('user', 18)} ${App.esc(b.patient.full_name)} <span class="muted">· ${App.esc(b.visit.code || '')}</span></h3>
      ${b.bhyt ? `<p class="tag ${b.bhyt.valid ? 'ok' : 'bad'}">BHYT ${App.esc(b.patient.insurance_no || '')}: ${b.bhyt.valid ? 'còn hiệu lực' : App.esc(b.bhyt.warnings.join('; '))} · mã tra cứu ${App.esc(b.bhyt.lookup_code)} (mô phỏng)${b.bhyt.copay_note ? ' · ' + App.esc(b.bhyt.copay_note) : ''}</p>` : ''}
      ${b.third ? `<p class="tag ok">${App.icon('handshake', 14)} ${App.esc(b.third.label)}: ${App.money(b.third.amount)}${b.third.excess ? ` · vượt quyền lợi ${App.money(b.third.excess)} do người bệnh trả` : ''}</p>` : ''}
      ${b.advance_balance ? `<p class="tag ok">Tạm ứng còn ${App.money(b.advance_balance)}</p>` : ''}
      <div class="stats" id="stats"></div>
      ${b.lines.length ? `<div><table><thead><tr><th></th><th>Khoản</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th><th class="num">BHYT trả</th><th class="num">Bên thứ ba</th><th class="num">Người bệnh trả</th><th></th></tr></thead><tbody>
      ${b.lines.map((l, i) => `<tr><td><input type="checkbox" data-i="${i}" checked aria-label="Chọn ${App.esc(l.name)}"></td><td>${App.esc(l.name)}</td><td class="num">${l.qty}</td><td class="num">${App.money(l.unit_price)}</td><td class="num">${App.money(l.amount)}</td><td class="num">${App.money(l.bhyt_pay)}</td><td class="num">${App.money(l.third_pay || 0)}</td><td class="num">${App.money(l.patient_amount)}</td>
      <td>${l.kind === 'service' && packLeft(l.code) ? `<button class="ghost" data-pk="${packLeft(l.code).id}" data-vs="${l.ref_id}" title="Trừ vào gói đã mua" aria-label="Trừ gói">${App.icon('package', 16)} Trừ gói</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không còn khoản nào cần thu', 'check')}
      <form id="f" ${b.lines.length ? '' : 'hidden'}><div class="form-grid">
        <label>Phương thức<select name="method">${['cash', 'transfer', 'qr', 'card', 'advance'].map(m => `<option value="${m}">${METHODS[m]}</option>`).join('')}</select></label>
        <label>Số tiền thu (trống = thu đủ)<input type="number" name="amount" min="0" inputmode="numeric"></label>
        <label data-for="cash">Khách đưa<input type="number" name="tendered" min="0" inputmode="numeric"></label>
        <label data-for="transfer qr card">Mã giao dịch / mã chuẩn chi<input name="ref"></label>
        <label data-for="card">Ngân hàng<input name="bank"></label><label data-for="card">4 số cuối thẻ<input name="card_last4" maxlength="4" inputmode="numeric"></label>
        ${b.policies?.length && !b.third?.type?.startsWith('company') ? `<label>Bảo hiểm tư nhân<select id="pol"><option value="">Không dùng</option>${b.policies.map(p => `<option value="${p.id}" ${String(p.id) === String(policyId) ? 'selected' : ''}>${App.esc(p.insurer_name)} · ${App.esc(p.policy_no)}</option>`).join('')}</select></label>` : ''}
        <label>Voucher<input name="voucher_code" placeholder="Mã giảm giá"></label>
        <label>Giảm giá (%)<input type="number" name="discount_pct" min="0" max="100" step="0.1"></label>
        <label>Lý do giảm<input name="discount_reason"></label><label>Mã phê duyệt (nếu vượt ${b.discount_limit_pct}%)<input type="number" name="approval_id"></label></div>
        <label><input type="checkbox" name="to_debt"> Phần còn thiếu ghi công nợ</label>
        <div class="toolbar"><span id="change" class="tag"></span><button class="pri" id="pay" ${disabled}>${App.icon('printer', 16)} Thu tiền và in phiếu</button></div>
        ${shift ? '' : '<p class="warn">Chưa mở ca: không thể thu tiền.</p>'}</form>
      ${contracts.filter(k => k.status === 'active').length ? `<details><summary>${App.icon('briefcase', 16)} Khám theo hợp đồng công ty</summary><div class="toolbar"><select id="ct">${contracts.filter(k => k.status === 'active').map(k => `<option value="${k.id}">${App.esc(k.company_name)} (${App.esc(k.code)})</option>`).join('')}</select><button id="ctgo">${App.icon('check', 16)} Gắn lượt khám vào hợp đồng</button></div></details>` : ''}
      ${b.receipts.length ? `<h4>Phiếu thu đã lập</h4><div><table><thead><tr><th>Số phiếu</th><th class="num">Phải trả</th><th class="num">Đã thu</th><th class="num">Còn</th><th>Trạng thái</th><th></th></tr></thead><tbody>${b.receipts.map(r => `<tr><td>${App.esc(r.code)}</td><td class="num">${App.money(r.patient_due)}</td><td class="num">${App.money(r.paid)}</td><td class="num">${App.money(r.outstanding)}</td>
      <td><span class="tag ${(STATE[r.state] || ['warn'])[0]}">${App.esc((STATE[r.state] || [0, r.state])[1])}</span></td><td><button data-r="${r.id}">${App.icon('eye', 16)} Chi tiết</button></td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
    const f = w.querySelector('#f'), stats = w.querySelector('#stats'), sel = () => [...w.querySelectorAll('[data-i]:checked')].map(c => b.lines[c.dataset.i]);
    let vch = 0;
    const calc = () => {
      const ls = sel(), sum = (k) => ls.reduce((a, l) => a + (l[k] || 0), 0), pat = sum('patient_amount'), pct = Number(f?.discount_pct.value || 0), disc = Math.round(pat * pct / 100) + vch, due = Math.max(0, pat - disc);
      stats.innerHTML = [['Tổng tiền', sum('amount')], ['BHYT chi trả', sum('bhyt_pay')], ['Bên thứ ba', sum('third_pay')], ['Giảm giá', disc], ['Người bệnh trả', due]].map(([k, v], i) => `<div class="stat"><div class="label">${k}</div><div class="value">${i === 4 ? `<b>${App.money(v)}</b>` : App.money(v)}</div></div>`).join('');
      if (f) {
        const m = f.method.value, t = Number(f.tendered.value || 0), amt = Number(f.amount.value || 0) || due;
        w.querySelector('#change').textContent = m === 'cash' && t ? (t >= amt ? `Tiền thối ${App.money(t - amt)}` : `Thiếu ${App.money(amt - t)}`) : '';
        w.querySelector('#change').className = 'tag ' + (m === 'cash' && t && t < amt ? 'bad' : t ? 'ok' : '');
        f.querySelectorAll('[data-for]').forEach(x => x.style.display = x.dataset.for.split(' ').includes(m) ? '' : 'none');
      }
      return due;
    };
    w.querySelectorAll('[data-i]').forEach(c => c.onchange = calc);
    if (f) {
      f.oninput = calc; f.method.onchange = calc; calc();
      f.voucher_code.onchange = async () => {
        vch = 0; const code = f.voucher_code.value.trim();
        if (code) { try { const base = sel().reduce((a, l) => a + l.patient_amount, 0); vch = (await api(`/vouchers/check?code=${encodeURIComponent(code)}&amount=${base}&patient_id=${b.patient.id}`)).amount; App.toast('Voucher giảm ' + App.money(vch)); } catch { f.voucher_code.value = ''; } }
        calc();
      };
      w.querySelector('#pol')?.addEventListener('change', (e) => { policyId = e.target.value; work(id); });
      f.onsubmit = async (e) => {
        e.preventDefault(); const v = App.form(f), chosen = sel(); if (!chosen.length) return App.toast('Chọn ít nhất một khoản', true);
        const items = chosen.map(l => ({ kind: l.kind, ref_id: l.ref_id, qty: l.qty }));
        const body = { visit_id: Number(id), items, to_debt: v.to_debt };
        if (policyId) body.policy_id = Number(policyId);
        if (v.voucher_code) body.voucher_code = v.voucher_code;
        if (v.discount_pct) { body.discount_pct = v.discount_pct; body.discount_reason = v.discount_reason; if (v.approval_id) body.approval_id = v.approval_id; }
        const due = calc(), amount = v.amount || due;
        if (amount > 0) body.payments = [{ method: v.method, amount, tendered: v.tendered || undefined, ref_code: v.ref || undefined, bank: v.bank || undefined, card_last4: v.card_last4 || undefined, card_auth: v.method === 'card' ? v.ref : undefined }];
        w.querySelector('#pay').disabled = true;
        try {
          const r = await api('/receipts', 'POST', body);
          App.toast(`Đã lập phiếu ${r.code}${r.payments[0]?.change_amt ? ' · tiền thối ' + App.money(r.payments[0].change_amt) : ''}`);
          await loadShift(); await work(id); await receipt(r.id); if (r.outstanding === 0 || r.payments.length) print(r.id);
        } catch { w.querySelector('#pay').disabled = false; }
      };
    }
    w.querySelectorAll('[data-r]').forEach(bn => bn.onclick = () => receipt(bn.dataset.r));
    w.querySelectorAll('[data-pk]').forEach(bn => bn.onclick = async () => { await api(`/package-sales/${bn.dataset.pk}/redeem`, 'POST', { visit_service_id: Number(bn.dataset.vs) }); App.toast('Đã trừ lượt trong gói'); work(id); });
    w.querySelector('#ctgo')?.addEventListener('click', async () => { await api(`/contracts/${w.querySelector('#ct').value}/visits`, 'POST', { visit_id: Number(id) }); App.toast('Đã gắn hợp đồng công ty'); work(id); });
    w.scrollIntoView?.({ block: 'nearest' });
  }

  async function print(id) {
    const p = await api(`/receipts/${id}/print`);
    const w2 = window.open('', '_blank');
    if (!w2) return App.toast(p.label + ': cho phép cửa sổ bật lên để in', true);
    w2.document.write(`<!doctype html><meta charset="utf-8"><title>${App.esc(p.code)}</title><body style="font:13px monospace;width:300px"><h3 style="text-align:center">PHIẾU THU VIỆN PHÍ</h3><p style="text-align:center">${App.esc(p.label)} - ${App.esc(p.code)}</p>
      <p>Người bệnh: ${App.esc(p.patient?.full_name || '')}</p><hr>${p.items.map(i => `<div>${App.esc(i.name)} x${App.esc(i.qty)} <span style="float:right">${App.esc(App.money(i.patient_amount))}</span></div>`).join('')}<hr>
      <div>Tổng: ${App.esc(App.money(p.subtotal))}</div><div>BHYT chi trả: ${App.esc(App.money(p.bhyt_pay))}</div>${p.third_pay ? `<div>Bên thứ ba chi trả: ${App.esc(App.money(p.third_pay))}</div>` : ''}<div>Giảm giá: ${App.esc(App.money(p.discount))}</div>
      <div><b>Người bệnh phải trả: ${App.esc(App.money(p.patient_due))}</b></div><div>Đã thu: ${App.esc(App.money(p.paid))} · Còn: ${App.esc(App.money(p.outstanding))}</div><hr>
      ${p.payments.filter(x => x.kind === 'pay').map(x => `<div>${App.esc(METHODS[x.method] || x.method)}: ${App.esc(App.money(x.amount))}</div>`).join('')}</body>`);
    w2.document.close(); w2.print();
  }

  async function receipt(id) {
    const r = await api('/receipts/' + id), s = STATE[r.state] || ['warn', r.state];
    $('#rc').innerHTML = `<div class="card"><h3>${App.icon('receipt', 18)} Phiếu ${App.esc(r.code)} <span class="tag ${s[0]}">${App.esc(s[1])}</span>${r.pending_recon ? ` <span class="tag warn">chờ đối soát ${App.money(r.pending_recon)}</span>` : ''}</h3>
      <div class="stats"><div class="stat"><div class="label">Tổng</div><div class="value">${App.money(r.subtotal)}</div></div><div class="stat"><div class="label">BHYT</div><div class="value">${App.money(r.bhyt_pay)}</div></div>
      <div class="stat"><div class="label">Giảm giá</div><div class="value">${App.money(r.discount)}</div></div><div class="stat"><div class="label">Người bệnh trả</div><div class="value">${App.money(r.patient_due)}</div></div>
      <div class="stat"><div class="label">Đã thu</div><div class="value">${App.money(r.paid)}</div></div><div class="stat"><div class="label">Còn lại</div><div class="value">${App.money(r.outstanding)}</div></div></div>
      ${r.payments.length ? `<div><table><thead><tr><th>Số CT</th><th>Phương thức</th><th class="num">Số tiền</th><th>Mã GD</th></tr></thead><tbody>${r.payments.map(p => `<tr><td>${App.esc(p.voucher_no)}</td><td>${App.esc(METHODS[p.method] || p.method)}</td><td class="num">${App.money(p.amount)}</td><td>${App.esc(p.ref_code || p.card_last4 || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${r.outstanding > 0 && r.state !== 'cancelled' ? `<form id="pf" class="toolbar"><select name="method" aria-label="Phương thức">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input type="number" name="amount" value="${r.collectable ?? r.outstanding}" min="1" aria-label="Số tiền">
        <input name="ref_code" placeholder="Mã GD / chuẩn chi"><input name="bank" placeholder="Ngân hàng"><input name="card_last4" placeholder="4 số cuối" maxlength="4"><button class="pri">${App.icon('plus', 16)} Thu thêm</button><button type="button" id="qr">${App.icon('scan', 16)} QR</button><button type="button" id="pl" class="ghost">${App.icon('link', 16)} Liên kết thanh toán</button></form><div id="qrout"></div><div id="plout"></div>` : ''}
      <div class="toolbar"><button id="pr">${App.icon('printer', 16)} In phiếu</button><button id="rf">${App.icon('repeat', 16)} Yêu cầu hoàn tiền</button>
        <button id="att" class="ghost">${App.icon('upload', 16)} Đính kèm chứng từ</button><input type="file" id="file" accept=".pdf,.png,.jpg,.jpeg" hidden></div></div>`;
    const c = $('#rc');
    c.querySelector('#pf')?.addEventListener('submit', async (e) => { e.preventDefault(); const v = App.form(e.target); if (v.method === 'card') v.card_auth = v.ref_code; await api(`/receipts/${id}/pay`, 'POST', v); App.toast('Đã thu'); await loadShift(); receipt(id); if (vid) work(vid); });
    c.querySelector('#qr')?.addEventListener('click', async () => { const q = await api(`/receipts/${id}/qr`); c.querySelector('#qrout').innerHTML = `<p>Nội dung chuyển khoản: <b>${App.esc(q.content)}</b> · ${App.money(q.amount)}</p><textarea readonly rows="3" aria-label="Chuỗi QR">${App.esc(q.payload)}</textarea>`; });
    c.querySelector('#pl')?.addEventListener('click', async () => {   // liên kết thanh toán trực tuyến có hạn dùng (TC-28)
      const l = await api(`/receipts/${id}/pay-link`, 'POST', {}), box = c.querySelector('#plout');
      box.innerHTML = `<div class="card"><p>Liên kết thanh toán ${App.esc(l.order_ref)}: <b>${App.money(l.amount)}</b>, hết hạn ${App.esc(l.expires_at.replace('T', ' '))}.</p>
        <textarea readonly rows="2" aria-label="Đường dẫn thanh toán">${App.esc(location.origin + l.pay_path)}</textarea>
        <p class="muted">Cổng thanh toán đang ở chế độ mô phỏng: cần đăng ký cổng thật để bệnh nhân trả bằng ví điện tử/thẻ.</p>
        <div class="toolbar"><button id="plsim" class="ghost">${App.icon('check', 16)} Giả lập đã thanh toán</button><button id="plx" class="danger">${App.icon('x', 16)} Hủy liên kết</button></div></div>`;
      box.querySelector('#plsim').onclick = async () => { await api(`/pay-links/${l.id}/simulate`, 'POST', {}); App.toast('Đã ghi nhận thanh toán online'); await loadShift(); receipt(id); if (vid) work(vid); };
      box.querySelector('#plx').onclick = async () => { await api(`/pay-links/${l.id}/cancel`, 'POST', {}); box.innerHTML = ''; App.toast('Đã hủy liên kết'); };
    });
    c.querySelector('#pr').onclick = () => print(id);
    c.querySelector('#rf').onclick = async () => {
      const v = await ask('Yêu cầu hoàn tiền', [{ name: 'amount', label: 'Số tiền hoàn', type: 'number', required: true }, { name: 'reason', label: 'Lý do (bắt buộc)', required: true }]);
      if (v) { await api('/refunds', 'POST', { receipt_id: Number(id), amount: Number(v.amount), reason: v.reason }); App.toast('Đã gửi yêu cầu, chờ quản lý duyệt'); side(); }
    };
    c.querySelector('#att').onclick = () => c.querySelector('#file').click();
    c.querySelector('#file').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const b64 = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.readAsDataURL(file); });
      await api('/attachments', 'POST', { ref_type: 'receipt', ref_id: Number(id), filename: file.name, content_base64: b64 }); App.toast('Đã đính kèm ' + file.name);
    };
    c.scrollIntoView?.({ block: 'nearest' });
  }

  async function side() {
    const [ap, rf] = await Promise.all([api('/approvals?status=pending'), api('/refunds')]);
    const open = rf.filter(f => !['paid', 'rejected'].includes(f.status));
    $('#adm summary').innerHTML = `${App.icon('shield', 16)} Phê duyệt và hoàn tiền ${ap.length + open.length ? `<span class="badge warn">${ap.length + open.length} chờ xử lý</span>` : ''}`;
    $('#admbody').innerHTML = `<form id="af" class="toolbar"><select name="type" aria-label="Loại"><option value="discount">Giảm giá</option><option value="expense">Chi vượt hạn mức</option><option value="waive">Miễn nợ</option><option value="refund_advance">Hoàn tạm ứng</option><option value="adjust">Điều chỉnh ca</option></select>
      <input type="number" name="amount" placeholder="Số tiền" required><input name="reason" class="grow" placeholder="Lý do (≥ 5 ký tự)" required><button>${App.icon('plus', 16)} Gửi yêu cầu duyệt</button></form>
      ${ap.length ? `<div><table><thead><tr><th>Mã</th><th>Loại</th><th class="num">Số tiền</th><th>Lý do</th><th>Người yêu cầu</th><th></th></tr></thead><tbody>${ap.map(a => `<tr><td>#${a.id}</td><td>${App.esc(a.type)}</td><td class="num">${App.money(a.amount)}</td><td>${App.esc(a.reason)}</td><td>${App.esc(a.requester)}</td>
      <td>${isMgr ? `<button class="pri" data-ap="approve" data-id="${a.id}">${App.icon('check', 16)} Duyệt</button> <button class="danger" data-ap="reject" data-id="${a.id}">${App.icon('x', 16)} Từ chối</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có yêu cầu duyệt', 'shield')}
      <h4>Yêu cầu hoàn tiền</h4>${open.length ? `<div><table><thead><tr><th>Phiếu</th><th class="num">Số tiền</th><th>Lý do</th><th>Trạng thái</th><th></th></tr></thead><tbody>${open.map(f => `<tr><td>${App.esc(f.receipt_code)}</td><td class="num">${App.money(f.amount)}</td><td>${App.esc(f.reason)}</td><td>${App.esc(f.status)}${f.needs_special ? ' (dịch vụ đã thực hiện)' : ''}</td>
      <td>${f.status === 'requested' && isMgr ? `<button class="pri" data-rf="approve" data-id="${f.id}">Duyệt</button> <button class="danger" data-rf="reject" data-id="${f.id}">Từ chối</button>` : ''}${f.status === 'approved' ? `<button class="pri" data-rf="pay" data-id="${f.id}">${App.icon('banknote', 16)} Chi tiền</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có yêu cầu hoàn tiền', 'repeat')}`;
    const b = $('#admbody');
    b.querySelector('#af').onsubmit = async (e) => { e.preventDefault(); const r = await api('/approvals', 'POST', App.form(e.target)); App.toast('Mã phê duyệt #' + r.id); side(); };
    b.querySelectorAll('[data-ap]').forEach(x => x.onclick = async () => { await api(`/approvals/${x.dataset.id}/${x.dataset.ap}`, 'POST', {}); side(); });
    b.querySelectorAll('[data-rf]').forEach(x => x.onclick = async () => { await api(`/refunds/${x.dataset.id}/${x.dataset.rf}`, 'POST', {}); App.toast('Xong'); side(); });
  }

  const search = async () => { const rows = await loadList(); if (rows.length === 1) { policyId = ''; work(rows[0].id); } };
  $('#go').onclick = search;
  $('#s').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(loadList, 300); });
  $('#s').addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); search(); } });
  $('#d').onchange = loadList; $('#all').onchange = loadList;
  await loadShift(); await loadList(); side();
  $('#s').focus();
});
