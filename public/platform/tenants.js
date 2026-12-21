// Phòng khám: danh sách, tạo mới, chi tiết (gói/trạng thái/mua thêm, thuê bao, khôi phục/chuyển chủ, hỗ trợ).
P.view('tenants', async (el, P) => {
  const e = P.esc, I = P.icon;
  const [list, plans] = await Promise.all([P.api('/api/platform/tenants?usage=1'), P.api('/api/platform/plans')]);
  const lim = (n, l) => `${n ?? '-'}${l == null ? ' / ∞' : ' / ' + l}`;
  const draw = (q = '') => {
    const rows = list.filter(t => !q || (t.code + ' ' + t.name + ' ' + (t.usage?.owner?.username || '')).toLowerCase().includes(q.toLowerCase()));
    $t.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Mã</th><th>Phòng khám</th><th>Trạng thái</th><th>Gói</th><th class="num">Tài khoản</th><th class="num">Khu vực</th><th class="num">Đối tác</th><th>Chủ</th><th>Hết hạn</th><th></th></tr></thead><tbody>
      ${rows.map(t => { const u = t.usage, l = t.info.limits; return `<tr><td><b>${e(t.code)}</b></td><td>${e(t.name)}</td><td>${P.statusTag(t.status)}</td><td>${e(t.info.plan_name)}</td>
        <td class="num">${u ? lim(u.users, l.users) : '-'}</td><td class="num">${u ? lim(u.regions, l.regions) : '-'}</td><td class="num">${u ? lim(u.partners, l.partners) : '-'}</td>
        <td>${u?.owner ? `${e(u.owner.username)} ${u.owner.totp_enabled ? '<span class="tag ok">2FA</span>' : '<span class="tag warn">Chưa 2FA</span>'}` : '<span class="muted">Chưa có chủ</span>'}</td>
        <td>${e(t.plan_code === 'trial' ? t.trial_ends_at : t.period_end) || ''}</td>
        <td><button class="ghost" data-code="${e(t.code)}">${I('chevron-right', 16)} Chi tiết</button></td></tr>`; }).join('')}</tbody></table></div>` : P.empty('Không có phòng khám nào', 'building');
  };
  el.innerHTML = `<div class="toolbar"><input id="tq" type="search" placeholder="Tìm mã, tên, tài khoản chủ" aria-label="Tìm phòng khám"><span class="grow"></span>
    <button class="pri" id="tnew">${I('plus')} Tạo phòng khám</button></div>
    <div id="tcreate"></div><div class="card" id="tlist"></div>`;
  const $t = el.querySelector('#tlist'); draw();
  el.querySelector('#tq').addEventListener('input', (ev) => draw(ev.target.value));
  $t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-code]'); if (b) P.go('tenant', b.dataset.code); });
  el.querySelector('#tnew').addEventListener('click', () => {
    const box = el.querySelector('#tcreate'); if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = `<form class="card" id="nf"><h3>Tạo phòng khám mới</h3><div class="form-grid">
      <label>Mã phòng khám (3-12 ký tự, chữ in hoa/số)<input name="code" required pattern="[A-Z0-9]{3,12}" placeholder="PK002"></label>
      <label>Tên phòng khám<input name="name" required></label>
      <label>Gói<select name="plan_code">${plans.filter(p => p.active).map(p => `<option value="${e(p.code)}">${e(p.name)}</option>`).join('')}</select></label>
      <label>Tên đăng nhập của chủ<input name="owner_username" required value="chu_pk"></label>
      <label>Họ tên chủ<input name="owner_full_name"></label><label>Email liên hệ<input name="contact_email" type="email"></label>
      <label>Điện thoại<input name="contact_phone"></label><label>Mã số thuế<input name="tax_code"></label><label>Địa chỉ<input name="address"></label></div>
      <p class="muted">Mật khẩu tạm của chủ chỉ hiện một lần sau khi tạo; chủ phải đổi mật khẩu khi đăng nhập lần đầu.</p>
      <button class="pri">${I('check')} Tạo</button></form>`;
    box.querySelector('#nf').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const r = await P.api('/api/platform/tenants', 'POST', P.form(ev.target));
      box.innerHTML = `<div class="card"><h3>${I('circle-check')} Đã tạo phòng khám ${e(r.code)}</h3><div class="secret-box" role="alert">
        Tài khoản chủ: <b>${e(r.owner.username)}</b><br>Mật khẩu tạm: <code>${e(r.owner.temp_password)}</code><br>
        <span class="muted">Mật khẩu chỉ hiện một lần. Chuyển cho chủ qua kênh an toàn; hệ thống không lưu bản rõ.</span></div>
        <button class="ghost" id="cl">${I('x')} Đóng</button></div>`;
      box.querySelector('#cl').addEventListener('click', () => P.go('tenants'));
      P.toast('Đã tạo phòng khám'); list.splice(0, list.length, ...(await P.api('/api/platform/tenants?usage=1'))); draw();
    });
  });
});

P.view('tenant', async (el, P, code) => {
  const e = P.esc, I = P.icon, base = `/api/platform/tenants/${encodeURIComponent(code)}`;
  const [t, plans, sub, invs] = await Promise.all([P.api(base), P.api('/api/platform/plans'), P.api(`/api/platform/subscriptions/${encodeURIComponent(code)}`),
    P.api(`/api/platform/invoices?tenant=${encodeURIComponent(code)}`)]);
  const u = t.usage, o = u?.owner, sts = P.meta.statuses;
  const opt = (arr, sel, val = (x) => x.code, lab = (x) => x.name) => arr.map(x => `<option value="${e(val(x))}"${val(x) === sel ? ' selected' : ''}>${e(lab(x))}</option>`).join('');
  const num = (n, v) => `<input name="${n}" type="number" min="0" step="1" value="${e(v ?? 0)}">`;
  el.innerHTML = `<button class="ghost crumb" id="back">${I('arrow-left', 16)} Danh sách phòng khám</button>
    <div class="stats"><div class="stat"><div class="label">Phòng khám</div><div class="value">${e(t.code)}</div><div class="muted">${e(t.name)}</div></div>
      <div class="stat"><div class="label">Trạng thái</div><div class="value">${P.statusTag(t.status)}</div></div>
      <div class="stat"><div class="label">Gói</div><div class="value">${e(t.info.plan_name)}</div></div>
      <div class="stat"><div class="label">Tài khoản / khu vực / đối tác</div><div class="value">${u ? `${u.users} / ${u.regions} / ${u.partners}` : '-'}</div></div></div>

    <form class="card" id="ef"><h3>Gói, trạng thái, mua thêm</h3><div class="form-grid">
      <label>Tên<input name="name" value="${e(t.name)}"></label>
      <label>Gói<select name="plan_code">${opt(plans, t.plan_code)}</select></label>
      <label>Trạng thái<select name="status">${Object.keys(sts).map(k => `<option value="${k}"${k === t.status ? ' selected' : ''}>${e(sts[k])}</option>`).join('')}</select></label>
      <label>Mua thêm khu vực${num('extra_regions', t.extra_regions)}</label><label>Mua thêm tài khoản nhân viên${num('extra_users', t.extra_users)}</label><label>Mua thêm tài khoản đối tác${num('extra_partners', t.extra_partners)}</label>
      <label>Hết dùng thử<input name="trial_ends_at" type="date" value="${e(t.trial_ends_at || '')}"></label><label>Hết kỳ thuê bao<input name="period_end" type="date" value="${e(t.period_end || '')}"></label>
      <label>Mã số thuế<input name="tax_code" value="${e(t.tax_code || '')}"></label><label>Liên hệ<input name="contact_name" value="${e(t.contact_name || '')}"></label>
      <label>Điện thoại<input name="contact_phone" value="${e(t.contact_phone || '')}"></label><label>Email<input name="contact_email" value="${e(t.contact_email || '')}"></label>
      <label>Địa chỉ<input name="address" value="${e(t.address || '')}"></label><label>Ghi chú<input name="note" value="${e(t.note || '')}"></label></div>
      <p class="muted">Trạng thái do tác vụ hằng ngày tự chuyển theo hạn thanh toán; đặt tay chỉ khi cần (tạm khóa, chấm dứt).</p>
      <button class="pri">${I('save')} Lưu</button></form>

    <div class="card"><h3>Thuê bao và hóa đơn</h3>
      <form id="sf" class="form-grid"><label>Chu kỳ<select name="cycle"><option value="month"${sub.cycle === 'month' ? ' selected' : ''}>Theo tháng</option><option value="year"${sub.cycle === 'year' ? ' selected' : ''}>Theo năm (giảm 2 tháng)</option></select></label>
        <label>Ngày bắt đầu kỳ<input name="start_date" type="date" value="${e(sub.start_date || '')}"></label><label>Ngày kết thúc kỳ<input name="end_date" type="date" value="${e(sub.end_date || '')}"></label>
        <label class="chips"><span><input type="checkbox" name="auto_renew"${sub.auto_renew ? ' checked' : ''}> Tự lập hóa đơn gia hạn</span></label>
        <div style="align-self:end"><button class="ghost">${I('save')} Lưu thuê bao</button></div></form><hr>
      <form id="qf" class="form-grid"><label>Gói mới<select name="plan_code">${opt(plans.filter(p => p.active && p.code !== 'trial'), t.plan_code === 'trial' ? 'basic' : t.plan_code)}</select></label>
        <label>Chu kỳ<select name="cycle"><option value="month">Theo tháng</option><option value="year">Theo năm</option></select></label><span></span>
        <label>Khu vực mua thêm${num('extra_regions', t.extra_regions)}</label><label>Tài khoản nhân viên mua thêm${num('extra_users', t.extra_users)}</label><label>Tài khoản đối tác mua thêm${num('extra_partners', t.extra_partners)}</label></form>
      <div class="toolbar"><button id="qq">${I('search')} Xem báo giá</button><button id="qc" class="pri">${I('receipt')} Lập hóa đơn (đổi gói/mua thêm)</button><button id="qr">${I('refresh')} Lập hóa đơn gia hạn kỳ kế</button></div>
      <div id="qout"></div>
      ${invs.length ? `<div class="table-wrap"><table><thead><tr><th>Số</th><th>Loại</th><th>Kỳ</th><th class="num">Tổng</th><th>Trạng thái</th><th>Hạn</th></tr></thead><tbody>${invs.slice(0, 8).map(i => `<tr><td>${e(i.number)}</td><td>${e(i.kind)}</td><td>${e(i.period_start || '')} → ${e(i.period_end || '')}</td><td class="num">${P.money(i.total)}</td>
        <td><span class="tag ${i.status === 'paid' ? 'ok' : i.status === 'void' ? '' : i.overdue ? 'bad' : 'warn'}">${i.status === 'unpaid' && i.overdue ? 'Quá hạn' : e({ paid: 'Đã thu', unpaid: 'Chưa thu', void: 'Đã hủy' }[i.status])}</span></td><td>${e(i.due_date)}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>

    <div class="card"><h3>Chủ phòng khám</h3>
      ${o ? `<dl class="kv"><dt>Tài khoản</dt><dd>${e(o.username)} (${e(o.full_name)})</dd><dt>2FA</dt><dd>${o.totp_enabled ? 'Đang bật' : 'Chưa bật'}</dd></dl>` : '<p class="warn">Phòng khám chưa có tài khoản chủ.</p>'}
      <div class="form-grid"><form id="rf" class="spaced"><b>Khôi phục chủ (quên mật khẩu / mất 2FA)</b>
          <label>Cách đã xác minh chủ phòng khám (bắt buộc)<textarea name="verification" required placeholder="VD: gọi số đăng ký, đối chiếu CCCD và giấy phép..."></textarea></label>
          <button class="danger">${I('key')} Cấp mật khẩu tạm, tắt 2FA</button></form>
        <form id="tf" class="spaced"><b>Chuyển chủ sang nhân viên đang có</b>
          <label>Tên đăng nhập của chủ mới<input name="username" required></label><label>Lý do và căn cứ (bắt buộc)<textarea name="reason" required></textarea></label>
          <button class="danger">${I('users')} Chuyển chủ</button></form></div><div id="rout"></div></div>

    <div class="card"><h3>Truy cập hỗ trợ</h3><p class="muted">Admin hệ thống chỉ xem được cấu hình (không có bệnh án, mật khẩu, 2FA) khi chủ phòng khám cấp quyền còn hạn. Mỗi lần xem đều được ghi nhật ký ở cả hai phía.</p>
      <div id="gr"></div><button id="sv">${I('eye')} Xem cấu hình phòng khám</button><div id="sout"></div></div>

    <form class="card" id="vf"><h3>Hóa đơn dịch vụ chịu thuế (SMS, thanh toán, lưu trữ riêng, đào tạo)</h3>
      <div class="form-grid"><label>Nội dung<input name="desc" required></label><label>Số tiền (₫, chưa thuế)<input name="amount" type="number" min="1" required></label>
        <div style="align-self:end"><button>${I('receipt')} Lập hóa đơn dịch vụ</button></div></div>
      <p class="muted">Thuế GTGT tính theo ngày lập hóa đơn (8% đến 31/12/2026, 10% từ 01/01/2027, chỉnh ở Thuê bao &amp; hóa đơn &gt; Cấu hình). Phí thuê bao phần mềm: không chịu thuế GTGT. Cần kế toán xác nhận.</p></form>

    <div class="card"><h3>Thỏa thuận xử lý dữ liệu (DPA)</h3><div id="dpa"></div>
      <p class="muted">${I('shield', 14)} Máy chủ và bản sao lưu đặt tại Việt Nam. Nền tảng báo sự cố dữ liệu cho phòng khám trong 24 giờ.</p></div>

    <div class="card"><h3>Chấm dứt hợp đồng và bàn giao dữ liệu</h3><div id="term"></div></div>`;
  el.querySelector('#back').addEventListener('click', () => P.go('tenants'));
  const refresh = () => P.go('tenant', code);
  el.querySelector('#ef').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const b = P.form(ev.target);
    if (b.status === 'closed' && t.status !== 'closed' && !confirm('Chấm dứt phòng khám này? Phòng khám sẽ không đăng nhập được.')) return;
    await P.api(base, 'PUT', b); P.toast('Đã lưu'); refresh();
  });
  el.querySelector('#sf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const b = P.form(ev.target);
    for (const k of ['start_date', 'end_date']) if (!b[k]) delete b[k];
    await P.api(`/api/platform/subscriptions/${encodeURIComponent(code)}`, 'PUT', b); P.toast('Đã lưu thuê bao'); refresh();
  });
  const qbody = () => P.form(el.querySelector('#qf'));
  const showQuote = (qt, inv) => {
    el.querySelector('#qout').innerHTML = `<div class="card"><h3>${inv ? 'Đã lập hóa đơn ' + e(inv.number) : 'Báo giá'} (${qt.mode === 'prorate' ? 'nâng gói giữa kỳ theo ngày còn lại' : 'kỳ mới ' + e(qt.period_start) + ' → ' + e(qt.period_end)})</h3>
      ${qt.lines.length ? `<table><tbody>${qt.lines.map(l => `<tr><td>${e(l.desc)}</td><td class="num">${P.money(l.amount)}</td></tr>`).join('')}<tr><td><b>Cộng (chưa VAT)</b></td><td class="num"><b>${P.money(qt.subtotal)}</b></td></tr></tbody></table>` : '<p class="muted">Không phát sinh phí.</p>'}
      ${qt.note ? `<p class="muted">${e(qt.note)}</p>` : ''}${inv ? `<p class="muted">Thay đổi gói áp dụng khi hóa đơn được thanh toán. Tổng cộng VAT: <b>${P.money(inv.total)}</b>.</p>` : ''}</div>`;
  };
  const qs = () => { const b = qbody(); return new URLSearchParams(Object.fromEntries(Object.entries(b).filter(([, v]) => v !== null && v !== ''))).toString(); };
  el.querySelector('#qq').addEventListener('click', async () => showQuote(await P.api(`/api/platform/subscriptions/${encodeURIComponent(code)}/quote?${qs()}`)));
  el.querySelector('#qc').addEventListener('click', async () => { const r = await P.api(`/api/platform/subscriptions/${encodeURIComponent(code)}/change`, 'POST', qbody()); showQuote(r.quote, r.invoice); P.toast(r.invoice ? 'Đã lập hóa đơn' : 'Đã áp dụng'); });
  el.querySelector('#qr').addEventListener('click', async () => { const r = await P.api(`/api/platform/subscriptions/${encodeURIComponent(code)}/renew`, 'POST'); P.toast('Đã lập hóa đơn ' + r.number); refresh(); });
  const showSecret = (title, r) => { el.querySelector('#rout').innerHTML = `<div class="secret-box" role="alert"><b>${e(title)}</b><br>Tài khoản: <b>${e(r.username)}</b>${r.temp_password ? `<br>Mật khẩu tạm: <code>${e(r.temp_password)}</code><br><span class="muted">Chỉ hiện một lần. Chủ phải đổi mật khẩu khi đăng nhập.</span>` : ''}</div>`; };
  el.querySelector('#rf').addEventListener('submit', async (ev) => { ev.preventDefault(); if (!confirm('Cấp mật khẩu tạm và tắt 2FA của chủ? Mọi phiên của chủ bị đăng xuất.')) return; showSecret('Đã khôi phục tài khoản chủ', await P.api(base + '/owner/reset', 'POST', P.form(ev.target))); });
  el.querySelector('#tf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (!confirm('Chuyển chủ phòng khám? Chủ cũ mất quyền chủ ngay.')) return;
    const r = await P.api(base + '/owner/transfer', 'POST', P.form(ev.target)); el.querySelector('#rout').innerHTML = `<div class="card">Đã chuyển chủ từ <b>${e(r.from || '-')}</b> sang <b>${e(r.to)}</b>.</div>`; P.toast('Đã chuyển chủ');
  });
  const grants = await P.api(base + '/support');
  el.querySelector('#gr').innerHTML = grants.length ? `<div class="table-wrap"><table><thead><tr><th>Cấp lúc</th><th>Hết hạn</th><th>Lý do</th><th>Tình trạng</th></tr></thead><tbody>${grants.slice(0, 5).map(g => `<tr><td>${e(P.date(g.created_at))}</td><td>${e(P.date(g.expires_at))}</td><td>${e(g.reason)}</td><td>${g.active ? '<span class="tag ok">Còn hạn</span>' : g.revoked_at ? '<span class="tag">Đã thu hồi</span>' : '<span class="tag">Hết hạn</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Chủ chưa cấp quyền hỗ trợ.</p>';
  const tbl = (head, rows) => `<div class="table-wrap scroll-y"><table><thead><tr>${head.map(h => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${e(c ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  el.querySelector('#sv').addEventListener('click', async () => {
    const r = await P.raw(base + '/support/view');
    const out = el.querySelector('#sout');
    if (!r.ok) { out.innerHTML = `<p class="warn">${e(r.data.error || 'Không xem được')}</p>`; return; }
    const d = r.data;
    out.innerHTML = `<h3>Cấu hình (quyền đến ${e(P.date(d.grant.expires_at))})</h3><h4>Settings</h4>${tbl(['Khóa', 'Giá trị'], d.settings.map(s => [s.key, s.value]))}
      <h4>Chi nhánh</h4>${tbl(['Mã', 'Tên', 'Khu vực', 'Hoạt động'], d.branches.map(b => [b.code, b.name, b.region_id, b.active ? 'Có' : 'Không']))}
      <h4>Khu vực</h4>${tbl(['Mã', 'Tên', 'Hoạt động'], d.regions.map(b => [b.code, b.name, b.active ? 'Có' : 'Không']))}
      <h4>Tài khoản (không gồm mật khẩu, 2FA)</h4>${tbl(['Tên đăng nhập', 'Họ tên', 'Loại', 'Vai trò', 'Hoạt động'], d.users.map(x => [x.username, x.full_name, x.kind, x.roles, x.active ? 'Có' : 'Không']))}
      <h4>Nhật ký thao tác (không gồm nội dung)</h4>${tbl(['Lúc', 'Người', 'Hành động', 'Đối tượng'], d.audit.map(a => [P.date(a.at), a.username, a.action, a.entity]))}`;
  });
  el.querySelector('#vf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const o = P.form(ev.target);
    const r = await P.api(`/api/platform/tenants/${encodeURIComponent(code)}/invoice`, 'POST', { lines: [{ desc: o.desc, amount: o.amount, taxable: true }] });
    P.toast(`Đã lập hóa đơn ${r.number}: ${P.money(r.total)} (VAT ${P.money(r.vat_amount)})`); refresh();
  });
  const dpa = await P.api(base + '/dpa');
  el.querySelector('#dpa').innerHTML = dpa.accepted ? `<p><span class="tag ok">Đã chấp nhận</span> phiên bản ${e(dpa.current_version)}</p>` : `<p><span class="tag bad">Chưa chấp nhận</span> phiên bản ${e(dpa.current_version)}: chưa nên nhập dữ liệu người bệnh.</p>`
    + (dpa.acceptances.length ? `<div class="table-wrap"><table><thead><tr><th>Phiên bản</th><th>Lúc</th><th>Người chấp nhận</th></tr></thead><tbody>${dpa.acceptances.map(a => `<tr><td>${e(a.version)}</td><td>${e(P.date(a.accepted_at))}</td><td>${e(a.accepted_by_name || '')} (${e(a.accepted_by)})</td></tr>`).join('')}</tbody></table></div>` : '');
  const drawTerm = async () => {
    const tm = await P.api(base + '/termination'), box = el.querySelector('#term');
    const ST = { requested: 'Đã yêu cầu, chờ chủ xuất dữ liệu', export_ready: 'Chủ đã xuất dữ liệu, chờ xác nhận đã nhận', confirmed: 'Chủ đã xác nhận đã nhận dữ liệu', deleted: 'Đã xóa dữ liệu và hủy khóa', cancelled: 'Đã hủy' };
    if (!tm || ['deleted', 'cancelled'].includes(tm.status)) {
      box.innerHTML = `${tm ? `<p class="muted">Lần trước: ${e(ST[tm.status])}</p>` : ''}<form id="tmf" class="form-grid"><label>Lý do chấm dứt<input name="reason" required></label>
        <label>Cửa sổ xuất dữ liệu (ngày, tối thiểu 60)<input name="window_days" type="number" min="60" value="90"></label><div style="align-self:end"><button class="danger">${I('x')} Bắt đầu chấm dứt</button></div></form>
        <p class="muted">Phòng khám chuyển sang chỉ đọc, chủ xuất và xác nhận đã nhận dữ liệu. Hết cửa sổ xuất, nền tảng mới xóa dữ liệu và hủy khóa; không tự xóa khi chủ chưa xác nhận hoặc có hợp đồng lưu trữ riêng.</p>`;
      box.querySelector('#tmf').addEventListener('submit', async (ev) => { ev.preventDefault(); if (!confirm('Bắt đầu chấm dứt hợp đồng phòng khám này?')) return; await P.api(base + '/termination', 'POST', P.form(ev.target)); P.toast('Đã bắt đầu'); refresh(); });
      return;
    }
    box.innerHTML = `<dl class="kv"><dt>Trạng thái</dt><dd><span class="tag warn">${e(ST[tm.status])}</span></dd><dt>Yêu cầu</dt><dd>${e(tm.requested_date)} (${e(tm.reason || '')})</dd><dt>Hết cửa sổ xuất</dt><dd>${e(tm.window_end)}</dd>
      <dt>Xác nhận của chủ</dt><dd>${tm.confirmed_at ? `${e(tm.confirmed_by)} lúc ${e(P.date(tm.confirmed_at))}, phương án lưu bệnh án: ${e(tm.retention_plan)}` : 'Chưa'}</dd>
      <dt>Bản kê xuất</dt><dd>${tm.manifest ? `${tm.manifest.total_rows} dòng, SHA-256 ${e(tm.manifest.sha256.slice(0, 16))}…` : 'Chưa'}</dd><dt>Hợp đồng lưu trữ riêng</dt><dd><label><input type="checkbox" id="ret"${sub.retention_contract ? ' checked' : ''}> Có (không xóa dữ liệu)</label></dd></dl>
      <button id="tmx" class="danger">${I('trash')} Xóa dữ liệu và hủy khóa</button> <button id="tmc" class="ghost">${I('x')} Hủy chấm dứt</button>`;
    box.querySelector('#ret').addEventListener('change', async (ev) => { await P.api(`/api/platform/subscriptions/${encodeURIComponent(code)}`, 'PUT', { retention_contract: ev.target.checked }); P.toast('Đã lưu'); });
    box.querySelector('#tmc').addEventListener('click', async () => { await P.api(base + '/termination/cancel', 'POST'); P.toast('Đã hủy chấm dứt'); refresh(); });
    box.querySelector('#tmx').addEventListener('click', async () => { if (!confirm('Xóa vĩnh viễn dữ liệu phòng khám và hủy khóa mã hóa? Không thể hoàn tác.')) return; try { await P.api(base + '/termination/execute', 'POST'); P.toast('Đã xóa'); refresh(); } catch { /* API đã báo lý do chưa xóa được */ } });
  };
  await drawTerm();
});