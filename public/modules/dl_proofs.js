// Xem ảnh xác nhận giao hàng. Chỉ người có quyền delivery.proof_view; mỗi lần xem ghi nhật ký ở máy chủ.
App.view('dl_proofs', async (el, App) => {
  const load = (n) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = `/modules/${n}.js`; s.onload = ok; s.onerror = no; document.body.append(s); });
  if (!window.DL) await load('dl_common');
  const { esc, api, date } = App, DL = window.DL;
  let from = '', to = '';
  async function render() {
    const rows = await api('/api/delivery/proofs' + (from && to ? `?from=${from}&to=${to}` : ''));
    el.innerHTML = `<div class="toolbar"><label>Từ ngày <input type="date" id="f" value="${esc(from)}"></label><label>Đến ngày <input type="date" id="t" value="${esc(to)}"></label>
        <button id="go">${App.icon('search', 16)} Lọc</button><span class="grow muted">${App.icon('shield', 14)} Ảnh được mã hóa, tự xóa theo thời hạn lưu, mỗi lần xem được ghi nhật ký.</span></div>
      <div class="card">${rows.length ? `<table><tr><th>Đơn</th><th>Loại</th><th>Thời điểm</th><th>Người giao</th><th>Người nhận / lý do</th><th>Mã nhận hàng</th><th></th></tr>
      ${rows.map(p => `<tr><td>${esc(p.code)}</td><td>${p.kind === 'delivered' ? '<span class="tag ok">Đã giao</span>' : '<span class="tag bad">Thất bại</span>'}</td><td>${esc(date(p.at))}</td><td>${esc(p.by_name || '')}</td>
        <td>${esc(p.recipient_name || '')} ${esc(p.relation ? '(' + p.relation + ')' : '')} ${esc(DL.reasons[p.reason] || '')}</td><td>${p.kind === 'delivered' ? (p.otp_ok ? '<span class="tag ok">Khớp</span>' : '<span class="tag bad">Không</span>') : ''}</td>
        <td>${p.purged_at && !p.has_photo ? '<span class="muted">Đã tự xóa ' + esc(p.purged_at.slice(0, 10)) + '</span>' : p.has_photo ? `<button data-d="${p.delivery_id}" data-p="${p.id}">${App.icon('eye', 16)} Xem ảnh</button> <button class="ghost" data-h="${p.id}" data-d="${p.delivery_id}" data-on="${p.legal_hold ? 0 : 1}">${p.legal_hold ? 'Bỏ giữ' : 'Giữ do khiếu nại'}</button>${p.legal_hold ? ' <span class="tag warn">Đang giữ</span>' : ''}` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có ảnh xác nhận', 'camera')}</div>`;
    el.querySelector('#go').onclick = () => { from = el.querySelector('#f').value; to = el.querySelector('#t').value; render(); };
    el.querySelectorAll('button[data-p]').forEach(b => b.onclick = () => DL.viewProof(Number(b.dataset.d), Number(b.dataset.p)));
    el.querySelectorAll('button[data-h]').forEach(b => b.onclick = async () => {
      const on = b.dataset.on === '1', why = on ? prompt('Lý do giữ ảnh (khiếu nại, tranh chấp)') : '';
      if (on && !why) return;
      try { await api(`/api/delivery/${b.dataset.d}/proofs/${b.dataset.h}/hold`, 'POST', { hold: on, reason: why }); App.toast(on ? 'Đã giữ ảnh, không tự xóa' : 'Đã bỏ giữ'); render(); } catch { /* đã báo */ }
    });
  }
  await render();
});