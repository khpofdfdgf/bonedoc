// Tab Nhập/xuất hồ sơ (TD-28): nhập bệnh nhân từ Excel (.xlsx) hoặc CSV, kiểm tra từng dòng, tải báo cáo dòng lỗi; xuất danh sách có kiểm soát.
App.view('patients_import', async (el, App) => {
  const E = App.esc, canImp = App.user.perms?.includes('reception.import_patients') ?? true, canExp = App.user.perms?.includes('reception.export_patients') ?? true;
  const cl = App.clinic() ? '&clinic=' + encodeURIComponent(App.clinic()) : '';
  el.innerHTML = `${canImp ? `<div class="card"><h3>${App.icon('upload')} Nhập hồ sơ bệnh nhân</h3>
    <p class="muted">Cột bắt buộc: Họ tên, Ngày sinh (dd/mm/yyyy, yyyy-mm-dd hoặc năm). Cột nên có: Giới tính, SĐT, Địa chỉ, Số giấy tờ. Dòng trùng hồ sơ hiện có được đánh dấu và <b>không ghi đè</b>. Hồ sơ nhập vào chưa có đồng ý xử lý dữ liệu: cần ghi nhận khi bệnh nhân đến.</p>
    <div class="toolbar"><a class="ghost" role="button" href="/api/reception/patient-import/template?format=xlsx${cl}" download>${App.icon('download')} Tải mẫu Excel</a>
      <label>Tệp .xlsx hoặc .csv<input type="file" id="file" accept=".xlsx,.csv,.tsv,.txt"></label>
      <label><input type="checkbox" id="dry" checked> Chỉ kiểm tra, chưa ghi</label><button class="pri" id="run" disabled>${App.icon('check')} Chạy</button></div>
    <p class="muted" id="fi"></p><div id="res" role="status"></div></div>` : ''}
    ${canExp ? `<div class="card"><h3>${App.icon('download')} Xuất danh sách bệnh nhân</h3>
    <p class="muted">Chỉ gồm mã, họ tên, ngày sinh, giới tính, SĐT, địa chỉ. Không gồm số giấy tờ và dữ liệu sức khỏe. Mỗi lần xuất được ghi nhật ký kèm mục đích.</p>
    <form id="ef" class="form-grid"><label>Mục đích<select name="purpose"><option value="care">Chăm sóc khách hàng (chỉ người đã đồng ý nhận tin)</option><option value="other">Khác (nội bộ)</option></select></label>
      <label>Lý do / chương trình *<input name="reason" required minlength="3" maxlength="200"></label><label>Giới tính<select name="gender"><option value="">Tất cả</option><option value="female">Nữ</option><option value="male">Nam</option></select></label>
      <label>Tạo từ ngày<input type="date" name="from"></label><label>đến ngày<input type="date" name="to"></label><label>Định dạng<select name="format"><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></select></label>
      <div><button class="pri">${App.icon('download')} Xuất</button></div></form></div>` : ''}`;
  let payload = null;
  const file = el.querySelector('#file'), res = el.querySelector('#res'), run = el.querySelector('#run');
  const b64 = (buf) => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
  if (file) file.onchange = async () => {
    const f = file.files[0]; payload = null; run.disabled = true; res.innerHTML = '';
    if (!f) return;
    if (f.size > 8e6) { el.querySelector('#fi').textContent = 'Tệp quá lớn (tối đa 8 MB)'; return; }
    payload = /\.xlsx$/i.test(f.name) ? { format: 'xlsx', data: b64(await f.arrayBuffer()) } : { format: 'csv', data: await f.text() };
    el.querySelector('#fi').textContent = `${f.name} (${Math.round(f.size / 1024)} KB)`; run.disabled = false;
  };
  if (run) run.onclick = async () => {
    run.disabled = true; res.innerHTML = '<p class="muted">Đang xử lý…</p>';
    try {
      const dry = el.querySelector('#dry').checked, r = await App.api('/api/reception/patient-import', 'POST', { ...payload, dry_run: dry });
      res.innerHTML = `<div class="stats"><div class="stat"><div class="label">Tổng dòng</div><div class="value">${r.total}</div></div><div class="stat"><div class="label">${r.dry_run ? 'Hợp lệ' : 'Đã tạo'}</div><div class="value">${r.dry_run ? r.ok : r.created}</div></div>
        <div class="stat"><div class="label">Trùng</div><div class="value">${r.duplicates}</div></div><div class="stat"><div class="label">Lỗi</div><div class="value">${r.errors}</div></div></div>
        <p class="muted">${r.dry_run ? 'Chưa ghi gì. Bỏ chọn "Chỉ kiểm tra" rồi chạy lại để nhập.' : 'Đã nhập xong.'} (${(r.elapsed_ms / 1000).toFixed(1)} giây)</p>
        ${r.problems.length ? `<div class="toolbar"><button class="ghost" id="dl">${App.icon('download')} Tải báo cáo dòng lỗi/trùng (CSV)</button></div><table><tr><th class="num">Dòng</th><th>Loại</th><th>Lý do</th></tr>${r.problems.slice(0, 50).map(x => `<tr><td class="num">${x.row}</td><td><span class="tag ${x.status === 'error' ? 'bad' : 'warn'}">${x.status === 'error' ? 'Lỗi' : 'Trùng'}</span></td><td>${E(x.message)}</td></tr>`).join('')}</table>${r.problems.length > 50 ? `<p class="muted">Hiện 50 dòng đầu, tải báo cáo để xem đủ.</p>` : ''}` : ''}`;
      res.querySelector('#dl')?.addEventListener('click', () => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.error_csv], { type: 'text/csv;charset=utf-8' })); a.download = 'dong-loi-nhap-benh-nhan.csv'; a.click(); URL.revokeObjectURL(a.href);
      });
    } finally { run.disabled = false; }
  };
  el.querySelector('#ef')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const o = App.form(e.target), q = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v) q.set(k, v);
    const r = await fetch('/api/reception/patient-export?' + q, { headers: App.clinic() ? { 'X-Clinic': App.clinic() } : {} });
    if (!r.ok) { const d = await r.json().catch(() => ({})); return App.toast(d.error || 'Không xuất được', true); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'danh-sach-benh-nhan.' + (o.format === 'csv' ? 'csv' : 'xlsx'); a.click(); URL.revokeObjectURL(a.href);
    App.toast('Đã xuất danh sách (ghi nhật ký)');
  });
});
