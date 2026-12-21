App.view('crm_campaigns', async (el, App) => {
  const e = App.esc, I = App.icon, isMgr = App.hasRole('manager');
  const KIND = { recall: 'Nhắc tái khám (tin chăm sóc)', birthday: 'Sinh nhật (tiếp thị)', promo: 'Khuyến mãi (tiếp thị)' };
  const tabs = [['camp', 'Chiến dịch', 'megaphone'], ['promo', 'Khuyến mãi và voucher', 'receipt'], ['zalo', 'Zalo và hộp thư', 'message'], ['consent', 'Đồng ý nhận tin', 'check']];
  el.innerHTML = `<div class="tabs">${tabs.map(([k, l, ic]) => `<button data-t="${k}">${I(ic)} ${l}</button>`).join('')}</div><div id="body"></div>`;
  const body = el.querySelector('#body');
  const setTab = (k) => { el.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === k)); ({ camp, promo, zalo, consent })[k](); };
  el.querySelector('.tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); });
  const vnd = (n) => App.money(n);

  // ---------- Chiến dịch ----------
  async function camp() {
    const [cs, segs, box, promos] = await Promise.all([App.api('/api/crm/campaigns'), App.api('/api/crm/segments'), App.api('/api/crm/outbox'), App.api('/api/crm/promotions')]);
    body.innerHTML = `<div class="card"><h3>Tạo chiến dịch</h3><form id="nf" class="form-grid">
      <label>Tên<input name="name" required></label><label>Loại<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Kênh<select name="channel"><option value="sms">SMS</option><option value="zalo">Zalo</option><option value="email">Email</option></select></label>
      <label>Kênh dự phòng<select name="fallback_channel"><option value="">Không</option><option value="sms">SMS</option><option value="email">Email</option></select></label>
      <label>Nhóm khách (khuyến mãi)<select name="segment_id"><option value="">Tất cả</option>${segs.map(s => `<option value="${s.id}">${e(s.name)}</option>`).join('')}</select></label>
      <label>Ưu đãi kèm (sinh nhật)<select name="promotion_id"><option value="">Không</option>${promos.map(p => `<option value="${p.id}">${e(p.name)}</option>`).join('')}</select></label>
      <label>Hạn mã ưu đãi (ngày)<input name="voucher_days" type="number" min="1" placeholder="30"></label>
      <label style="grid-column:span 2">Nội dung ({ten} {ngay_kham} {chi_nhanh} {ma_uu_dai} {han_dung})<input name="template" required></label>
      <div style="align-self:end"><button class="pri">${I('plus')} Tạo chiến dịch</button></div></form>
      <p class="muted">Tin tiếp thị chỉ gửi cho khách đã đồng ý, trong khung giờ cho phép (mặc định 07:00-22:00), tối đa 3 tin/ngày/khách, bỏ qua khách trong danh sách không liên hệ (DNC), tự gắn nhãn [QC] và "Soạn HUY để từ chối nhận tin". Nội dung chứa từ cấm (ví dụ "khỏi 100%", "tốt nhất") không được xác nhận. Kênh hiện là mô phỏng (mock): cần đăng ký SMS brandname/Zalo OA/email thật.</p></div>
      <div id="list">${cs.map(c => `<div class="card" data-id="${c.id}"><div class="toolbar"><b>${e(c.name)}</b> <span class="tag">${e(KIND[c.kind])}</span> <span class="tag">${e(c.channel)}</span>
        ${c.needs_ad_confirmation ? (c.ad_confirmed ? '<span class="tag ok">Đã xác nhận nội dung QC</span>' : '<span class="tag warn">Chờ xác nhận nội dung QC</span>') : ''}</div>
        <div class="muted">${e(c.template)}</div>${c.warnings.map(w => `<div class="warn" style="font-weight:400">${I('alert-triangle', 14)} ${e(w)}</div>`).join('')}
        <div class="stats" style="margin-top:8px"><div class="stat"><span class="label">Đã gửi</span><span class="value">${c.summary.sent}</span></div><div class="stat"><span class="label">Thành công</span><span class="value">${c.summary.success}</span></div>
          <div class="stat"><span class="label">Thất bại</span><span class="value">${c.summary.failed}</span></div><div class="stat"><span class="label">Đã xem</span><span class="value">${c.summary.read}</span></div>
          <div class="stat"><span class="label">Chi phí (ước tính)</span><span class="value">${vnd(c.summary.cost_vnd)}</span></div></div>
        <div class="toolbar">${c.needs_ad_confirmation && isMgr ? `<button data-a="confirm" class="ghost">${I('check')} Xác nhận nội dung quảng cáo</button>` : ''}
        <button data-a="dry" class="ghost">${I('eye')} Xem trước người nhận</button><button data-a="one" class="ghost">${I('phone')} Gửi thử 1 khách</button><button data-a="run" class="pri">${I('megaphone')} Chạy chiến dịch</button></div></div>`).join('') || App.empty('Chưa có chiến dịch', 'megaphone')}</div>
      <div class="card"><div class="toolbar"><h3 class="grow">Hàng đợi tin nhắn</h3>${isMgr ? `<button id="dispatch" class="ghost">${I('refresh')} Gửi các tin đến hạn (mock)</button>` : ''}</div>
      ${box.length ? `<table><tr><th>Khách</th><th>Kênh</th><th>Loại</th><th>Giờ gửi</th><th>Trạng thái</th><th>Nội dung</th></tr>
      ${box.map(m => `<tr><td>${e(m.patient_name)}</td><td>${e(m.channel)}</td><td>${m.category === 'marketing' ? 'Tiếp thị' : 'Chăm sóc'}</td><td>${App.date(m.scheduled_at)}</td><td>${e(m.status)} ${e(m.error)}</td><td>${e(m.body)}</td></tr>`).join('')}</table>` : App.empty('Hàng đợi trống', 'message')}</div>`;
    body.querySelector('#nf').onsubmit = async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target);
      for (const k of ['fallback_channel', 'promotion_id', 'voucher_days']) if (!o[k]) delete o[k];
      o.segment_id = o.segment_id ? Number(o.segment_id) : null; if (o.promotion_id) o.promotion_id = Number(o.promotion_id); if (o.voucher_days) o.voucher_days = Number(o.voucher_days);
      const c = await App.api('/api/crm/campaigns', 'POST', o); (c.warnings || []).forEach(w => App.toast(w, true)); camp();
    };
    body.querySelectorAll('div[data-id]').forEach(d => d.addEventListener('click', async (ev) => {
      const a = ev.target.closest('button')?.dataset.a; if (!a) return; const id = d.dataset.id;
      if (a === 'confirm') { if (!confirm('Tôi xác nhận nội dung quảng cáo này phù hợp quy định về quảng cáo và khám chữa bệnh.')) return; await App.api(`/api/crm/campaigns/${id}/confirm-ad`, 'POST', { confirm: true }); }
      else { const r = await App.api(`/api/crm/campaigns/${id}/run`, 'POST', { dry_run: a === 'dry', limit: a === 'one' ? 1 : undefined });
        App.toast(`${a === 'dry' ? 'Sẽ gửi' : 'Đã xếp hàng'} ${r.queued}; loại: không đồng ý ${r.excluded.no_consent}, đã từ chối ${r.excluded.opted_out}, DNC ${r.excluded.dnc}, quá số tin/ngày ${r.excluded.daily_limit}, thiếu liên lạc ${r.excluded.no_contact}, trùng ${r.excluded.duplicate}, đã khám ${r.excluded.visited}`); }
      camp();
    }));
    body.querySelector('#dispatch')?.addEventListener('click', async () => { const r = await App.api('/api/crm/outbox/dispatch', 'POST'); App.toast(`Gửi ${r.sent}, lỗi ${r.failed}, hủy ${r.cancelled}, hoãn ${r.deferred}`); camp(); });
  }

  // ---------- Khuyến mãi và voucher ----------
  async function promo() {
    const [ps, vs, rep] = await Promise.all([App.api('/api/crm/promotions'), App.api('/api/crm/vouchers'), isMgr ? App.api('/api/crm/promotions/report') : Promise.resolve([])]);
    body.innerHTML = `${isMgr ? `<div class="card"><h3>Tạo chương trình khuyến mãi</h3><form id="pf" class="form-grid">
      <label>Tên<input name="name" required></label><label>Loại giảm<select name="kind"><option value="percent">Phần trăm</option><option value="amount">Số tiền</option></select></label>
      <label>Mức giảm (% hoặc đ)<input name="value" type="number" min="1" required></label><label>Đơn tối thiểu (đ)<input name="min_amount" type="number" min="0"></label>
      <label>Giảm tối đa (đ)<input name="max_discount" type="number" min="1"></label><label>Từ ngày<input name="start_date" type="date"></label><label>Đến ngày<input name="end_date" type="date"></label>
      <div style="align-self:end"><button class="pri">${I('plus')} Tạo chương trình</button></div></form></div>` : ''}
      <div class="card"><h3>Chương trình</h3>${ps.length ? `<table><tr><th>Tên</th><th>Giảm</th><th>Hiệu lực</th><th class="num">Voucher</th><th class="num">Lượt dùng</th><th class="num">Tiền giảm</th><th class="num">Doanh thu sau giảm</th><th>Trạng thái</th><th></th></tr>
        ${ps.map(p => `<tr data-id="${p.id}"><td>${e(p.name)}</td><td>${p.kind === 'percent' ? p.value + '%' : vnd(p.value)}${p.max_discount ? ` (tối đa ${vnd(p.max_discount)})` : ''}</td><td>${e(p.start_date)} ${p.end_date ? '→ ' + e(p.end_date) : ''}</td>
          <td class="num">${p.vouchers}</td><td class="num">${p.uses}</td><td class="num">${vnd(p.discount_total)}</td><td class="num">${vnd(p.revenue_after_discount)}</td><td><span class="tag ${p.status === 'active' ? 'ok' : 'warn'}">${p.status === 'active' ? 'Đang chạy' : 'Tạm dừng'}</span></td>
          <td>${isMgr ? `<button class="ghost" data-a="issue">${I('plus')} Phát voucher</button> <button class="ghost" data-a="toggle">${p.status === 'active' ? 'Tạm dừng' : 'Kích hoạt'}</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có chương trình khuyến mãi', 'receipt')}</div>
      <div class="card"><h3>Kiểm tra voucher</h3><form id="vf" class="toolbar"><label>Mã voucher<input name="code" required></label><label>Số tiền hóa đơn (đ)<input name="amount" type="number" min="1" required></label>
        <button class="pri">${I('search')} Kiểm tra</button></form><div id="vres"></div></div>
      <div class="card"><h3>Voucher gần đây</h3>${vs.length ? `<table><tr><th>Mã</th><th>Chương trình</th><th>Hạn</th><th class="num">Đã dùng / tối đa</th><th>Nguồn</th></tr>${vs.map(v => `<tr><td><code>${e(v.code)}</code></td><td>${e(v.promotion_name)}</td><td>${e((v.expires_at || '').slice(0, 10))}</td><td class="num">${v.used_count} / ${v.max_uses}</td><td>${v.source === 'birthday' ? 'Sinh nhật' : 'Thủ công'}</td></tr>`).join('')}</table>` : App.empty('Chưa có voucher', 'receipt')}</div>`;
    body.querySelector('#pf')?.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target);
      for (const k of Object.keys(o)) if (o[k] === '' || o[k] == null) delete o[k]; for (const k of ['value', 'min_amount', 'max_discount']) if (o[k] != null) o[k] = Number(o[k]);
      await App.api('/api/crm/promotions', 'POST', o); App.toast('Đã tạo chương trình'); promo();
    });
    body.querySelector('#vf').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target), out = body.querySelector('#vres');
      try { const r = await App.api('/api/crm/vouchers/validate', 'POST', { code: o.code, amount: Number(o.amount) }); out.innerHTML = `<p class="tag ok">${e(r.label)}. Còn phải thu ${vnd(r.final_amount)}</p>`; }
      catch (err) { out.innerHTML = `<p class="tag bad">${e(err.message)}</p>`; }
    });
    body.querySelectorAll('tr[data-id] button').forEach(b => b.addEventListener('click', async () => {
      const id = b.closest('tr').dataset.id;
      if (b.dataset.a === 'issue') { const n = Number(prompt('Số voucher cần phát (1-500):', '1')); if (!n) return; const r = await App.api('/api/crm/vouchers', 'POST', { promotion_id: Number(id), count: n }); App.toast(`Đã phát ${r.codes.length} voucher: ${r.codes.slice(0, 3).join(', ')}${r.codes.length > 3 ? '…' : ''}`); }
      else { const p = ps.find(x => String(x.id) === id); await App.api('/api/crm/promotions/' + id, 'PUT', { status: p.status === 'active' ? 'paused' : 'active' }); }
      promo();
    }));
  }

  // ---------- Zalo và hộp thư ----------
  async function zalo() {
    const [st, inbox] = await Promise.all([App.api('/api/crm/zalo/status'), App.api('/api/crm/inbox')]);
    body.innerHTML = `<div class="stats"><div class="stat"><span class="label">Kết nối Zalo OA (${e(st.mode)})</span><span class="value" style="font-size:16px">${st.connected ? 'Đang hoạt động' : 'Mất kết nối'}</span></div>
      <div class="stat"><span class="label">Token còn</span><span class="value">${st.hours_left} giờ</span></div></div>
      ${st.warning ? `<p class="warn">${I('alert-triangle', 16)} ${e(st.warning)} ${e(st.last_error || '')}</p>` : ''}
      <div class="toolbar">${isMgr ? `<button id="rf" class="ghost">${I('refresh')} Làm mới token</button>` : ''}</div><p class="muted">${e(st.note)}</p>
      <div class="card"><h3>Gửi thông báo ZNS</h3><form id="zf" class="toolbar"><label>ID bệnh nhân<input name="patient_id" type="number" required></label><label>Mã mẫu ZNS<input name="template_id" required placeholder="APPT01"></label>
        <label>Tham số (khóa=giá trị; ...)<input name="params" placeholder="ngay=2026-12-25; gio=09:00"></label><button class="pri">${I('message')} Gửi ZNS</button></form></div>
      <div class="card"><h3>Hộp thư khách nhắn về</h3>${inbox.length ? `<table><tr><th>Thời gian</th><th>Khách</th><th>Nội dung</th><th></th></tr>${inbox.map(m => `<tr data-id="${m.id}"><td>${App.date(m.received_at)}</td><td>${m.patient_name ? `${e(m.patient_name)} (${e(m.patient_code)})` : '<span class="tag warn">Chưa gắn hồ sơ</span>'}</td><td>${e(m.body)}</td>
        <td>${m.handled_at ? '<span class="tag ok">Đã xử lý</span>' : `<button class="ghost" data-a="done">${I('check')} Đã xử lý</button>`}</td></tr>`).join('')}</table>` : App.empty('Chưa có tin nhắn đến', 'message')}</div>`;
    body.querySelector('#rf')?.addEventListener('click', async () => { try { await App.api('/api/crm/zalo/token/refresh', 'POST'); App.toast('Đã làm mới token'); } catch (err) { App.toast(err.message, true); } zalo(); });
    body.querySelector('#zf').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target);
      const params = Object.fromEntries(String(o.params || '').split(';').map(x => x.split('=').map(s => s.trim())).filter(x => x[0] && x[1] != null));
      const r = await App.api('/api/crm/zalo/zns/send', 'POST', { patient_id: Number(o.patient_id), template_id: o.template_id, params }); App.toast('Đã gửi ZNS ' + r.provider_id); zalo();
    });
    body.querySelectorAll('button[data-a=done]').forEach(b => b.addEventListener('click', async () => { await App.api(`/api/crm/inbox/${b.closest('tr').dataset.id}/handled`, 'POST'); zalo(); }));
  }

  // ---------- Đồng ý nhận tin ----------
  async function consent() {
    const rep = await App.api('/api/crm/consent/report');
    body.innerHTML = `<div class="stats"><div class="stat"><span class="label">Khách</span><span class="value">${rep.summary.total}</span></div><div class="stat"><span class="label">Đồng ý tiếp thị</span><span class="value">${rep.summary.granted}</span></div>
      <div class="stat"><span class="label">Trong danh sách không liên hệ</span><span class="value">${rep.summary.in_dnc}</span></div></div>
      <div class="card">${rep.rows.length ? `<table><tr><th>Mã</th><th>Khách</th><th>Hiện tại</th><th>Thao tác gần nhất</th><th class="num">Lần từ chối</th><th>DNC</th></tr>${rep.rows.map(r => `<tr><td>${e(r.code)}</td><td>${e(r.full_name)}</td><td>${r.marketing_consent ? '<span class="tag ok">Đồng ý</span>' : '<span class="tag">Không</span>'}</td>
        <td>${r.last_action ? `${r.last_action === 'grant' ? 'Đồng ý' : 'Rút đồng ý'} ${App.date(r.last_at)}` : ''}</td><td class="num">${r.optouts}</td><td>${r.in_dnc ? '<span class="tag bad">Có</span>' : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có khách hàng', 'users')}
      <p class="muted">Lịch sử đồng ý và rút đồng ý được lưu bất biến; không thể sửa hay xóa.</p></div>`;
  }
  setTab('camp');
});
