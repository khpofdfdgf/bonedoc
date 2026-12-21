// Thuê bao & hóa đơn: hóa đơn thuê bao (VietQR mock, thu tay), yêu cầu của chủ, nhắc thanh toán, cấu hình (VAT, ngân hàng, hạn).
P.view('billing', async (el, P) => {
  const e = P.esc, I = P.icon;
  let tab = 'invoices';
  const TABS = [['invoices', 'Hóa đơn', 'receipt'], ['requests', 'Yêu cầu của chủ', 'message'], ['reminders', 'Nhắc thanh toán', 'bell'], ['config', 'Cấu hình', 'settings']];
  const KIND = { new: 'Kỳ đầu', renewal: 'Gia hạn', upgrade: 'Nâng gói/mua thêm' };
  const invTag = (i) => (i.status === 'paid' ? '<span class="tag ok">Đã thu</span>' : i.status === 'void' ? '<span class="tag">Đã hủy</span>' : i.overdue ? '<span class="tag bad">Quá hạn</span>' : '<span class="tag warn">Chưa thu</span>');
  const render = async () => {
    el.innerHTML = `<div class="tabs sub-tabs" role="tablist">${TABS.map(([k, l, ic]) => `<button type="button" role="tab" data-t="${k}" class="${k === tab ? 'on' : ''}" aria-selected="${k === tab}">${I(ic, 16)} ${e(l)}</button>`).join('')}</div><div id="tb"></div>`;
    el.querySelector('.tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-t]'); if (b) { tab = b.dataset.t; render(); } });
    await ({ invoices, requests, reminders, config })[tab](el.querySelector('#tb'));
  };

  async function invoices(box, status = '', tenant = '') {
    const rows = await P.api(`/api/platform/invoices?status=${encodeURIComponent(status)}&tenant=${encodeURIComponent(tenant)}`);
    box.innerHTML = `<div class="toolbar"><label>Trạng thái <select id="fs"><option value="">Tất cả</option>${[['unpaid', 'Chưa thu'], ['overdue', 'Quá hạn'], ['paid', 'Đã thu'], ['void', 'Đã hủy']].map(([k, l]) => `<option value="${k}"${k === status ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Phòng khám <input id="ft" value="${e(tenant)}" placeholder="Mã"></label><span class="grow"></span>
      <button id="exp" class="ghost">${I('download')} Xuất CSV</button></div>
      <div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Số</th><th>Phòng khám</th><th>Loại</th><th>Kỳ</th><th class="num">Tổng</th><th>Hạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${rows.map(i => `<tr><td>${e(i.number)}</td><td>${e(i.tenant_code)}</td><td>${e(KIND[i.kind] || i.kind)}</td><td>${e(i.period_start || '')} → ${e(i.period_end || '')}</td><td class="num">${P.money(i.total)}</td><td>${e(i.due_date)}</td><td>${invTag(i)}</td>
        <td><button class="ghost" data-id="${i.id}">${I('eye', 16)} Xem</button></td></tr>`).join('')}</tbody></table></div>` : P.empty('Chưa có hóa đơn', 'receipt')}</div><div id="idet"></div>`;
    const again = () => invoices(box, box.querySelector('#fs').value, box.querySelector('#ft').value.trim().toUpperCase());
    box.querySelector('#fs').addEventListener('change', again);
    box.querySelector('#ft').addEventListener('change', again);
    box.querySelector('#exp').addEventListener('click', async () => { const r = await P.api('/api/platform/billing/export?type=invoices'); P.download(r.filename, r.csv); });
    box.querySelector('table')?.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button[data-id]'); if (!b) return;
      const i = await P.api('/api/platform/invoices/' + b.dataset.id);
      box.querySelector('#idet').innerHTML = `<div class="card"><h3>Hóa đơn ${e(i.number)} ${invTag(i)}</h3><div class="qr-inv"><div style="flex:1;min-width:260px">
        <dl class="kv"><dt>Phòng khám</dt><dd>${e(i.tenant_code)}</dd><dt>Ngày lập / hạn</dt><dd>${e(i.issue_date)} / ${e(i.due_date)}</dd><dt>Kỳ</dt><dd>${e(i.period_start || '')} → ${e(i.period_end || '')}</dd></dl>
        <table><tbody>${i.lines.map(l => `<tr><td>${e(l.desc)} <span class="muted">${l.vat_rate ? 'VAT ' + e(l.vat_rate) + '%' : 'Không chịu thuế GTGT'}</span></td><td class="num">${P.money(l.amount)}</td></tr>`).join('')}
        <tr><td>Cộng</td><td class="num">${P.money(i.subtotal)}</td></tr><tr><td>Thuế GTGT${i.vat_label ? ' (KCT: ' + e(i.vat_label) + ')' : ''}</td><td class="num">${P.money(i.vat_amount)}</td></tr><tr><td><b>Tổng thanh toán</b></td><td class="num"><b>${P.money(i.total)}</b></td></tr></tbody></table>
        ${i.vat_note ? `<p class="warn">${I('alert-triangle', 16)} ${e(i.vat_note)}</p>` : ''}
        ${i.payments.length ? `<p class="muted">Đã thu ${e(P.date(i.payments[0].paid_at))} (${e(i.payments[0].method)}), tham chiếu ${e(i.payments[0].reference)}, ghi bởi ${e(i.payments[0].recorded_by)}.</p>` : ''}</div>
        ${i.qr_svg && i.status === 'unpaid' ? `<div><div class="qr" id="iqr"></div><p class="muted">VietQR (chế độ thử, chưa nối ngân hàng)</p></div>` : ''}</div>
        ${i.status === 'unpaid' ? `<form id="pf" class="form-grid"><label>Mã giao dịch / chứng từ đã đối chiếu (bắt buộc)<input name="reference" required></label><label>Ghi chú<input name="note"></label>
          <div style="align-self:end"><button class="pri">${I('check')} Đánh dấu đã thu (thu tay)</button> <button type="button" id="vd" class="danger">${I('x')} Hủy hóa đơn</button></div></form>` : ''}</div>`;
      const q = box.querySelector('#iqr'); if (q) q.innerHTML = i.qr_svg;
      box.querySelector('#pf')?.addEventListener('submit', async (e2) => { e2.preventDefault(); await P.api(`/api/platform/invoices/${i.id}/pay`, 'POST', P.form(e2.target)); P.toast('Đã ghi thu'); again(); });
      box.querySelector('#vd')?.addEventListener('click', async () => { const reason = prompt('Lý do hủy hóa đơn (bắt buộc):'); if (!reason) return; await P.api(`/api/platform/invoices/${i.id}/void`, 'POST', { reason }); P.toast('Đã hủy'); again(); });
      box.querySelector('#idet').scrollIntoView({ block: 'nearest' });
    });
  }

  async function requests(box) {
    const rows = await P.api('/api/platform/billing/requests');
    box.innerHTML = `<div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Lúc</th><th>Phòng khám</th><th>Yêu cầu</th><th>Ghi chú</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${e(P.date(r.created_at))}</td><td>${e(r.tenant_code)}</td><td>${e(Object.entries(r.payload).map(([k, v]) => `${k}=${v}`).join(', '))}</td><td>${e(r.note || '')}</td>
        <td>${r.status === 'open' ? '<span class="tag warn">Chờ xử lý</span>' : `<span class="tag ${r.status === 'done' ? 'ok' : ''}">${r.status === 'done' ? 'Đã duyệt' : 'Từ chối'}</span>`}</td>
        <td>${r.status === 'open' ? `<button class="pri" data-a="approve" data-id="${r.id}">${I('check', 16)} Duyệt, lập hóa đơn</button> <button class="ghost" data-a="reject" data-id="${r.id}">${I('x', 16)} Từ chối</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : P.empty('Chưa có yêu cầu', 'message')}</div>`;
    box.querySelector('table')?.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button[data-a]'); if (!b) return;
      const note = b.dataset.a === 'reject' ? prompt('Lý do từ chối:') : '';
      if (b.dataset.a === 'reject' && !note) return;
      await P.api(`/api/platform/billing/requests/${b.dataset.id}/resolve`, 'POST', { action: b.dataset.a, note }); P.toast('Đã xử lý'); requests(box);
    });
  }

  async function reminders(box) {
    const rows = await P.api('/api/platform/billing/reminders');
    box.innerHTML = `<div class="card"><p class="muted">Nhắc trước hạn 7, 3, 1 ngày. Chế độ thử: nội dung ghi vào bảng này, chưa gửi email/SMS/Zalo (cần đăng ký nhà cung cấp).</p>
      ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Lúc</th><th>Phòng khám</th><th>Tham chiếu</th><th>Mốc</th><th>Gửi tới</th><th>Nội dung</th></tr></thead><tbody>${rows.map(r => `<tr><td>${e(P.date(r.sent_at))}</td><td>${e(r.tenant_code)}</td><td>${e(r.ref)}</td><td>${r.days_before} ngày</td><td>${e(r.recipient || '-')}</td><td>${e(r.message)}</td></tr>`).join('')}</tbody></table></div>` : P.empty('Chưa có nhắc nào', 'bell')}</div>`;
  }

  async function config(box) {
    const c = await P.api('/api/platform/billing/config');
    const f = (k, label, type = 'text') => `<label>${e(label)}<input name="${k}" type="${type}" value="${e(c[k])}"></label>`;
    box.innerHTML = `<form class="card" id="cf"><h3>Cấu hình thuê bao</h3><div class="form-grid">
      <label>Thuế GTGT phí phần mềm<select name="vat_software_status"><option value="not_subject"${c.vat_software_status === 'not_subject' ? ' selected' : ''}>Không chịu thuế GTGT</option><option value="rate"${c.vat_software_status === 'rate' ? ' selected' : ''}>Tính theo thuế suất bên dưới</option></select></label>${f('vat_rate', 'Thuế suất phí phần mềm (%) khi chọn "tính theo"', 'number')}${f('vat_other_rate', 'Thuế suất dòng dịch vụ chịu thuế (%) đến hết ngày giảm thuế', 'number')}${f('vat_rate_after', 'Thuế suất sau ngày giảm thuế (%)', 'number')}${f('vat_reduction_end_date', 'Ngày hết giảm thuế', 'date')}<label style="grid-column: span 2">Ghi chú thuế (hiện trên hóa đơn khi VAT = 0)<input name="vat_note" value="${e(c.vat_note)}"></label>
      ${f('addon_region_month', 'Mua thêm 1 khu vực (₫/tháng)', 'number')}${f('addon_users_pack_month', 'Gói tài khoản nhân viên (₫/tháng)', 'number')}${f('addon_users_pack_size', 'Số tài khoản mỗi gói', 'number')}
      ${f('addon_partners_pack_month', 'Gói tài khoản đối tác (₫/tháng)', 'number')}${f('addon_partners_pack_size', 'Số đối tác mỗi gói', 'number')}<span></span>
      ${f('due_days', 'Hạn thanh toán sau khi lập (ngày)', 'number')}${f('invoice_lead_days', 'Lập hóa đơn gia hạn trước (ngày)', 'number')}<span></span>
      ${f('grace_days', 'Ân hạn (ngày sau hạn)', 'number')}${f('readonly_days', 'Chuyển chỉ đọc sau (ngày sau hạn)', 'number')}${f('suspension_notice_days', 'Báo trước khi chỉ đọc (ngày)', 'number')}${f('export_window_days', 'Cửa sổ xuất dữ liệu khi chấm dứt (ngày, tối thiểu ' + c.export_window_days_min + ')', 'number')}
      ${f('bank_bin', 'BIN ngân hàng nhận (6 số)')}${f('bank_account', 'Số tài khoản nhận')}${f('bank_account_name', 'Tên tài khoản nhận')}</div>
      <p class="muted">Máy chủ và sao lưu đặt tại Việt Nam; sự cố dữ liệu báo phòng khám trong 24 giờ; xuất dữ liệu luôn được phép, kể cả quá hạn. Chế độ ngân hàng: ${e(c.bank_mode)} (không gọi mạng). Dùng thật cần đăng ký dịch vụ ngân hàng/VietQR và hóa đơn điện tử; thuế suất cần kế toán xác nhận.</p>
      <button class="pri">${I('save')} Lưu cấu hình</button></form>
      <div class="card"><h3>Tác vụ hằng ngày</h3><p class="muted">Tự chạy mỗi ngày: lập hóa đơn gia hạn, nhắc thanh toán, chuyển trạng thái trial → ân hạn → hạn chế → chỉ đọc. Có thể chạy tay.</p>
        <button id="run">${I('refresh')} Chạy ngay</button><div id="rr"></div></div>
      <form class="card" id="bn"><h3>Mô phỏng thông báo chuyển khoản</h3><div class="form-grid"><label>Nội dung chuyển khoản<input name="content" placeholder="PK001 TB2026000001" required></label><label>Số tiền<input name="amount" type="number" required></label>
        <div style="align-self:end"><button>${I('banknote')} Khớp và ghi thu</button></div></div></form>`;
    box.querySelector('#cf').addEventListener('submit', async (ev) => { ev.preventDefault(); await P.api('/api/platform/billing/config', 'PUT', P.form(ev.target)); P.toast('Đã lưu'); });
    box.querySelector('#run').addEventListener('click', async () => {
      const r = await P.api('/api/platform/billing/run', 'POST', {});
      box.querySelector('#rr').innerHTML = `<p>Đổi trạng thái: <b>${r.status_changes.length}</b>, hóa đơn mới: <b>${r.invoices.length}</b>, nhắc: <b>${r.reminders.length}</b>.</p>${r.status_changes.map(x => `<div>${e(x.code)}: ${e(x.from)} → ${e(x.to)}</div>`).join('')}`;
    });
    box.querySelector('#bn').addEventListener('submit', async (ev) => { ev.preventDefault(); const r = await P.api('/api/platform/billing/bank-notify', 'POST', P.form(ev.target)); P.toast('Đã ghi thu ' + r.number); });
  }
  await render();
});
