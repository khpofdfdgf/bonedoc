// Trang theo dõi số thứ tự (TD-26): mở bằng QR trên phiếu, không cần đăng nhập, tự cập nhật mỗi 5 giây.
(() => {
  const P = new URLSearchParams(location.search), token = P.get('t') || '', clinic = P.get('clinic') || localStorage.getItem('clinic') || '';
  const box = document.getElementById('tk');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ST = { waiting: 'Đang chờ', called: 'Đến lượt bạn: mời vào phòng', examining: 'Đang khám', lab_wait: 'Đang chờ kết quả cận lâm sàng', done: 'Đã hoàn tất', left: 'Đã rời hàng chờ' };
  let last = null, fails = 0;
  async function tick() {
    try {
      const r = await fetch(`/api/public/track/${encodeURIComponent(token)}` + (clinic ? '?clinic=' + encodeURIComponent(clinic) : ''), { headers: clinic ? { 'X-Clinic': clinic } : {} });
      const d = await r.json();
      if (!r.ok) { box.innerHTML = `<h1>Theo dõi số thứ tự</h1><p class="msg err">${esc(d.error || 'Không tải được')}</p>`; if (r.status === 404 || r.status === 410) return; throw new Error('http'); }
      fails = 0; last = d; draw(d, false);
    } catch { fails++; if (last) draw(last, true); else if (fails > 1) box.innerHTML = '<p class="msg err">Mất kết nối. Đang thử lại…</p>'; }
    setTimeout(tick, fails ? Math.min(30000, 5000 * fails) : 5000);
  }
  function draw(d, stale) {
    const done = ['done', 'left'].includes(d.status);
    box.innerHTML = `<h1>${esc(d.clinic)}</h1><div class="clinic">Phòng ${esc(d.room)}</div>
      <div class="lbl">Số của bạn</div><div class="big">${esc(d.display_no)}</div>
      <div class="st ${d.status === 'called' ? 'called' : ''}">${esc(ST[d.status] || d.status)}</div>
      ${done ? '' : `<div class="row2"><div>Đang gọi<b>${esc(d.current || '—')}</b></div><div>Trước bạn<b>${d.status === 'waiting' ? esc(d.ahead) : 0}</b> người</div></div>
      ${d.status === 'waiting' && d.est_wait_minutes != null ? `<div class="lbl">Dự kiến chờ khoảng ${esc(d.est_wait_minutes)} phút</div>` : ''}`}
      <p class="msg">${stale ? 'Mất kết nối, đang hiện dữ liệu gần nhất. ' : ''}Tự cập nhật lúc ${esc((d.updated_at || '').slice(11, 16))}. Mã theo dõi hết hạn cuối ngày.</p>`;
  }
  if (!token) box.innerHTML = '<p class="msg err">Thiếu mã theo dõi. Hãy quét lại mã QR trên phiếu.</p>'; else tick();
})();
