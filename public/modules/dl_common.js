// Tiện ích dùng chung của màn hình Giao thuốc (không phải tab menu): window.DL.
// Nạp bởi dl_ship.js, dl_partner.js, dl_dispatch.js... qua DL.ready().
(() => {
  if (window.DL) return;
  const CSS = `
  .dl-wrap { max-width: 640px; margin: 0 auto; padding: 10px 12px 28px; }
  .dl-wide { max-width: none; }
  .dl-tabs { display: flex; gap: 6px; margin-bottom: 10px; position: sticky; top: var(--top-h); z-index: 5; background: var(--bg); padding: 6px 0; }
  .dl-tabs button { flex: 1; height: 44px; font-weight: 600; }
  .dl-tabs button.on { background: var(--brand); color: #fff; border-color: var(--brand); }
  .dl-card { background: var(--surface); border: 1px solid var(--border-soft); border-radius: var(--radius); padding: 12px; margin-bottom: 10px; box-shadow: var(--shadow); }
  .dl-card.tap { cursor: pointer; }
  .dl-card.late { border-left: 4px solid var(--bad); }
  .dl-card.cold { border-left: 4px solid var(--info); }
  .dl-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .dl-head strong { font-size: 15px; }
  .dl-sub { color: var(--muted); font-size: 13px; margin-top: 2px; word-break: break-word; }
  .dl-money { font-weight: 700; color: var(--brand-dark); }
  .dl-btns { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
  .dl-btns > * { flex: 1 1 140px; min-height: 46px; font-size: 15px; text-decoration: none; }
  a.dl-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--text); padding: 0 14px; }
  .dl-field { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; font-size: 13px; color: var(--muted); }
  .dl-field input, .dl-field select, .dl-field textarea { height: 46px; font-size: 16px; width: 100%; }
  .dl-field textarea { height: auto; min-height: 64px; }
  .dl-otp { letter-spacing: .5em; text-align: center; font-size: 24px !important; font-weight: 700; }
  .dl-pad { width: 100%; height: 150px; border: 1px dashed var(--border); border-radius: 6px; background: #fff; touch-action: none; display: block; }
  .dl-photo { width: 100%; max-height: 220px; object-fit: contain; border-radius: 6px; background: var(--surface-2); margin-top: 6px; }
  .dl-note { background: var(--warn-bg); color: var(--warn-text); border-radius: 6px; padding: 8px 10px; font-size: 13px; margin-top: 10px; }
  .dl-note.bad { background: var(--bad-bg); color: var(--bad); }
  .dl-note.info { background: var(--brand-soft); color: var(--brand-dark); }
  .dl-line { display: flex; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--border-soft); font-size: 13px; }
  .dl-line:last-child { border: 0; }
  .dl-line time { color: var(--muted); white-space: nowrap; }
  .dl-check { display: flex; gap: 8px; align-items: flex-start; margin-top: 10px; font-size: 13px; }
  .dl-check input { margin-top: 3px; width: 20px; height: 20px; }
  .dl-sum { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px; }
  .dl-sum > div { background: var(--surface); border: 1px solid var(--border-soft); border-radius: var(--radius); padding: 8px; text-align: center; }
  .dl-sum b { display: block; font-size: 16px; }
  .dl-sum span { font-size: 11px; color: var(--muted); }
  `;
  const ST = { packed: ['warn', 'Chờ gán'], assigned: ['', 'Đã gán, chờ nhận'], in_transit: ['warn', 'Đang giao'], delivered: ['ok', 'Đã giao'], failed: ['bad', 'Giao không thành công'], returned: ['', 'Đã hoàn kho'], cancelled: ['', 'Đã hủy'], pending: ['', 'Chờ đóng gói'] };
  const EV = { assign: 'Gán người giao', reassign: 'Đổi người giao', redeliver: 'Cho giao lại', pickup: 'Nhận hàng, bắt đầu giao', delivered: 'Đã giao', failed: 'Giao không thành công', return: 'Hoàn về kho', cancel: 'Hủy đơn',
    otp_wrong: 'Nhập sai mã nhận hàng', otp_locked: 'Mã nhận hàng bị khóa', otp_resend: 'Người giao gửi lại mã', otp_reset: 'Điều phối gửi mã mới', fee: 'Tính lại phí giao', cod_submitted: 'Nộp tiền thu hộ', return_failed: 'Hoàn kho không thành công' };
  const style = document.createElement('style'); style.id = 'dl-css'; style.textContent = CSS; document.head.append(style);

  const DL = {
    ST, EV,
    reasons: { no_answer: 'Không liên lạc được người nhận', wrong_address: 'Sai hoặc không tìm thấy địa chỉ', refused: 'Người nhận từ chối nhận', absent: 'Người nhận vắng mặt', wrong_otp: 'Người nhận không có mã nhận hàng', other: 'Lý do khác', photo_refused: 'Người nhận từ chối chụp ảnh' },
    tag: (s) => `<span class="tag ${ST[s]?.[0] || ''}">${window.App.esc(ST[s]?.[1] || s)}</span>`,
    mapUrl: (addr) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr || ''),
    telUrl: (p) => 'tel:' + String(p || '').replace(/[^\d+]/g, ''),
    // Thu nhỏ ảnh bằng canvas: cạnh dài tối đa 1280 px, JPEG, giảm chất lượng đến khi <= 900 KB.
    shrink(file, maxSide = 1280, maxBytes = 900 * 1024) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file), img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(url);
          const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          let q = 0.8, out = c.toDataURL('image/jpeg', q);
          while (out.length * 0.75 > maxBytes && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
          resolve(out);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh')); };
        img.src = url;
      });
    },
    // Ô chụp ảnh: nút mở camera sau, xem trước, trả về { get() }.
    photoInput(root, label) {
      const id = 'ph' + Math.random().toString(36).slice(2, 8);
      root.innerHTML = `<label class="dl-field" for="${id}">${window.App.esc(label)}</label>
        <input id="${id}" type="file" accept="image/*" capture="environment" style="width:100%;height:auto;padding:8px">
        <img class="dl-photo" alt="" hidden>`;
      const inp = root.querySelector('input'), img = root.querySelector('img'); let data = null;
      inp.onchange = async () => {
        if (!inp.files[0]) return;
        try { data = await DL.shrink(inp.files[0]); img.src = data; img.hidden = false; } catch (e) { data = null; window.App.toast(e.message, true); }
      };
      return { get: () => data, reset: () => { data = null; img.hidden = true; inp.value = ''; } };
    },
    // Ô ký tên bằng ngón tay (canvas).
    signPad(canvas) {
      const ctx = canvas.getContext('2d'); let drawing = false, dirty = false;
      const fit = () => { const r = canvas.getBoundingClientRect(); canvas.width = Math.max(200, Math.round(r.width)); canvas.height = Math.round(r.height); ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#111'; };
      fit();
      const pos = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height]; };
      canvas.addEventListener('pointerdown', (e) => { drawing = true; canvas.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + .1, y + .1); ctx.stroke(); dirty = true; });
      canvas.addEventListener('pointermove', (e) => { if (!drawing) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); });
      for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { drawing = false; });
      return { empty: () => !dirty, clear: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); dirty = false; }, data: () => (dirty ? canvas.toDataURL('image/png') : null) };
    },
    geo: () => new Promise((ok) => {
      if (!navigator.geolocation) return ok({});
      navigator.geolocation.getCurrentPosition((p) => ok({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }), () => ok({}), { timeout: 4000, maximumAge: 60000 });
    }),
    // Xem ảnh xác nhận: mỗi lần mở là một lần ghi nhật ký ở máy chủ. Hiện trong hộp thoại dialog.
    async viewProof(deliveryId, proofId) {
      const { esc, api, date } = window.App;
      let p; try { p = await api(`/api/delivery/${deliveryId}/proofs/${proofId}`); } catch { return; }
      const dlg = document.createElement('dialog');
      dlg.style.cssText = 'max-width:min(560px,96vw);width:100%;border:1px solid var(--border);border-radius:10px;padding:14px;';
      dlg.innerHTML = `<h3 style="margin:0 0 8px">${p.kind === 'delivered' ? 'Ảnh xác nhận đã giao' : 'Ảnh giao không thành công'}</h3>
        <div class="muted">${esc(date(p.at))}${p.recipient_name ? ' · ' + esc(p.recipient_name) + ' (' + esc(p.relation || '') + ')' : ''}${p.reason ? ' · ' + esc(DL.reasons?.[p.reason] || p.reason) : ''}</div>
        ${p.photo ? `<img alt="Ảnh xác nhận" src="${esc(p.photo)}" style="width:100%;margin-top:8px;border-radius:6px">` : ''}
        ${p.signature ? `<div class="muted" style="margin-top:8px">Chữ ký</div><img alt="Chữ ký" src="${esc(p.signature)}" style="width:100%;max-height:140px;object-fit:contain;background:#fff;border:1px solid var(--border-soft);border-radius:6px">` : ''}
        ${p.lat != null ? `<div class="muted" style="margin-top:6px">Vị trí: ${esc(p.lat)}, ${esc(p.lng)}</div>` : ''}
        ${p.note ? `<div style="margin-top:6px">${esc(p.note)}</div>` : ''}
        ${p.legal_hold ? `<div class="muted">Đang giữ do khiếu nại: ${esc(p.hold_reason || '')}</div>` : ''}
        <p class="muted" style="font-size:12px">Việc xem ảnh được ghi vào nhật ký. Ảnh tự xóa theo thời hạn lưu.</p>
        <div class="toolbar"><button class="pri" data-x>Đóng</button></div>`;
      document.body.append(dlg);
      dlg.querySelector('[data-x]').onclick = () => dlg.close();
      dlg.addEventListener('close', () => dlg.remove());
      dlg.showModal();
    },
    timeline(events) {
      const { esc, date } = window.App;
      return events.length ? events.map(e => `<div class="dl-line"><time>${esc(date(e.at))}</time><span>${esc(EV[e.event] || e.event)}${e.actor ? ' · ' + esc(e.actor) : ''}</span></div>`).join('') : '';
    },
  };
  window.DL = DL;
})();
