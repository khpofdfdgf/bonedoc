// Tab "Sổ quỹ & ca" (finance): mở/chốt ca, phiếu thu chi, sổ quỹ, đối soát giao dịch. Không dùng onclick nội tuyến (CSP).
App.view('fin_cashbook', async (el, App) => {
  const isBook = App.hasRole('accountant') || App.hasRole('manager');
  const api = (u, m, b) => App.api('/api/finance' + u, m, b);
  const SYSTEM = ['kiem_ke_thua', 'kiem_ke_thieu', 'dieu_chinh_ca', 'ban_goi', 'hoan_goi', 'phi_pos'];
  let tab = 'book', fund = 'cash';

  el.innerHTML = `<div class="tabs" role="tablist"><button data-t="book" role="tab">${App.icon('wallet', 16)} Ca và sổ quỹ</button>${isBook ? `<button data-t="recon" role="tab">${App.icon('refresh', 16)} Đối soát</button>` : ''}</div><div id="body"></div>`;
  const body = el.querySelector('#body');
  el.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; draw(); });
  const draw = () => { el.querySelectorAll('.tabs [data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); }); return tab === 'recon' ? recon() : book(); };
  const fileB64 = (f) => new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.readAsDataURL(f); });

  async function book() {
    const [cur, cats, bk, shifts] = await Promise.all([api('/shifts/current'), api('/cashbook/categories'), api('/cashbook?fund=' + fund), api('/shifts')]);
    const s = cur.shift;
    body.innerHTML = `<div class="card"><h3>${App.icon('timer', 18)} Ca thu ngân</h3>${s ? `<div class="stats"><div class="stat"><div class="label">Ca đang mở</div><div class="value">#${s.id} · ${App.esc(s.counter)}</div></div><div class="stat"><div class="label">Quỹ tiền mặt hiện tại</div><div class="value">${App.money(cur.cash_balance)}</div></div></div>
      <form id="cl" class="toolbar"><input type="number" name="counted_cash" min="0" placeholder="Tiền kiểm đếm thực tế" aria-label="Tiền kiểm đếm" required><input name="explanation" class="grow" placeholder="Giải trình (bắt buộc nếu chênh lệch)"><button class="danger">${App.icon('lock', 16)} Chốt ca</button></form>`
      : `<div class="toolbar"><span class="tag warn">Chưa mở ca</span><button class="pri" id="op">${App.icon('plus', 16)} Mở ca (Q1)</button></div>`}
      ${shifts.length ? `<div><table><thead><tr><th>Ca</th><th>Thu ngân</th><th>Mở</th><th>Chốt</th><th class="num">Kỳ vọng</th><th class="num">Kiểm đếm</th><th class="num">Chênh</th></tr></thead><tbody>${shifts.map(x => `<tr><td>#${x.id} ${App.esc(x.counter)}</td><td>${App.esc(x.cashier_name)}</td><td>${App.date(x.opened_at)}</td><td>${App.date(x.closed_at)}</td>
      <td class="num">${x.expected_cash == null ? '' : App.money(x.expected_cash)}</td><td class="num">${x.counted_cash == null ? '' : App.money(x.counted_cash)}</td><td class="num">${x.diff ? `<span class="tag bad">${App.money(x.diff)}</span>` : x.diff === 0 ? '0' : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có ca nào', 'timer')}</div>
      <div class="card"><h3>${App.icon('receipt', 18)} Phiếu thu / chi nội bộ</h3><form id="f"><div class="form-grid"><label>Loại<select name="kind"><option value="thu">Thu</option><option value="chi">Chi</option></select></label>
      <label>Quỹ<select name="fund"><option value="cash">Tiền mặt</option>${isBook ? '<option value="bank">Tiền gửi</option>' : ''}</select></label>
      <label>Danh mục<select name="category" required><option value="">-- Chọn danh mục --</option>${Object.entries(cats).flatMap(([k, o]) => Object.entries(o).filter(([c]) => !SYSTEM.includes(c)).map(([c, n]) => `<option value="${c}">${k === 'thu' ? 'Thu' : 'Chi'}: ${App.esc(n)}</option>`)).join('')}</select></label>
      <label>Số tiền (₫)<input type="number" name="amount" min="1" required></label><label>Diễn giải<input name="memo" required></label><label>Mã duyệt (chi vượt hạn mức)<input type="number" name="approval_id"></label>
      <label>Chứng từ (PDF/PNG/JPG)<input type="file" id="att" accept=".pdf,.png,.jpg,.jpeg"></label></div><div class="toolbar"><button class="pri">${App.icon('save', 16)} Ghi sổ</button></div></form></div>
      <div class="card"><h3>${App.icon('log', 18)} Sổ quỹ</h3><div class="toolbar"><select id="fd" aria-label="Quỹ"><option value="cash" ${fund === 'cash' ? 'selected' : ''}>Tiền mặt</option><option value="bank" ${fund === 'bank' ? 'selected' : ''}>Tiền gửi ngân hàng</option></select>
      ${isBook ? `<a href="/api/finance/cashbook/export?fund=${fund}" target="_blank" rel="noopener">${App.icon('download', 16)} Xuất sổ quỹ (S07-DN, CSV)</a>` : ''}<span class="muted">${bk.from} → ${bk.to}</span></div>
      <div class="stats"><div class="stat"><div class="label">Đầu kỳ</div><div class="value">${App.money(bk.opening)}</div></div><div class="stat"><div class="label">Thu</div><div class="value">${App.money(bk.thu)}</div></div><div class="stat"><div class="label">Chi</div><div class="value">${App.money(bk.chi)}</div></div><div class="stat"><div class="label">Cuối kỳ</div><div class="value"><b>${App.money(bk.closing)}</b></div></div></div>
      ${bk.rows.length ? `<div><table><thead><tr><th>Ngày</th><th>Số CT</th><th>Diễn giải</th><th class="num">Thu</th><th class="num">Chi</th><th class="num">Tồn</th></tr></thead><tbody>${bk.rows.map(x => `<tr><td>${App.date(x.occurred_at)}</td><td>${App.esc(x.code)}</td><td>${App.esc(x.memo || '')} <span class="muted">[${App.esc(x.category)}]</span></td>
      <td class="num">${x.kind === 'thu' ? App.money(x.amount) : ''}</td><td class="num">${x.kind === 'chi' ? App.money(x.amount) : ''}</td><td class="num">${App.money(x.balance)}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có phát sinh trong kỳ', 'wallet')}
      <p class="muted">Sổ quỹ chỉ thêm, không sửa/xóa; sai sót được điều chỉnh bằng bút toán có duyệt.</p></div>`;
    body.querySelector('#op')?.addEventListener('click', async () => { await api('/shifts/open', 'POST', { counter: 'Q1' }); draw(); });
    body.querySelector('#cl')?.addEventListener('submit', async (e) => { e.preventDefault(); const r = await api('/shifts/close', 'POST', App.form(e.target)); App.toast(`Đã chốt ca. Chênh lệch: ${App.money(r.diff)}`); draw(); });
    body.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const b = App.form(e.target); delete b.undefined; if (!b.approval_id) delete b.approval_id;
      const r = await api('/cashbook', 'POST', b), f = body.querySelector('#att').files[0];
      if (f) await api('/attachments', 'POST', { ref_type: 'cashbook', ref_id: r.id, filename: f.name, content_base64: await fileB64(f) });
      App.toast('Đã ghi phiếu ' + r.code); draw();
    };
    body.querySelector('#fd').onchange = (e) => { fund = e.target.value; draw(); };
  }

  async function recon() {
    const from = body.dataset.from || App.today().slice(0, 8) + '01', to = body.dataset.to || App.today();
    const [pend, sm] = await Promise.all([api('/reconciliation?status=pending'), api(`/reconciliation/summary?from=${from}&to=${to}`)]);
    body.innerHTML = `<div class="toolbar"><input type="date" id="rf" value="${from}" aria-label="Từ ngày"><input type="date" id="rt" value="${to}" aria-label="Đến ngày"><button id="rg">${App.icon('refresh', 16)} Xem kỳ</button>
      <a href="/api/finance/reconciliation/minutes?from=${from}&to=${to}" target="_blank" rel="noopener">${App.icon('download', 16)} Xuất biên bản đối soát</a></div>
      <div class="stats"><div class="stat"><div class="label">Giao dịch ngân hàng</div><div class="value">${sm.bank_tx}</div></div><div class="stat"><div class="label">Tỷ lệ tự khớp</div><div class="value">${sm.auto_match_rate == null ? '-' : sm.auto_match_rate + '%'}</div></div>
      <div class="stat"><div class="label">Thừa (chưa khớp phiếu)</div><div class="value">${App.money(sm.excess_amount)}</div></div><div class="stat"><div class="label">Thiếu (chưa có giao dịch NH)</div><div class="value">${App.money(sm.missing_amount)}</div></div>
      <div class="stat"><div class="label">Phí POS chưa ghi nhận</div><div class="value">${App.money(sm.pos_fee_unsettled.fee)}</div></div></div>
      <div class="card"><h3>Chờ xác nhận (CK/QR nhập tay)</h3>${pend.length ? `<div><table><thead><tr><th>Loại</th><th>Phiếu</th><th>Mã GD</th><th class="num">Số tiền</th><th>Người nhập</th><th></th></tr></thead><tbody>${pend.map(x => `<tr><td>${x.kind === 'payment' ? 'Thanh toán' : 'Tạm ứng'}</td><td>${App.esc(x.receipt_code || '')}</td><td>${App.esc(x.tx_ref || '')}</td><td class="num">${App.money(x.amount)}</td><td>${App.esc(x.entered_by_name || '')}</td>
        <td><button class="pri" data-ok="${x.id}">${App.icon('check', 16)} Xác nhận</button> <button class="danger" data-no="${x.id}">${App.icon('x', 16)} Từ chối</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có khoản nào chờ xác nhận', 'check')}<p class="muted">Người xác nhận phải khác người nhập. Chưa đối soát thì chưa tính là đã thu và chưa xuất được hóa đơn. Bản ghi đã đối soát bị khóa.</p></div>
      <div class="card"><h3>Giao dịch ngân hàng chưa khớp phiếu (thừa)</h3>${sm.unmatched.length ? `<div><table><thead><tr><th>Mã GD</th><th>Nội dung</th><th class="num">Số tiền</th><th></th></tr></thead><tbody>${sm.unmatched.map(x => `<tr><td>${App.esc(x.tx_ref)}</td><td>${App.esc(x.content || '')}</td><td class="num">${App.money(x.amount)}</td>
        <td><button data-ln="${x.id}">${App.icon('handshake', 16)} Khớp vào phiếu</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có giao dịch thừa', 'check')}</div>
      <div class="card"><h3>Ghi nhận trong hệ thống nhưng chưa có giao dịch ngân hàng (thiếu)</h3>${sm.missing.length ? `<div><table><thead><tr><th>Số CT</th><th>Phiếu</th><th>Mã GD</th><th class="num">Số tiền</th></tr></thead><tbody>${sm.missing.map(x => `<tr><td>${App.esc(x.voucher_no)}</td><td>${App.esc(x.receipt_code)}</td><td>${App.esc(x.ref_code || '')}</td><td class="num">${App.money(x.amount)}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có khoản thiếu', 'check')}</div>
      <div class="card"><h3>Phí POS</h3><div class="toolbar"><button id="pos" ${sm.pos_fee_unsettled.fee ? '' : 'disabled'}>${App.icon('banknote', 16)} Ghi nhận ${App.money(sm.pos_fee_unsettled.fee)} phí POS thành chi phí</button></div></div>`;
    const rerun = () => { body.dataset.from = body.querySelector('#rf').value; body.dataset.to = body.querySelector('#rt').value; recon(); };
    body.querySelector('#rg').onclick = rerun;
    body.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => { await api(`/reconciliation/${b.dataset.ok}/confirm`, 'POST', {}); App.toast('Đã xác nhận'); recon(); });
    body.querySelectorAll('[data-no]').forEach(b => b.onclick = async () => { const note = prompt('Lý do từ chối (≥ 5 ký tự)'); if (!note) return; await api(`/reconciliation/${b.dataset.no}/reject`, 'POST', { note }); App.toast('Đã từ chối'); recon(); });
    body.querySelectorAll('[data-ln]').forEach(b => b.onclick = async () => { const rid = prompt('Số id phiếu thu cần khớp'); if (!rid) return; await api(`/reconciliation/bank-tx/${b.dataset.ln}/link`, 'POST', { receipt_id: Number(rid) }); App.toast('Đã khớp, chờ người khác xác nhận'); recon(); });
    body.querySelector('#pos').onclick = async () => { const r = await api('/reconciliation/pos-settle', 'POST', { from, to }); App.toast(`Đã ghi nhận phí POS ${App.money(r.total)}`); recon(); };
  }
  draw();
});
