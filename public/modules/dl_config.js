// Cấu hình giao thuốc: số lần giao lại, mã nhận hàng, ngưỡng miễn phí, bảng phí theo khu vực / khoảng cách.
App.view('dl_config', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16);
  const FIELDS = [['max_attempts', 'Số lần giao tối đa (kể cả lần đầu)'], ['otp_max_wrong', 'Số lần nhập sai mã nhận hàng trước khi khóa'], ['otp_ttl_minutes', 'Hạn dùng mã nhận hàng (phút)'],
    ['otp_max_sends', 'Số lần người giao được gửi lại mã'], ['overdue_hours', 'Quá hạn sau (giờ kể từ lúc đóng gói)'], ['free_over', 'Miễn phí giao khi đơn từ (₫, 0 = không miễn)'],
    ['default_fee', 'Phí mặc định khi không có dòng khớp (₫)'], ['photo_retention_days', 'Lưu ảnh xác nhận (ngày, từ 30 đến 365)'], ['require_signature', 'Bắt buộc chữ ký người nhận (1 = có)'],
    ['capture_gps', 'Lấy vị trí một lần lúc xác nhận giao (1 = bật, mặc định tắt)']];
  async function render() {
    const r = await api('/api/delivery/config'), c = r.config;
    el.innerHTML = `<div class="card"><h3>Cấu hình</h3><form id="cf" class="form-grid">${FIELDS.map(([k, l]) => `<label>${esc(l)}<input name="${k}" type="number" min="0" value="${esc(c[k])}"></label>`).join('')}</form>
        <div class="toolbar" style="margin-top:10px"><button class="pri" id="save">${ic('save')} Lưu cấu hình</button>
        <span class="muted">Phiếu giao (không kèm ảnh) được giữ ${esc(r.records_retention_years)} năm. Ảnh có cờ giữ do khiếu nại không tự xóa. Tin nhắn mã nhận hàng đang ở chế độ thử (mock). Gửi thật cần đăng ký SMS brandname hoặc Zalo ZNS với nhà cung cấp.</span></div></div>
      <div class="card"><h3>Bảng phí giao</h3>
        <form id="ff" class="form-grid"><label>Loại<select name="kind"><option value="region">Theo khu vực</option><option value="distance">Theo khoảng cách</option></select></label>
          <label>Khu vực<select name="region_id">${r.regions.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></label>
          <label>Từ km<input name="km_from" type="number" step="0.1" min="0" value="0"></label><label>Đến km (trống = không giới hạn)<input name="km_to" type="number" step="0.1" min="0"></label>
          <label>Phí (₫)<input name="fee" type="number" min="0" step="1000" value="0"></label><label>Ghi chú<input name="note"></label></form>
        <div class="toolbar" style="margin-top:8px"><button id="add">${ic('plus')} Thêm dòng phí</button></div>
        ${r.fees.length ? `<table><tr><th>Loại</th><th>Phạm vi</th><th class="num">Phí</th><th>Ghi chú</th><th>Trạng thái</th><th></th></tr>${r.fees.map(f => `<tr><td>${f.kind === 'region' ? 'Khu vực' : 'Khoảng cách'}</td>
          <td>${f.kind === 'region' ? esc(f.region_name || f.region_id) : `${f.km_from} km đến ${f.km_to == null ? 'không giới hạn' : f.km_to + ' km'}`}</td><td class="num">${money(f.fee)}</td><td>${esc(f.note || '')}</td>
          <td>${f.active ? '<span class="tag ok">Đang dùng</span>' : '<span class="tag">Tắt</span>'}</td><td><button data-t="${f.id}" data-a="${f.active ? 0 : 1}">${f.active ? 'Tắt' : 'Bật'}</button></td></tr>`).join('')}</table>` : App.empty('Chưa có dòng phí. Đơn dùng phí mặc định.', 'banknote')}</div>`;
    const form = (id) => el.querySelector(id);
    form('#save').onclick = async () => {
      const o = App.form(form('#cf')); const body = {}; for (const [k] of FIELDS) body[k] = Number(o[k]);
      try { await api('/api/delivery/config', 'PUT', body); App.toast('Đã lưu cấu hình'); render(); } catch { /* đã báo */ }
    };
    form('#add').onclick = async () => {
      const o = App.form(form('#ff'));
      try { await api('/api/delivery/fees', 'POST', o.kind === 'region' ? { kind: 'region', region_id: Number(o.region_id), fee: o.fee ?? 0, note: o.note } : { kind: 'distance', km_from: o.km_from ?? 0, km_to: o.km_to, fee: o.fee ?? 0, note: o.note }); App.toast('Đã thêm'); render(); } catch { /* đã báo */ }
    };
    el.querySelectorAll('button[data-t]').forEach(b => b.onclick = async () => { try { await api('/api/delivery/fees/' + b.dataset.t, 'PUT', { active: b.dataset.a === '1' }); render(); } catch { /* đã báo */ } });
  }
  await render();
});