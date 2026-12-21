// Tab Tái khám: danh sách theo hạn, quá hạn/mất dấu, đặt lịch, nhắc (mô phỏng).
App.view('followups', async (el, App) => {
  const E = App.esc;
  el.innerHTML = `<div class="toolbar"><label>Trạng thái<select id="st"><option value="pending">Chờ đặt</option><option value="booked">Đã đặt</option><option value="attended">Đã đến</option><option value="">Tất cả</option></select></label><button id="go">${App.icon('refresh')} Xem</button>
    ${App.hasRole('manager') ? `<button class="ghost" id="gen">${App.icon('bell')} Tạo nhắc</button><button class="ghost" id="dsp">${App.icon('message')} Gửi nhắc (mô phỏng)</button>` : ''}</div><p class="muted">Gửi SMS/Zalo đang ở chế độ mô phỏng: cần đăng ký nhà cung cấp trước khi dùng thật.</p><div id="list"></div>`;
  const list = el.querySelector('#list');
  async function load() {
    const rows = await App.api('/api/reception/followups' + (el.querySelector('#st').value ? '?status=' + el.querySelector('#st').value : ''));
    if (!rows.length) { list.innerHTML = `<div class="card">${App.empty('Không có lịch tái khám', 'repeat')}</div>`; return; }
    list.innerHTML = `<div class="card"><table><tr><th>Hạn</th><th>Bệnh nhân</th><th>SĐT</th><th>Nguồn</th><th>Ghi chú chuẩn bị</th><th>Tình trạng</th><th></th></tr>${rows.map(f => `<tr><td>${E(f.due_date)}</td><td>${E(f.patient_code)} ${E(f.full_name)}</td><td>${E(f.phone)}</td><td>${E(f.source)}</td><td>${E(f.note)}</td>
      <td>${f.lost ? '<span class="tag bad">mất dấu</span>' : f.overdue ? '<span class="tag warn">quá hạn</span>' : E(f.status)}</td><td>${f.status === 'pending' ? `<button data-a="book" data-id="${f.id}">${App.icon('calendar-plus')} Đặt lịch</button> <button class="btn-icon danger" data-a="cancel" data-id="${f.id}" title="Huỷ tái khám" aria-label="Huỷ tái khám">${App.icon('x')}</button>` : ''}</td></tr>`).join('')}</table></div>`;
    list.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', async () => {
      if (b.dataset.a === 'book') { const r = await App.api(`/api/reception/followups/${b.dataset.id}/book`, 'POST', {}); App.toast('Đã đặt ' + r.start_at.replace('T', ' ')); }
      else { const reason = prompt('Lý do huỷ:'); if (!reason) return; await App.api(`/api/reception/followups/${b.dataset.id}/cancel`, 'POST', { reason }); }
      load();
    }));
  }
  const sync = () => App.api('/api/reception/followups/sync', 'POST', {}).catch(() => {});   // GET không còn tự tạo tái khám từ đơn (TH-1)
  el.querySelector('#go').onclick = async () => { await sync(); load(); };
  el.querySelector('#gen')?.addEventListener('click', async () => App.toast('Đã xếp hàng ' + (await App.api('/api/reception/reminders/generate', 'POST')).queued + ' nhắc'));
  el.querySelector('#dsp')?.addEventListener('click', async () => { const r = await App.api('/api/reception/reminders/dispatch', 'POST'); App.toast(`Đã gửi ${r.sent} (${r.mode})`); });
  sync().then(load);
});
