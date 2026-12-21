App.view('sub_billing', async (el, App) => {
  const e = App.esc, I = App.icon;
  const ov = await App.api('/api/sub/overview');
  if (ov.standalone) { el.innerHTML = `<div class="card">${App.empty(ov.message, 'info')}</div>`; return; }
  const t = ov.tenant, plan = ov.plan, L = ov.limits;
  const STATUS = { trial: ['Dùng thử', 'warn'], active: ['Đang hoạt động', 'ok'], grace: ['Ân hạn thanh toán', 'warn'], restricted: ['Hạn chế do quá hạn', 'bad'], read_only: ['Chỉ đọc do quá hạn', 'bad'], suspended: ['Tạm khóa', 'bad'] };
  const NOTE = { grace: 'Đã quá hạn thanh toán: vẫn dùng đủ tính năng trong thời gian ân hạn. Vui lòng thanh toán hóa đơn.', restricted: 'Quá hạn: tạm khóa báo cáo và phần tạo mới của CRM, đối tác, API. Tiếp đón, khám, kê đơn, phát thuốc, thu tiền vẫn dùng được.', read_only: 'Quá hạn lâu: phòng khám chỉ xem và xuất dữ liệu được. Dữ liệu y tế không bị xóa.' };
  const st = STATUS[t.status] || [t.status, ''];
  const KIND = { new: 'Kỳ đầu', renewal: 'Gia hạn', upgrade: 'Nâng gói/mua thêm' };
  const meter = (label, used, lim) => `<tr><td>${e(label)}</td><td class="num">${used}</td><td class="num">${lim == null ? 'Không giới hạn' : lim}</td>
    <td>${lim != null && used >= lim ? '<span class="tag bad">Đã đủ</span>' : lim != null && used >= lim * 0.8 ? '<span class="tag warn">Sắp đủ</span>' : '<span class="tag ok">Còn chỗ</span>'}</td></tr>`;
  const invTag = (i) => (i.status === 'paid' ? '<span class="tag ok">Đã thanh toán</span>' : i.status === 'void' ? '<span class="tag">Đã hủy</span>' : i.overdue ? '<span class="tag bad">Quá hạn</span>' : '<span class="tag warn">Chờ thanh toán</span>');
  const reqLabel = (p) => [p.plan_code && 'Gói ' + p.plan_code, p.extra_regions != null && `Khu vực mua thêm: ${p.extra_regions}`, p.extra_users != null && `Tài khoản mua thêm: ${p.extra_users}`, p.extra_partners != null && `Đối tác mua thêm: ${p.extra_partners}`].filter(Boolean).join(', ');
  const render = async () => {
    const ov2 = await App.api('/api/sub/overview');
    el.innerHTML = `${NOTE[t.status] ? `<div class="card warn">${I('alert-triangle', 16)} ${e(NOTE[t.status])}</div>` : ''}
      <div class="stats"><div class="stat"><div class="label">Gói hiện tại</div><div class="value">${e(plan.name)}</div></div>
        <div class="stat"><div class="label">Trạng thái</div><div class="value"><span class="tag ${st[1]}">${e(st[0])}</span></div></div>
        <div class="stat"><div class="label">${t.plan_code === 'trial' ? 'Hết dùng thử' : 'Hết kỳ thanh toán'}</div><div class="value">${e((t.plan_code === 'trial' ? t.trial_ends_at : t.period_end) || '-')}</div></div>
        <div class="stat"><div class="label">Chu kỳ</div><div class="value">${ov.subscription.cycle === 'year' ? 'Năm' : 'Tháng'}</div></div></div>
      <div class="card"><h3>Giới hạn và mức dùng</h3><div class="table-wrap"><table><thead><tr><th>Mục</th><th class="num">Đang dùng</th><th class="num">Giới hạn</th><th></th></tr></thead><tbody>
        ${meter('Tài khoản nhân viên', ov.usage.users, L.users)}${meter('Khu vực', ov.usage.regions, L.regions)}${meter('Tài khoản đối tác', ov.usage.partners, L.partners)}</tbody></table></div>
        <p class="muted">Tính năng của gói: ${e((plan.features || []).join(', ') || '-')}</p></div>
      <div class="card"><h3>Hóa đơn thuê bao</h3>${ov2.invoices.length ? `<div class="table-wrap"><table id="it"><thead><tr><th>Số</th><th>Loại</th><th>Kỳ</th><th class="num">Tổng</th><th>Hạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>
        ${ov2.invoices.map(i => `<tr><td>${e(i.number)}</td><td>${e(KIND[i.kind] || i.kind)}</td><td>${e(i.period_start || '')} → ${e(i.period_end || '')}</td><td class="num">${App.money(i.total)}</td><td>${e(i.due_date)}</td><td>${invTag(i)}</td>
          <td><button class="ghost" data-id="${i.id}">${I(i.status === 'unpaid' ? 'qr' : 'eye', 16)} ${i.status === 'unpaid' ? 'Thanh toán' : 'Xem'}</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có hóa đơn', 'receipt')}
        <div id="idet"></div></div>
      <form class="card" id="rq"><h3>Yêu cầu nâng gói / mua thêm</h3><div class="form-grid">
        <label>Gói muốn dùng<select name="plan_code"><option value="">Giữ gói hiện tại</option>${ov.plans.filter(p => p.code !== 'trial').map(p => `<option value="${e(p.code)}">${e(p.name)}: ${App.money(p.price_month)}/tháng</option>`).join('')}</select></label>
        <label>Chu kỳ<select name="cycle"><option value="">Giữ nguyên</option><option value="month">Theo tháng</option><option value="year">Theo năm (giảm 2 tháng)</option></select></label><span></span>
        <label>Tổng khu vực mua thêm<input name="extra_regions" type="number" min="0" placeholder="${t.extra_regions}"></label><label>Tổng tài khoản mua thêm<input name="extra_users" type="number" min="0" placeholder="${t.extra_users}"></label>
        <label>Tổng đối tác mua thêm<input name="extra_partners" type="number" min="0" placeholder="${t.extra_partners}"></label></div>
        <label class="muted" style="display:block">Ghi chú<input name="note" maxlength="300" style="width:100%"></label>
        <p class="muted">Nền tảng sẽ xem xét, lập hóa đơn (nâng giữa kỳ tính theo số ngày còn lại) và áp dụng sau khi bạn thanh toán.</p>
        <button class="pri">${I('check')} Gửi yêu cầu</button>
        ${ov2.requests.length ? `<div class="table-wrap gap-top"><table><thead><tr><th>Lúc</th><th>Yêu cầu</th><th>Trạng thái</th></tr></thead><tbody>${ov2.requests.map(r => `<tr><td>${e(App.date(r.created_at))}</td><td>${e(reqLabel(r.payload))}${r.note ? ' - ' + e(r.note) : ''}</td><td>${r.status === 'open' ? '<span class="tag warn">Chờ xử lý</span>' : r.status === 'done' ? '<span class="tag ok">Đã duyệt</span>' : '<span class="tag bad">Từ chối</span>'} ${e(r.handled_note || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}</form>
      <div class="card"><h3>${I('shield', 18)} Thỏa thuận xử lý dữ liệu (DPA)</h3>
        <p class="muted">Phòng khám là bên kiểm soát dữ liệu, nền tảng là bên xử lý. ${ov2.compliance ? `Máy chủ và bản sao lưu đặt tại ${ov2.compliance.data_residency === 'VN' ? 'Việt Nam' : e(ov2.compliance.data_residency)}. Nền tảng báo sự cố dữ liệu cho bạn trong ${e(ov2.compliance.breach_notice_hours)} giờ.` : ''}</p>
        <div id="dpa"></div></div>
      <div class="card"><h3>${I('download', 18)} Xuất dữ liệu và chấm dứt hợp đồng</h3>
        <p class="muted">Bạn luôn xuất được dữ liệu của phòng khám, kể cả khi quá hạn thanh toán. Không có dữ liệu y tế nào bị xóa vì nợ phí.</p>
        <div class="toolbar"><button id="exm">${I('list-ordered', 16)} Tạo bản kê và mã băm</button><button id="exd" class="pri">${I('download', 16)} Tải dữ liệu (JSON)</button></div><div id="exo"></div><div id="trm"></div></div>
      <div class="card"><h3>Quyền hỗ trợ cho quản trị hệ thống</h3>
        <p class="muted">Cấp quyền có thời hạn để nhân viên nền tảng xem CẤU HÌNH phòng khám (cài đặt, chi nhánh, khu vực, danh sách tài khoản, nhật ký thao tác). Không xem bệnh án, mật khẩu, 2FA. Mỗi lần xem đều được ghi nhật ký của phòng khám.</p>
        <form id="sg" class="form-grid"><label>Số giờ (1-8)<input name="hours" type="number" min="1" max="8" value="4" required></label><label style="grid-column: span 2">Lý do<input name="reason" required minlength="5" placeholder="VD: nhờ hỗ trợ cấu hình hóa đơn"></label>
          <div style="align-self:end"><button class="pri">${I('key')} Cấp quyền</button></div></form>
        ${ov2.grants.length ? `<div class="table-wrap gap-top"><table id="gt"><thead><tr><th>Cấp lúc</th><th>Hết hạn</th><th>Lý do</th><th>Đã xem</th><th></th></tr></thead><tbody>${ov2.grants.map(g => `<tr><td>${e(App.date(g.created_at))}</td><td>${e(App.date(g.expires_at))}</td><td>${e(g.reason)}</td><td>${g.used_at ? e(App.date(g.used_at)) : '-'}</td>
          <td>${g.active ? `<button class="danger" data-id="${g.id}">${I('x', 16)} Thu hồi</button>` : `<span class="tag">${g.revoked_at ? 'Đã thu hồi' : 'Hết hạn'}</span>`}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
    const dp = await App.api('/api/sub/dpa'), dbox = el.querySelector('#dpa');
    dbox.innerHTML = `${dp.accepted ? `<p><span class="tag ok">Đã chấp nhận</span> phiên bản ${e(dp.document.version)} bởi ${e(dp.last.accepted_by_name || dp.last.accepted_by)} lúc ${e(App.date(dp.last.accepted_at))}</p>` : `<p class="warn">${I('alert-triangle', 16)} Chưa chấp nhận phiên bản ${e(dp.document?.version || '')}. Cần chấp nhận trước khi nhập dữ liệu người bệnh.</p>`}
      <details${dp.accepted ? '' : ' open'}><summary>Xem nội dung (${dp.document?.terms.length || 0} mục)</summary>${(dp.document?.terms || []).map(t => `<p><b>${e(t.title)}.</b> ${e(t.text)}</p>`).join('')}<p class="muted">${e(dp.document?.draft || '')}</p></details>
      ${dp.accepted ? '' : `<label class="check"><input type="checkbox" id="dpa_ok"> Tôi đại diện phòng khám đồng ý thỏa thuận này</label><button id="dpa_go" class="pri gap-top">${I('check', 16)} Chấp nhận</button>`}`;
    dbox.querySelector('#dpa_go')?.addEventListener('click', async () => { if (!dbox.querySelector('#dpa_ok').checked) { App.toast('Hãy tích đồng ý', true); return; } await App.api('/api/sub/dpa/accept', 'POST', { version: dp.document.version, agree: true }); App.toast('Đã chấp nhận'); render(); });
    const tm = ov2.termination, exo = el.querySelector('#exo');
    el.querySelector('#exm').addEventListener('click', async () => { const m = await App.api('/api/sub/export', 'POST'); exo.innerHTML = `<p>Đã tạo bản kê: <b>${m.total_rows}</b> dòng, ${m.tables.length} bảng. SHA-256: <code>${e(m.sha256)}</code></p>`; if (tm) render(); });
    el.querySelector('#exd').addEventListener('click', async () => { const r = await fetch('/api/sub/export/data', { headers: { 'X-Requested-With': 'clinic', 'X-Clinic': App.clinic() } }); if (!r.ok) { App.toast('Không tải được', true); return; } const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'xuat-du-lieu.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
    if (tm) {
      const ST = { requested: 'Nền tảng đã bắt đầu chấm dứt hợp đồng: hãy xuất dữ liệu', export_ready: 'Đã xuất dữ liệu: xác nhận đã nhận để hoàn tất', confirmed: 'Bạn đã xác nhận nhận dữ liệu' };
      el.querySelector('#trm').innerHTML = `<hr><p class="warn">${I('alert-triangle', 16)} ${e(ST[tm.status] || tm.status)}. Sau ${e(tm.window_end)} ${ov2.retention_contract ? '(có hợp đồng lưu trữ riêng: không xóa)' : 'nền tảng xóa dữ liệu và hủy khóa mã hóa'}. Nghĩa vụ lưu bệnh án thuộc phòng khám.</p>
        ${tm.status === 'export_ready' ? `<form id="tcf" class="form-grid"><label style="grid-column: span 2">Phương án lưu trữ bệnh án sau khi chấm dứt<input name="retention_plan" required minlength="5"></label><label class="check"><input type="checkbox" name="received"> Tôi xác nhận đã nhận đầy đủ dữ liệu</label>
          <div><button class="danger">${I('check', 16)} Xác nhận đã nhận</button></div></form>` : tm.status === 'confirmed' ? `<p>Đã xác nhận bởi ${e(tm.confirmed_by)} lúc ${e(App.date(tm.confirmed_at))}.</p>` : ''}`;
      el.querySelector('#tcf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api('/api/sub/termination/confirm', 'POST', App.form(ev.target)); App.toast('Đã xác nhận'); render(); });
    }    el.querySelector('#it')?.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button[data-id]'); if (!b) return;
      const i = await App.api('/api/sub/invoices/' + b.dataset.id), box = el.querySelector('#idet');
      box.innerHTML = `<hr><h3>Hóa đơn ${e(i.number)} ${invTag({ ...i, overdue: i.status === 'unpaid' && i.due_date < App.today() })}</h3><div class="qr-inv"><div style="flex:1;min-width:260px"><table><tbody>
        ${i.lines.map(l => `<tr><td>${e(l.desc)}${l.vat_rate ? ' (VAT ' + e(l.vat_rate) + '%)' : ''}</td><td class="num">${App.money(l.amount)}</td></tr>`).join('')}<tr><td>Cộng</td><td class="num">${App.money(i.subtotal)}</td></tr><tr><td>Thuế GTGT${i.vat_label ? ' - ' + e(i.vat_label) : ''}</td><td class="num">${App.money(i.vat_amount)}</td></tr>
        <tr><td><b>Tổng thanh toán</b></td><td class="num"><b>${App.money(i.total)}</b></td></tr></tbody></table>${i.vat_note ? `<p class="muted">${e(i.vat_note)}</p>` : ''}
        ${i.status === 'unpaid' ? `<dl class="kv"><dt>Chuyển khoản tới</dt><dd>${e(i.bank.name)}</dd><dt>Số tài khoản</dt><dd>${e(i.bank.account)} (BIN ${e(i.bank.bin)})</dd><dt>Nội dung</dt><dd><b>${e(i.bank.content)}</b></dd><dt>Số tiền</dt><dd><b>${App.money(i.total)}</b></dd></dl>
        <p class="muted">${I('info', 14)} Chế độ thử: mã VietQR dưới đây và tài khoản nhận chưa nối ngân hàng thật. Sau khi chuyển khoản, nền tảng đối chiếu và ghi nhận thanh toán.</p>` : ''}</div>
        ${i.qr_svg ? '<div><div class="qr" id="iqr"></div><p class="muted">Quét bằng ứng dụng ngân hàng</p></div>' : ''}</div>`;
      const q = box.querySelector('#iqr'); if (q) q.innerHTML = i.qr_svg;   // SVG do máy chủ tạo (core/qr.js)
    });
    el.querySelector('#rq').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target), body = { kind: 'upgrade', note: o.note };
      for (const k of ['plan_code', 'cycle']) if (o[k]) body[k] = o[k];
      for (const k of ['extra_regions', 'extra_users', 'extra_partners']) if (o[k] != null) body[k] = o[k];
      if (!o.plan_code && body.extra_regions == null && body.extra_users == null && body.extra_partners == null) { App.toast('Chọn gói hoặc số lượng mua thêm', true); return; }
      await App.api('/api/sub/requests', 'POST', body); App.toast('Đã gửi yêu cầu'); render();
    });
    el.querySelector('#sg').addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api('/api/sub/support', 'POST', App.form(ev.target)); App.toast('Đã cấp quyền hỗ trợ'); render(); });
    el.querySelector('#gt')?.addEventListener('click', async (ev) => { const b = ev.target.closest('button[data-id]'); if (!b) return; await App.api(`/api/sub/support/${b.dataset.id}/revoke`, 'POST'); App.toast('Đã thu hồi'); render(); });
  };
  await render();
});
