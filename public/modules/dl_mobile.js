// Giao diện điện thoại (390 px) cho người giao hàng và đối tác vận chuyển: danh sách đơn, chi tiết, nhận hàng,
// giao (ảnh, chữ ký, mã nhận hàng), giao thất bại, thu hộ và nộp tiền. Dùng chung bởi dl_ship.js và dl_partner.js.
(() => {
  window.DL.mobile = async (el, App, { listUrl }) => {
    const { esc, api, money, date } = App, DL = window.DL, ic = (n) => App.icon(n, 18);
    const cfg = await api('/api/delivery/config/public');
    let tab = 'orders', timer = null;
    const call = async (fn) => { try { return await fn(); } catch { return null; } };   // App.api đã báo lỗi bằng toast
    const tabs = () => `<div class="dl-tabs"><button data-t="orders" class="${tab === 'orders' ? 'on' : ''}">${ic('truck')} Đơn giao</button><button data-t="cod" class="${tab === 'cod' ? 'on' : ''}">${ic('banknote')} Thu hộ</button></div>`;
    const wire = () => el.querySelectorAll('.dl-tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; clearInterval(timer); show(); });
    const show = () => (tab === 'cod' ? cod() : orders());

    async function orders() {
      const rows = await call(() => api(listUrl)); if (!rows) return;
      const act = rows.filter(x => ['assigned', 'in_transit', 'failed'].includes(x.status)), done = rows.filter(x => ['delivered', 'returned'].includes(x.status));
      const card = (x) => `<div class="dl-card tap ${x.overdue ? 'late' : ''} ${x.requires_cold ? 'cold' : ''}" data-id="${x.id}" role="button" tabindex="0">
        <div class="dl-head"><strong>${esc(x.code)}</strong>${DL.tag(x.status)}${x.requires_cold ? '<span class="tag">Giữ lạnh</span>' : ''}${x.overdue ? '<span class="tag bad">Quá hạn</span>' : ''}<span class="dl-money" style="margin-left:auto">${x.cod_amount ? 'Thu ' + money(x.cod_amount) : ''}</span></div>
        <div class="dl-sub">${ic('user')} ${esc(x.recipient_name || '')} · ${esc(x.recipient_phone || '')}</div>
        <div class="dl-sub">${ic('map-pin')} ${esc(x.address || '(chưa có địa chỉ)')}</div></div>`;
      el.innerHTML = `<div class="dl-wrap">${tabs()}
        ${act.length ? act.map(card).join('') : `<div class="dl-card">${App.empty('Chưa có đơn nào cần giao', 'truck')}</div>`}
        ${done.length ? `<h3 style="margin:14px 2px 6px;font-size:14px">Đã xong hôm nay</h3>${done.map(card).join('')}` : ''}</div>`;
      wire();
      el.querySelectorAll('.dl-card.tap').forEach(c => { const go = () => detail(Number(c.dataset.id)); c.onclick = go; c.onkeydown = (e) => { if (e.key === 'Enter') go(); }; });
      clearInterval(timer); timer = setInterval(() => { if (tab === 'orders' && document.body.contains(el) && !el.querySelector('[data-detail]')) orders(); }, 60000);
    }

    async function detail(id) {
      clearInterval(timer);
      const r = await call(() => api('/api/delivery/' + id)); if (!r) return orders();
      const d = r.delivery;
      const warn = r.warnings.map(w => `<div class="dl-note info">${ic('alert-triangle')} ${esc(w.message)}</div>`).join('') + r.blocks.map(w => `<div class="dl-note bad">${esc(w.message)}</div>`).join('');
      el.innerHTML = `<div class="dl-wrap" data-detail="${id}">
        <button class="ghost" id="back" style="margin-bottom:8px">${ic('arrow-left')} Danh sách đơn</button>
        <div class="dl-card"><div class="dl-head"><strong>${esc(d.code)}</strong>${DL.tag(d.status)}${d.overdue ? '<span class="tag bad">Quá hạn</span>' : ''}<span class="muted" style="margin-left:auto">Lần giao ${d.attempts}/${d.max_attempts}</span></div>
          <div class="dl-sub"><b>${esc(d.recipient_name || '')}</b> · ${esc(d.recipient_phone || '')}</div>
          <div class="dl-sub">${esc(d.address || '')}</div>
          ${d.note ? `<div class="dl-sub">Ghi chú: ${esc(d.note)}</div>` : ''}
          ${d.cod_amount ? `<div class="dl-money" style="font-size:18px;margin-top:6px">Thu hộ: ${money(d.cod_amount)}</div>` : '<div class="dl-sub">Không thu tiền</div>'}
          ${d.scheduled_at ? `<div class="dl-sub">Hẹn giao: ${esc(date(d.scheduled_at))}</div>` : ''}
          <div class="dl-btns"><a class="dl-btn" href="${esc(DL.telUrl(d.recipient_phone))}">${ic('phone')} Gọi người nhận</a>
          <a class="dl-btn" href="${esc(DL.mapUrl(d.address))}" target="_blank" rel="noopener">${ic('map-pin')} Chỉ đường</a></div>${warn}</div>
        <div id="act"></div>
        <div class="dl-card"><h3>Lịch sử</h3>${DL.timeline(r.events) || '<span class="muted">Chưa có</span>'}</div></div>`;
      el.querySelector('#back').onclick = () => { tab = 'orders'; orders(); };
      const act = el.querySelector('#act'), reload = () => detail(id);
      if (d.status === 'assigned') pickupForm(act, d, r, reload);
      else if (d.status === 'in_transit') transitForm(act, d, reload);
      else if (d.status === 'failed') act.innerHTML = `<div class="dl-note">${d.attempts >= d.max_attempts ? 'Đã hết số lần giao. Điều phối sẽ cho hoàn thuốc về kho.' : 'Đơn chờ điều phối quyết định giao lại hoặc hoàn về kho.'}</div>`;
      else if (d.status === 'delivered') act.innerHTML = `<div class="dl-note info">Đã giao ${esc(date(d.delivered_at))}.${d.cod_amount ? ' Nhớ nộp tiền thu hộ ở mục Thu hộ.' : ''}</div>`;
    }

    function pickupForm(box, d, r, reload) {
      box.innerHTML = `<div class="dl-card"><h3>Nhận hàng từ quầy dược</h3>
        ${d.has_seal ? '<label class="dl-field">Mã niêm phong trên gói<input name="seal" autocomplete="off" autocapitalize="characters"></label>' : ''}
        ${d.requires_cold ? '<label class="dl-check"><input type="checkbox" name="cold"> Tôi đã có thùng giữ lạnh (2-8 °C) cho đơn này</label>' : ''}
        <div class="dl-btns"><button class="pri" id="pick">${ic('check')} Đã nhận hàng, bắt đầu giao</button></div></div>`;
      box.querySelector('#pick').onclick = async () => {
        const body = { seal_code: box.querySelector('[name=seal]')?.value || '', cold_ack: !!box.querySelector('[name=cold]')?.checked };
        if (await call(() => api(`/api/delivery/${d.id}/pickup`, 'POST', body))) { App.toast('Đã gửi mã nhận hàng cho người nhận'); reload(); }
      };
    }

    function transitForm(box, d, reload) {
      box.innerHTML = `<div class="dl-card"><h3>${ic('check')} Giao thành công</h3>
        <div class="dl-note info">Mã nhận hàng 6 số đã gửi tới người nhận. Hỏi người nhận mã này trước khi đưa thuốc.</div>
        <label class="dl-field">Mã nhận hàng (6 số)<input class="dl-otp" name="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••"></label>
        <div class="dl-btns" style="margin-top:6px"><button id="resend" class="ghost">${ic('refresh')} Gửi lại mã</button></div>
        <label class="dl-field">Tên người nhận<input name="name" autocomplete="off" value="${esc(d.recipient_name || '')}"></label>
        <label class="dl-field">Quan hệ với người bệnh<select name="rel">${cfg.relations.map(x => `<option>${esc(x)}</option>`).join('')}</select></label>
        <div class="dl-note info">${ic('camera')} ${esc(cfg.photo_guidance)}</div>
        <div id="ph"></div>
        <label class="dl-check"><input type="checkbox" name="refuse"> Người nhận từ chối chụp ảnh (bắt buộc mã nhận hàng và chữ ký)</label>
        <div class="dl-field">Chữ ký người nhận<span id="sigreq">${cfg.require_signature ? '' : ' (không bắt buộc)'}</span><canvas class="dl-pad" id="pad" aria-label="Ô ký tên"></canvas></div>
        <div class="dl-btns" style="margin-top:6px"><button id="clr" class="ghost">${ic('x')} Xóa chữ ký</button></div>
        <div class="dl-note">${ic('camera')} ${esc(cfg.notice)}</div>
        <label class="dl-check"><input type="checkbox" name="ack"> Tôi đã thông báo cho người nhận việc chụp ảnh (mục đích, thời hạn lưu ${cfg.photo_retention_days} ngày)</label>
        <div class="dl-btns"><button class="pri" id="ok">${ic('check')} Xác nhận đã giao</button></div></div>
        <div class="dl-card"><h3>${ic('alert-triangle')} Giao không thành công</h3>
        <label class="dl-field">Lý do<select name="reason">${Object.entries(cfg.fail_reasons).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select></label>
        <label class="dl-field">Ghi chú<textarea name="fnote" maxlength="500"></textarea></label>
        <div id="fph"></div>
        <div class="dl-btns"><button class="danger" id="bad">${ic('x')} Báo giao không thành công</button></div></div>`;
      const photo = DL.photoInput(box.querySelector('#ph'), 'Ảnh gói hàng tại nơi nhận (chụp bằng camera, không cần chụp mặt)');
      const fphoto = DL.photoInput(box.querySelector('#fph'), 'Ảnh hiện trường (gói hàng, địa điểm; không cần chụp mặt)');
      const pad = DL.signPad(box.querySelector('#pad'));
      const v = (n) => box.querySelector(`[name=${n}]`);
      box.querySelector('#clr').onclick = () => pad.clear();
      v('refuse').onchange = () => { box.querySelector('#ph').hidden = v('refuse').checked; box.querySelector('#sigreq').textContent = v('refuse').checked ? ' (bắt buộc)' : (cfg.require_signature ? '' : ' (không bắt buộc)'); };
      box.querySelector('#resend').onclick = async () => { if (await call(() => api(`/api/delivery/${d.id}/otp`, 'POST', {}))) App.toast('Đã gửi lại mã nhận hàng'); };
      box.querySelector('#ok').onclick = async (e) => {
        const refuse = v('refuse').checked;
        if (!refuse && !photo.get()) return App.toast('Cần chụp ảnh gói hàng bằng camera, hoặc chọn người nhận từ chối chụp', true);
        if (!/^\d{6}$/.test(v('otp').value.trim())) return App.toast('Nhập mã nhận hàng 6 số', true);
        if (refuse && pad.empty()) return App.toast('Người nhận từ chối chụp: cần chữ ký', true);
        if (!refuse && !v('ack').checked) return App.toast('Cần báo cho người nhận về việc chụp ảnh', true);
        e.target.disabled = true;
        const g = cfg.capture_gps ? await DL.geo() : {};
        const r = await call(() => api(`/api/delivery/${d.id}/deliver`, 'POST', { otp: v('otp').value.trim(), recipient_name: v('name').value, relation: v('rel').value,
          photo: refuse ? null : photo.get(), photo_refused: refuse, signature: pad.data(), notice_ack: !refuse, ...g }));
        e.target.disabled = false;
        if (r) { App.toast(r.cod_collected ? `Đã giao. Thu hộ ${money(r.cod_collected)}` : 'Đã giao'); reload(); }
      };
      box.querySelector('#bad').onclick = async (e) => {
        if (!fphoto.get()) return App.toast('Cần chụp ảnh hiện trường', true);
        e.target.disabled = true;
        const g = cfg.capture_gps ? await DL.geo() : {};
        const r = await call(() => api(`/api/delivery/${d.id}/fail`, 'POST', { reason: v('reason').value, note: v('fnote').value, photo: fphoto.get(), ...g }));
        e.target.disabled = false;
        if (r) { App.toast(r.attempts_left ? `Đã ghi nhận. Còn ${r.attempts_left} lần giao lại` : 'Đã ghi nhận. Hết số lần giao'); reload(); }
      };
    }

    async function cod() {
      clearInterval(timer);
      const today = App.today();
      const from = el.querySelector('[name=cfrom]')?.value || today, to = el.querySelector('[name=cto]')?.value || from;
      const s = await call(() => api(`/api/delivery/cod?from=${from}&to=${to}`)); if (!s) return;
      el.innerHTML = `<div class="dl-wrap">${tabs()}
        <div class="dl-card"><div class="row"><label class="dl-field" style="margin:0">Từ ngày<input type="date" name="cfrom" value="${esc(s.from)}"></label>
          <label class="dl-field" style="margin:0">Đến ngày<input type="date" name="cto" value="${esc(s.to)}"></label></div></div>
        <div class="dl-sum"><div><b>${money(s.collected)}</b><span>Đã thu</span></div><div><b>${money(s.handed)}</b><span>Đã nộp</span></div><div><b>${money(s.pending)}</b><span>Chưa nộp</span></div></div>
        <div class="dl-card">${s.rows.length ? s.rows.map(x => `<div class="dl-line"><span style="flex:1">${esc(x.code)} · ${esc(x.recipient_name || '')}</span><b>${money(x.amount)}</b>${x.handed ? '<span class="tag ok">Đã nộp</span>' : '<span class="tag warn">Chưa nộp</span>'}</div>`).join('') : App.empty('Không có khoản thu hộ trong khoảng này', 'banknote')}
        ${s.pending ? `<div class="dl-btns"><button class="pri" id="sub">${ic('banknote')} Nộp ${money(s.pending)} cho thu ngân</button></div>` : ''}</div>
        ${s.handovers.length ? `<div class="dl-card"><h3>Phiếu nộp gần đây</h3>${s.handovers.slice(0, 8).map(h => `<div class="dl-line"><span style="flex:1">${esc(h.code)} · ${esc(date(h.created_at))}</span><b>${money(h.amount)}</b><span class="tag ${h.status === 'received' ? 'ok' : h.status === 'disputed' ? 'bad' : 'warn'}">${h.status === 'received' ? 'Đã nhận' : h.status === 'disputed' ? 'Tranh chấp' : 'Chờ nhận'}</span></div>`).join('')}</div>` : ''}</div>`;
      wire();
      el.querySelectorAll('[name=cfrom],[name=cto]').forEach(i => i.onchange = cod);
      const sub = el.querySelector('#sub');
      if (sub) sub.onclick = async () => {
        if (await call(() => api('/api/delivery/cod/handover', 'POST', { from: s.from, to: s.to }))) { App.toast('Đã tạo phiếu nộp tiền, chờ thu ngân xác nhận'); cod(); }
      };
    }
    await show();
  };
})();
