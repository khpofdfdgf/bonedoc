// Tab "Chỉ định CLS" (bác sĩ/điều dưỡng): theo dõi chỉ định, mã vạch phiếu và kết quả.
// Xét nghiệm/CĐHA do kỹ thuật viên trả ở tab "Xét nghiệm & CĐHA"; thủ thuật khác ghi kết quả tại đây.
App.view('clin_orders', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const LAB = ['lab', 'imaging'];
  const CAT = { lab: 'Xét nghiệm', imaging: 'CĐHA', procedure: 'Thủ thuật', exam: 'Khám' };
  const ST = { ordered: ['warn', 'Chờ thực hiện'], done: ['ok', 'Có kết quả'], cancelled: ['bad', 'Đã hủy'] };
  const f = { status: '', q: '' };
  async function load() {
    const rows = await App.api(`${A}/orders${f.status ? `?status=${f.status}` : ''}`);
    const s = f.q.trim().toLowerCase();
    const list = rows.filter(o => !s || `${o.full_name} ${o.service_name} ${o.barcode || ''}`.toLowerCase().includes(s));
    el.innerHTML = `<div class="toolbar"><input id="oq" placeholder="Tìm bệnh nhân, dịch vụ, mã vạch" value="${E(f.q)}" style="min-width:260px">
      <select id="os" aria-label="Lọc trạng thái"><option value="">Mọi trạng thái</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v[1]}</option>`).join('')}</select>
      <button class="ghost" id="orf">${App.icon('refresh')} Làm mới</button></div>
      <div class="card">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Bệnh nhân</th><th>Dịch vụ</th><th>Nhóm</th><th>Mã vạch</th><th>Lúc chỉ định</th><th>Trạng thái</th><th>Kết quả</th></tr></thead><tbody>${list.map(o => `<tr>
        <td>${E(o.full_name)}</td><td>${E(o.service_name)}</td><td>${E(CAT[o.category] || o.category)}</td><td>${E(o.barcode || '')}</td><td>${E(App.date(o.created_at))}</td>
        <td><span class="tag ${(ST[o.status] || ['', ''])[0]}">${E((ST[o.status] || ['', o.status])[1])}</span></td>
        <td>${o.status === 'done' ? E(o.result) : o.status === 'cancelled' ? '' : LAB.includes(o.category) ? '<span class="muted">Chờ kỹ thuật viên</span>'
          : `<form data-id="${E(o.id)}" class="toolbar" style="margin:0"><input name="result" placeholder="Kết quả" required><button>${App.icon('save', 14)} Lưu</button></form>`}</td></tr>`).join('')}</tbody></table></div>`
        : App.empty('Chưa có chỉ định cận lâm sàng', 'scan')}</div>`;
    el.querySelector('#oq').addEventListener('change', (e) => { f.q = e.target.value; load(); });
    el.querySelector('#os').addEventListener('change', (e) => { f.status = e.target.value; load(); });
    el.querySelector('#orf').addEventListener('click', load);
    el.querySelectorAll('form[data-id]').forEach(fm => fm.addEventListener('submit', async (ev) => {
      ev.preventDefault(); await App.api(`${A}/orders/${fm.dataset.id}/result`, 'POST', App.form(fm)); App.toast('Đã lưu kết quả'); load();
    }));
  }
  await load();
});
