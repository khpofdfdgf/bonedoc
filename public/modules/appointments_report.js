// Tab Báo cáo tiếp đón (TD-27): lượt đăng ký theo giờ/ngày/nguồn, thời gian chờ, lấp đầy lịch bác sĩ, bỏ hẹn, bệnh nhân mới/cũ, hiệu suất lễ tân.
App.view('appointments_report', async (el, App) => {
  const E = App.esc;
  const d = new Date(); d.setDate(d.getDate() - 6);
  const [rooms, branches] = await Promise.all([App.api('/api/reception/rooms').catch(() => []), App.api('/api/public/booking/branches').then(r => r.branches).catch(() => [])]);
  el.innerHTML = `<div class="toolbar"><label>Từ<input type="date" id="from" value="${d.toLocaleDateString('sv-SE')}"></label><label>Đến<input type="date" id="to" value="${App.today()}"></label>
    ${branches.length > 1 ? `<label>Cơ sở<select id="br"><option value="">Tất cả</option>${branches.map(b => `<option value="${b.id}">${E(b.name)}</option>`).join('')}</select></label>` : ''}
    <label>Phòng/chuyên khoa<select id="room"><option value="">Tất cả</option>${rooms.map(r => `<option value="${E(r.code)}">${E(r.name || r.code)}</option>`).join('')}</select></label>
    <button class="pri" id="go">${App.icon('refresh')} Xem</button><a class="ghost" id="xl" role="button" href="#" download>${App.icon('download')} Xuất Excel</a><button class="ghost" id="pdf">${App.icon('printer')} In / lưu PDF</button></div><div id="out"></div>`;
  const out = el.querySelector('#out');
  const qs = () => { const q = new URLSearchParams({ from: el.querySelector('#from').value, to: el.querySelector('#to').value });
    const b = el.querySelector('#br')?.value, r = el.querySelector('#room').value; if (b) q.set('branch_id', b); if (r) q.set('room', r); return q; };
  async function load() {
    const q = qs(); if (App.clinic()) q.set('clinic', App.clinic());
    el.querySelector('#xl').href = '/api/reception/report?' + q + '&format=xlsx';
    const p = qs(); const r = await App.api('/api/reception/report?' + p);
    const R = r.registrations, max = Math.max(1, ...R.by_hour.map(x => x.n));
    out.innerHTML = `<div class="stats">
      <div class="stat"><div class="label">Lượt đăng ký</div><div class="value">${R.total}</div></div>
      <div class="stat"><div class="label">Chờ trung bình (phút)</div><div class="value">${r.wait.avg_minutes ?? '—'}</div></div>
      <div class="stat"><div class="label">Tỷ lệ bỏ hẹn</div><div class="value">${r.no_show.rate}%</div></div>
      <div class="stat"><div class="label">Bệnh nhân mới / cũ</div><div class="value">${r.patients.new} / ${r.patients.returning}</div></div>
      <div class="stat"><div class="label">Hồ sơ trùng đã gộp</div><div class="value">${r.merged_duplicates}</div></div></div>
      <div class="grid"><div class="card"><h3>Theo nguồn đăng ký</h3><table><tr><th>Nguồn</th><th class="num">Lượt</th></tr>${Object.entries(R.by_source).map(([k, n]) => `<tr><td>${E(r.sources[k] || k)}</td><td class="num">${n}</td></tr>`).join('')}</table></div>
      <div class="card"><h3>Theo giờ trong ngày</h3>${R.total ? `<div class="hours" style="display:flex;align-items:flex-end;gap:3px;height:110px" role="img" aria-label="Số lượt theo giờ">${R.by_hour.map(x => `<span title="${x.hour}:00 — ${x.n} lượt" style="flex:1;background:var(--brand);min-height:${x.n ? 3 : 1}px;height:${Math.round(100 * x.n / max)}%;opacity:${x.n ? 1 : .15}"></span>`).join('')}</div><div class="muted" style="display:flex;justify-content:space-between"><span>0h</span><span>12h</span><span>23h</span></div>` : App.empty('Chưa có lượt đăng ký', 'chart')}</div></div>
      <div class="card"><h3>Theo ngày</h3>${R.by_day.length ? `<table><tr><th>Ngày</th><th class="num">Lượt</th></tr>${R.by_day.map(x => `<tr><td>${E(x.date)}</td><td class="num">${x.n}</td></tr>`).join('')}</table>` : App.empty('Chưa có dữ liệu', 'calendar')}</div>
      <div class="card"><h3>Lấp đầy lịch bác sĩ</h3>${r.schedule_fill.length ? `<table><tr><th>Bác sĩ</th><th class="num">Phút đã đặt</th><th class="num">Phút ca làm</th><th class="num">Lấp đầy</th></tr>${r.schedule_fill.map(x => `<tr><td>${E(x.doctor)}</td><td class="num">${x.booked_minutes}</td><td class="num">${x.capacity_minutes}</td><td class="num">${x.rate}%</td></tr>`).join('')}</table>` : App.empty('Chưa có bác sĩ', 'stethoscope')}</div>
      <div class="card"><h3>Hiệu suất tiếp đón</h3>${r.by_receptionist.length ? `<table><tr><th>Người tạo lượt</th><th class="num">Lượt</th><th class="num">Chờ TB (phút)</th></tr>${r.by_receptionist.map(x => `<tr><td>${E(x.user)}</td><td class="num">${x.visits}</td><td class="num">${x.avg_wait_minutes ?? '—'}</td></tr>`).join('')}</table>` : App.empty('Chưa có dữ liệu', 'users')}</div>`;
  }
  el.querySelector('#go').onclick = load; el.querySelector('#pdf').onclick = () => window.print();
  await load();
});
