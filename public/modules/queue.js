// Tab Hàng chờ: theo phòng, gọi số (đọc giọng tiếng Việt), gọi lại, trạng thái; chế độ màn hình TV.
App.view('queue', async (el, App) => {
  const E = App.esc; let room = '', timer;
  const labOnly = App.hasRole('technician') && !['receptionist', 'nurse', 'doctor', 'manager'].some(r => App.hasRole(r));   // technician: chỉ xem và gọi số
  const rooms = await App.api('/api/reception/rooms');
  el.innerHTML = `<div class="toolbar"><label>Phòng<select id="room"><option value="">Tất cả</option>${rooms.map(r => `<option value="${E(r.code)}">${E(r.code)} (${E(r.prefix)})</option>`).join('')}</select></label>
    <label><input type="checkbox" id="nm"> Đọc tên đầy đủ</label><button class="pri" id="next">${App.icon('bell')} Gọi tiếp</button><button class="ghost" id="tv">${App.icon('eye')} Mở màn hình TV</button></div><div id="box"></div>`;
  const box = el.querySelector('#box');
  const say = (t) => { try { const u = new SpeechSynthesisUtterance(t); u.lang = 'vi-VN'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* không hỗ trợ */ } };
  const ST = { waiting: 'Chờ khám', called: 'Đã gọi', examining: 'Đang khám', lab_wait: 'Chờ CLS', done: 'Hoàn tất', left: 'Bỏ về' };
  async function load() {
    const d = await App.api('/api/reception/queue' + (room ? '?room=' + encodeURIComponent(room) : ''));
    if (!d.items.length) { box.innerHTML = `<div class="card">${App.empty('Hàng chờ trống', 'list-ordered')}</div>`; return; }
    box.innerHTML = `<div class="card"><table><tr><th>Số</th><th>Phòng</th><th>Bệnh nhân</th><th>Trạng thái</th><th class="num">Chờ</th><th></th></tr>${d.items.map(x => `<tr>
      <td><b>${E(x.display_no)}</b> ${x.cls ? `<span class="tag warn">${x.cls === 2 ? 'cấp cứu' : 'ưu tiên'}</span>` : ''}</td><td>${E(x.room)}</td><td>${E(x.full_name)}${x.absent_count ? ' <span class="tag bad">vắng ' + x.absent_count + '</span>' : ''}</td>
      <td>${E(ST[x.display_state])}</td><td class="num ${x.wait_alert ? 'warn' : ''}">${x.wait_minutes}′${x.est_wait_minutes != null ? ' (ước ' + x.est_wait_minutes + '′)' : ''}</td>
      <td>${x.display_state === 'called' ? `<button data-a="recall" data-id="${x.visit_id}">Gọi lại (${x.calls})</button> ${labOnly ? '' : `<button data-a="examining" data-id="${x.visit_id}">Vào khám</button>`}` : ''}
      ${!labOnly && x.display_state === 'examining' ? `<button data-a="lab_wait" data-id="${x.visit_id}">Đi CLS</button> ${App.hasRole('doctor') ? `<button data-a="done" data-id="${x.visit_id}">Xong</button>` : ''}` : ''}
      ${!labOnly && x.display_state === 'lab_wait' ? `<button data-a="returned" data-id="${x.visit_id}">Quay lại</button>` : ''}
      ${!labOnly && ['waiting', 'called', 'lab_wait'].includes(x.display_state) ? `<button data-a="left" data-id="${x.visit_id}">Bỏ về</button>` : ''}
      ${!labOnly && x.display_state === 'waiting' && x.absent_count ? `<button data-a="restore" data-id="${x.visit_id}">Có mặt</button>` : ''}</td></tr>`).join('')}</table></div>`;
    box.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.a, id = b.dataset.id;
      if (a === 'recall') { const r = await App.api(`/api/reception/queue/${id}/recall`, 'POST', { with_name: el.querySelector('#nm').checked }); if (r.speech) say(r.speech); else App.toast('Vắng mặt tạm, đã đẩy lùi'); }
      else if (a === 'restore') await App.api(`/api/reception/queue/${id}/restore`, 'POST');
      else if (a === 'left') { const reason = prompt('Lý do bệnh nhân bỏ về (bắt buộc):'); if (!reason) return; await App.api(`/api/reception/queue/${id}/state`, 'POST', { state: a, reason }); }
      else await App.api(`/api/reception/queue/${id}/state`, 'POST', { state: a });
      load();
    }));
  }
  el.querySelector('#room').onchange = (e) => { room = e.target.value; load(); };
  el.querySelector('#next').onclick = async () => {
    if (!room) return App.toast('Chọn phòng trước', true);
    const r = await App.api('/api/reception/queue/call-next', 'POST', { room, with_name: el.querySelector('#nm').checked });
    if (r.empty) App.toast('Hết người chờ'); else say(r.speech); load();
  };
  el.querySelector('#tv').onclick = () => window.open('/modules/queue_tv.html' + (App.clinic() ? '?clinic=' + encodeURIComponent(App.clinic()) : ''), '_blank');   // trang TV riêng (queue_tv)
  load(); timer = setInterval(() => { if (!document.body.contains(box)) return clearInterval(timer); if (el.querySelector('#room')) load(); }, 10000);
});
