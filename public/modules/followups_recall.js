// Tab Gọi lại bỏ hẹn (TD-22): bệnh nhân vắng hẹn / mất dấu tái khám, ghi kết quả từng cuộc gọi, tỷ lệ bỏ hẹn.
App.view('followups_recall', async (el, App) => {
  const E = App.esc, isMgr = App.hasRole('manager');
  el.innerHTML = `<div class="toolbar"><label>Trong<select id="days"><option value="14">14 ngày</option><option value="30" selected>30 ngày</option><option value="90">90 ngày</option></select></label>
    <label><input type="checkbox" id="all"> Hiện cả ca đã xử lý</label><button id="go">${App.icon('refresh')} Xem</button></div>
    <div id="form"></div><div id="list"></div>${isMgr ? '<div id="stats"></div>' : ''}`;
  const list = el.querySelector('#list'), form = el.querySelector('#form');
  const RES = { no_answer: 'Không nghe máy', rescheduled: 'Hẹn lại', refused: 'Từ chối' };
  let items = [];
  async function load() {
    const q = new URLSearchParams({ days: el.querySelector('#days').value }); if (el.querySelector('#all').checked) q.set('all', '1');
    items = (await App.api('/api/reception/recall-list?' + q)).items;
    if (!items.length) { list.innerHTML = `<div class="card">${App.empty('Không có bệnh nhân cần gọi lại', 'phone')}</div>`; return; }
    list.innerHTML = `<div class="card"><table><tr><th>Ưu tiên</th><th>Bệnh nhân</th><th>SĐT</th><th>Loại</th><th>Hạn / giờ hẹn</th><th>Lý do hẹn</th><th class="num">Đã nhắc</th><th class="num">Đã gọi</th><th>Kết quả gần nhất</th><th></th></tr>${items.map((x, i) => `<tr>
      <td>${x.severe ? '<span class="tag bad">bệnh nặng</span> ' : ''}${x.flag ? '<span class="tag warn">vắng ' + x.consecutive_no_shows + ' lần: cọc/xác nhận ĐT</span>' : ''}</td>
      <td>${E(x.patient_code)} ${E(x.full_name)}</td><td>${E(x.phone)}</td><td>${x.kind === 'noshow' ? 'Vắng hẹn' : (x.lost ? 'Mất dấu tái khám' : 'Quá hạn tái khám')}</td><td>${E(App.date(x.due))}</td><td>${E(x.reason)}</td>
      <td class="num">${x.reminders_sent}</td><td class="num">${x.attempts}</td><td>${x.last_result ? E(RES[x.last_result]) + (x.last_note ? ' · ' + E(x.last_note) : '') : '—'}</td>
      <td><button data-i="${i}">${App.icon('phone')} Ghi cuộc gọi</button></td></tr>`).join('')}</table></div>`;
    list.querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => open(items[+b.dataset.i])));
  }
  function open(x) {
    form.innerHTML = `<form class="card" id="cf"><h3>Kết quả cuộc gọi: ${E(x.patient_code)} ${E(x.full_name)}</h3><div class="form-grid">
      <label>Kết quả<select name="result">${Object.entries(RES).map(([k, v]) => `<option value="${k}">${E(v)}</option>`).join('')}</select></label>
      <label>Ghi chú<input name="note" maxlength="300"></label></div>
      <div class="toolbar"><button class="pri">${App.icon('save')} Lưu</button><button type="button" class="ghost" id="cx">Đóng</button></div></form>`;
    form.querySelector('#cx').onclick = () => { form.innerHTML = ''; };
    form.querySelector('#cf').onsubmit = async (e) => {
      e.preventDefault();
      const b = App.form(e.target); b[x.kind === 'noshow' ? 'appointment_id' : 'followup_id'] = x.ref_id;
      await App.api('/api/reception/callbacks', 'POST', b); App.toast('Đã ghi kết quả cuộc gọi'); form.innerHTML = ''; load();
    };
    form.querySelector('select').focus();
  }
  async function stats() {
    if (!isMgr) return;
    const to = App.today(), d = new Date(); d.setDate(d.getDate() - 29);
    const from = d.toLocaleDateString('sv-SE');
    const s = await App.api(`/api/reception/noshow-stats?from=${from}&to=${to}`);
    const tbl = (title, rows) => `<div class="card"><h3>${E(title)}</h3>${rows.length ? `<table><tr><th>${E(title)}</th><th class="num">Tổng lịch</th><th class="num">Vắng</th><th class="num">Tỷ lệ</th></tr>${rows.slice(0, 8).map(r => `<tr><td>${E(r.label)}</td><td class="num">${r.total}</td><td class="num">${r.no_show}</td><td class="num">${r.rate}%</td></tr>`).join('')}</table>` : App.empty('Chưa có dữ liệu', 'chart')}</div>`;
    const qs = `from=${from}&to=${to}${App.clinic() ? '&clinic=' + encodeURIComponent(App.clinic()) : ''}`;
    el.querySelector('#stats').innerHTML = `<div class="stats"><div class="stat"><div class="label">Tỷ lệ bỏ hẹn 30 ngày</div><div class="value">${s.rate}%</div></div><div class="stat"><div class="label">Lịch vắng</div><div class="value">${s.no_show}/${s.total}</div></div>
      <div class="stat"><div class="label">Bệnh nhân bị gắn cờ</div><div class="value">${s.flagged.length}</div></div></div>
      <div class="toolbar"><a class="ghost" role="button" href="/api/reception/noshow-stats?${qs}&format=xlsx" download>${App.icon('download')} Xuất Excel</a></div>
      <div class="grid">${tbl('Bác sĩ', s.by_doctor)}${tbl('Phòng/chuyên khoa', s.by_room)}${tbl('Khung giờ', s.by_hour)}${tbl('Kênh đặt', s.by_channel)}</div>`;
  }
  el.querySelector('#go').onclick = () => { load(); stats(); };
  await load(); stats();
});
