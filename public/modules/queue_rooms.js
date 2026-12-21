// Tab Phòng & thiết bị (TD-16): danh mục phòng, thiết bị đi kèm, lịch bảo trì, dịch vụ cần thiết bị riêng.
App.view('queue_rooms', async (el, App) => {
  const E = App.esc;
  const KIND = { general: 'Khám tổng quát', ultrasound: 'Siêu âm', lab: 'Xét nghiệm', procedure: 'Thủ thuật', other: 'Khác' };
  const MT = { planned: 'Đã lên lịch', done: 'Đã xong', cancelled: 'Đã huỷ' };
  async function render() {
    const [rooms, equip, maint, reqs] = await Promise.all([App.api('/api/reception/rooms'), App.api('/api/reception/equipment'), App.api('/api/reception/maintenance'), App.api('/api/reception/service-requirements')]);
    const roomOpts = rooms.map(r => `<option value="${E(r.code)}">${E(r.name || r.code)} (${E(r.code)})</option>`).join('');
    el.innerHTML = `<div class="card"><h3>Phòng</h3>${rooms.length ? `<table><tr><th>Mã</th><th>Tên</th><th>Loại</th><th class="num">Sức chứa</th><th>Thiết bị</th><th>Trạng thái</th><th></th></tr>${rooms.map(r => `<tr>
        <td>${E(r.code)} <span class="muted">(${E(r.prefix)})</span></td><td>${E(r.name)}</td><td>${E(KIND[r.kind] || r.kind)}</td><td class="num">${E(r.capacity)}</td>
        <td>${equip.filter(e => e.room === r.code).map(e => `<span class="tag ${e.status === 'active' && !e.under_maintenance ? 'ok' : 'warn'}">${E(e.name)}</span>`).join(' ') || '<span class="muted">—</span>'}</td>
        <td>${!r.active ? '<span class="tag bad">Tắt</span>' : r.status === 'maintenance' ? '<span class="tag warn">Bảo trì</span>' : '<span class="tag ok">Hoạt động</span>'}</td>
        <td><button class="ghost" data-act="room-maint" data-c="${E(r.code)}" data-s="${r.status === 'maintenance' ? 'active' : 'maintenance'}">${r.status === 'maintenance' ? 'Hoạt động lại' : 'Chuyển bảo trì'}</button>
        <button class="ghost" data-act="room-on" data-c="${E(r.code)}" data-v="${r.active ? 0 : 1}">${r.active ? 'Tắt' : 'Bật'}</button></td></tr>`).join('')}</table>` : App.empty('Chưa có phòng. Phòng tự tạo khi đăng ký khám lần đầu hoặc thêm bên dưới.', 'building')}
      <form id="rf" class="form-grid"><label>Mã phòng<input name="code" required maxlength="30"></label><label>Tên<input name="name" maxlength="120"></label>
        <label>Loại<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${E(v)}</option>`).join('')}</select></label><label>Sức chứa<input type="number" name="capacity" min="1" max="500" value="1"></label>
        <div><button class="pri">${App.icon('plus')} Thêm/cập nhật phòng</button></div></form></div>
      <div class="card"><h3>Thiết bị</h3>${equip.length ? `<table><tr><th>Mã</th><th>Tên</th><th>Loại</th><th>Phòng</th><th>Trạng thái</th><th></th></tr>${equip.map(e => `<tr><td>${E(e.code)}</td><td>${E(e.name)}</td><td>${E(e.type)}</td><td>${E(e.room || '—')}</td>
        <td><span class="tag ${e.status === 'active' ? (e.under_maintenance ? 'warn' : 'ok') : 'bad'}">${E(e.under_maintenance ? 'Đang bảo trì' : e.status === 'active' ? 'Sẵn sàng' : e.status === 'maintenance' ? 'Bảo trì' : 'Ngưng dùng')}</span></td>
        <td><button class="ghost" data-act="eq-status" data-id="${e.id}" data-s="${e.status === 'active' ? 'maintenance' : 'active'}">${e.status === 'active' ? 'Chuyển bảo trì' : 'Sẵn sàng lại'}</button></td></tr>`).join('')}</table>` : App.empty('Chưa có thiết bị', 'settings')}
      <form id="ef" class="form-grid"><label>Mã thiết bị<input name="code" required maxlength="30"></label><label>Tên<input name="name" required maxlength="120"></label>
        <label>Loại (vd. ultrasound, endoscope)<input name="type" required pattern="[a-z0-9_]{2,30}"></label><label>Đặt ở phòng<select name="room"><option value="">—</option>${roomOpts}</select></label>
        <div><button class="pri">${App.icon('plus')} Thêm thiết bị</button></div></form></div>
      <div class="card"><h3>Lịch bảo trì</h3>${maint.length ? `<table><tr><th>Đối tượng</th><th>Từ</th><th>Đến</th><th>Loại</th><th>Lý do</th><th>Trạng thái</th><th></th></tr>${maint.map(m => `<tr><td>${m.target_type === 'room' ? 'Phòng' : 'Thiết bị'} ${E(m.target)}</td><td>${E(App.date(m.from_at))}</td><td>${E(App.date(m.to_at))}</td>
        <td>${m.kind === 'repair' ? 'Sửa chữa' : 'Định kỳ'}</td><td>${E(m.reason)}</td><td>${E(MT[m.status] || m.status)}</td>
        <td>${m.status === 'planned' ? `<button class="ghost" data-act="mt-done" data-id="${m.id}">Hoàn tất</button> <button class="btn-icon danger" data-act="mt-cancel" data-id="${m.id}" title="Huỷ lịch" aria-label="Huỷ lịch">${App.icon('x')}</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có lịch bảo trì', 'calendar-clock')}
      <form id="mf" class="form-grid"><label>Đối tượng<select name="target_type"><option value="room">Phòng</option><option value="equipment">Thiết bị</option></select></label>
        <label>Mã phòng/thiết bị<input name="target" required list="tg"></label><datalist id="tg">${rooms.map(r => `<option value="${E(r.code)}">`).join('')}${equip.map(e => `<option value="${E(e.code)}">`).join('')}</datalist>
        <label>Từ<input type="datetime-local" name="from_at" required></label><label>Đến<input type="datetime-local" name="to_at" required></label>
        <label>Loại<select name="kind"><option value="scheduled">Định kỳ</option><option value="repair">Sửa chữa</option></select></label><label>Lý do<input name="reason" maxlength="300"></label>
        <div><button class="pri">${App.icon('calendar-plus')} Lên lịch bảo trì</button></div></form>
      <p class="muted">Phòng bảo trì bị loại khỏi khung giờ trống; lịch đã đặt trùng khoảng bảo trì sẽ được liệt kê để dời.</p><div id="mout"></div></div>
      <div class="card"><h3>Dịch vụ cần thiết bị riêng</h3>${reqs.length ? `<table><tr><th>Dịch vụ</th><th>Cần thiết bị loại</th><th></th></tr>${reqs.map(x => `<tr><td>${E(x.service_name || '#' + x.service_id)}</td><td>${E(x.equip_type)}</td><td><button class="btn-icon danger" data-act="rq-del" data-id="${x.service_id}" data-t="${E(x.equip_type)}" title="Bỏ yêu cầu" aria-label="Bỏ yêu cầu">${App.icon('trash')}</button></td></tr>`).join('')}</table>` : App.empty('Chưa gắn dịch vụ nào với thiết bị', 'link')}
      <form id="qf" class="form-grid"><label>Mã dịch vụ (ID trong bảng giá)<input type="number" name="service_id" required min="1"></label><label>Loại thiết bị<input name="equip_type" required pattern="[a-z0-9_]{2,30}" placeholder="ultrasound"></label>
        <div><button class="pri">${App.icon('link')} Gắn dịch vụ</button></div></form></div>`;
    const post = (url, b, m = 'POST') => App.api(url, m, b).then(() => render());
    el.querySelector('#rf').onsubmit = (e) => { e.preventDefault(); const b = App.form(e.target); if (!b.name) delete b.name; post('/api/reception/rooms', b); };
    el.querySelector('#ef').onsubmit = (e) => { e.preventDefault(); const b = App.form(e.target); if (!b.room) delete b.room; post('/api/reception/equipment', b); };
    el.querySelector('#qf').onsubmit = (e) => { e.preventDefault(); post('/api/reception/service-requirements', App.form(e.target)); };
    el.querySelector('#mf').onsubmit = async (e) => {
      e.preventDefault(); const b = App.form(e.target); b.from_at = b.from_at.slice(0, 16); b.to_at = b.to_at.slice(0, 16);
      const r = await App.api('/api/reception/maintenance', 'POST', b);
      await render();
      if (r.affected_appointments?.length) el.querySelector('#mout').innerHTML = `<p class="warn">${r.affected_appointments.length} lịch hẹn trùng khoảng bảo trì cần dời: ${r.affected_appointments.map(a => E(a.code + ' ' + App.date(a.start_at))).join('; ')}</p>`;
    };
    el.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.act;
      if (a === 'room-maint') await post('/api/reception/rooms', { code: b.dataset.c, status: b.dataset.s });
      else if (a === 'room-on') await post('/api/reception/rooms', { code: b.dataset.c, active: b.dataset.v === '1' });
      else if (a === 'eq-status') await post('/api/reception/equipment/' + b.dataset.id, { status: b.dataset.s }, 'PUT');
      else if (a === 'mt-done') await post(`/api/reception/maintenance/${b.dataset.id}/done`, {});
      else if (a === 'mt-cancel') await post(`/api/reception/maintenance/${b.dataset.id}/cancel`, {});
      else if (a === 'rq-del') await post(`/api/reception/service-requirements/${b.dataset.id}/${encodeURIComponent(b.dataset.t)}`, undefined, 'DELETE');
    }));
  }
  await render();
});
