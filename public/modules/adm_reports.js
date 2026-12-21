App.view('adm_reports', async (el, App) => {
  const e = App.esc, I = App.icon;
  const dt = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
  const today = dt(0), from30 = dt(-29);
  const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
  const FREQ = { daily: 'Hằng ngày', weekly: 'Hằng tuần', monthly: 'Hằng tháng' };
  const stat = (label, value) => `<div class="stat"><span class="label">${e(label)}</span><span class="value">${value}</span></div>`;
  const num = (x) => (x == null ? '<span class="muted">—</span>' : e(x));
  const money = (x) => (x == null ? '<span class="muted">—</span>' : App.money(x));
  const delta = (x) => (x == null || x === 0 ? '' : ` <span class="muted">(${x > 0 ? '+' : ''}${e(x)})</span>`);
  const trendTag = (t) => ({ up: '<span class="tag bad">Tăng</span>', down: '<span class="tag ok">Giảm</span>', new: '<span class="tag warn">Mới</span>', flat: '<span class="tag">Ổn định</span>' })[t] || '<span class="muted">—</span>';
  const dateForm = (extra = '', buttons = '') => `<form id="f" class="toolbar"><label>Từ ngày<input name="from" type="date" value="${from30}"></label><label>Đến ngày<input name="to" type="date" value="${today}"></label>${extra}
    <button class="pri">${I('search')} Xem báo cáo</button>${buttons}</form>`;
  const qs = (f) => new URLSearchParams(Object.entries(App.form(f)).filter(([, v]) => v !== '' && v != null)).toString();
  const tabs = [['dis', 'Bệnh phổ biến', 'stethoscope'], ['doc', 'Hiệu suất bác sĩ', 'user-check'], ['con', 'Hợp nhất chi nhánh', 'building'], ['tpl', 'Báo cáo tùy biến', 'list'], ['sch', 'Lịch gửi', 'calendar-clock']];
  el.innerHTML = `<div class="tabs">${tabs.map(([k, l, ic]) => `<button data-t="${k}">${I(ic)} ${l}</button>`).join('')}</div><div id="body"></div>`;
  const body = el.querySelector('#body');
  const setTab = (k) => { el.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === k)); ({ dis, doc, con, tpl, sch })[k](); };
  el.querySelector('.tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); });

  // ---------- Bệnh phổ biến ----------
  async function dis() {
    let regions = [], branches = [];
    try {
      const sc = await App.api('/api/scope/me'), ids = new Set(sc.shared?.reports || []);
      regions = (await App.api('/api/regions')).filter(x => ids.has(x.id));
      branches = (await App.api('/api/adm/branches')).filter(b => ids.has(b.region_id ?? 1));
    } catch { /* không có danh sách: chỉ lọc theo ngày */ }
    const sel = (name, label, list) => `<label>${label}<select name="${name}"><option value="">Tất cả</option>${list.map(x => `<option value="${x.id}">${e(x.name)}</option>`).join('')}</select></label>`;
    body.innerHTML = dateForm(sel('region_id', 'Khu vực', regions) + sel('branch_id', 'Chi nhánh', branches), `<button type="button" class="ghost" id="ex">${I('download')} Xuất CSV</button>`) + '<div id="out"></div>';
    const f = body.querySelector('#f'), out = body.querySelector('#out');
    const run = async () => {
      const r = await App.api('/api/adm/reports/diseases?' + qs(f));
      const rows = r.top.map(x => `<tr><td>${e(x.icd)}</td><td>${e(x.name || '')}</td><td class="num">${e(x.count)}</td><td class="num">${e(x.prev_count)}</td><td class="num">${x.change_pct == null ? '—' : e(x.change_pct) + '%'}</td><td>${trendTag(x.trend)}</td>
        <td class="num">${x.by_gender ? e(x.by_gender.male) : '—'}</td><td class="num">${x.by_gender ? e(x.by_gender.female) : '—'}</td>
        ${['0-5', '6-17', '18-39', '40-59', '60+'].map(k => `<td class="num">${x.by_age ? e(x.by_age[k]) : '—'}</td>`).join('')}
        <td>${x.by_region ? x.by_region.map(g => `${e(g.region || g.region_id)}: ${e(g.count)}`).join('<br>') : '—'}</td></tr>`).join('');
      out.innerHTML = `<div class="stats">${stat('Tổng ca có chẩn đoán', r.total_cases)}${stat('Kỳ báo cáo', `${e(r.from)} → ${e(r.to)}`)}${stat('Kỳ liền trước', `${e(r.previous.from)} → ${e(r.previous.to)}`)}${stat('Ngưỡng ẩn ô nhỏ', '&lt;' + r.min_cell)}</div>
        <div class="card"><h3>Top 10 bệnh theo mã ICD-10 (chẩn đoán chính)</h3>${r.top.length ? `<table><tr><th>ICD</th><th>Tên bệnh</th><th class="num">Số ca</th><th class="num">Kỳ trước</th><th class="num">Thay đổi</th><th>Xu hướng</th><th class="num">Nam</th><th class="num">Nữ</th>
          <th class="num">0-5</th><th class="num">6-17</th><th class="num">18-39</th><th class="num">40-59</th><th class="num">60+</th><th>Khu vực</th></tr>${rows}</table>` : App.empty('Chưa có lượt khám hoàn tất có chẩn đoán trong kỳ', 'stethoscope')}
        <p class="muted">${e(r.source)}. ${e(r.note)}</p></div>`;
    };
    f.onsubmit = (ev) => { ev.preventDefault(); run(); };
    body.querySelector('#ex').onclick = () => window.location.assign('/api/adm/reports/diseases?format=csv&' + qs(f));
    await run();
  }

  // ---------- Hiệu suất bác sĩ ----------
  async function doc() {
    body.innerHTML = dateForm('<label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" name="compare" value="1" style="width:auto" checked> So với kỳ liền trước</label>') + '<div id="out"></div>';
    const f = body.querySelector('#f'), out = body.querySelector('#out');
    const run = async () => {
      const r = await App.api('/api/adm/reports/doctors?' + qs(f)), d = (x, k) => (x.delta ? delta(x.delta[k]) : '');
      out.innerHTML = `<div class="card"><h3>Chỉ số theo bác sĩ (${e(r.from)} → ${e(r.to)})</h3>${r.rows.length ? `<table><tr><th>Bác sĩ</th><th class="num">Lượt khám</th><th class="num">Phút khám TB</th><th class="num">Doanh thu</th><th class="num">Tái khám (%)</th><th class="num">Hài lòng (NPS)</th><th class="num">Đơn kháng sinh (%)</th><th class="num">Chỉ định CLS</th></tr>
        ${r.rows.map(x => `<tr><td>${e(x.name)}</td><td class="num">${x.visits}${d(x, 'visits')}</td><td class="num">${num(x.avg_minutes)}${d(x, 'avg_minutes')}</td><td class="num">${money(x.revenue)}${d(x, 'revenue')}</td><td class="num">${num(x.revisit_rate)}${d(x, 'revisit_rate')}</td>
        <td class="num">${num(x.nps_avg)}${x.nps_n ? ` <span class="muted">/${x.nps_n}</span>` : ''}${d(x, 'nps_avg')}</td><td class="num">${num(x.antibiotic_rate)}${d(x, 'antibiotic_rate')}</td><td class="num">${x.lab_orders}${d(x, 'lab_orders')}</td></tr>`).join('')}</table>` : App.empty('Chưa có lượt khám hoàn tất trong kỳ', 'user-check')}
        ${r.compare ? `<p class="muted">Số trong ngoặc: chênh lệch so với kỳ ${e(r.previous.from)} → ${e(r.previous.to)}.</p>` : ''}${r.note ? `<p class="muted">${e(r.note)}</p>` : ''}</div>
        <div class="card"><h3>Định nghĩa các chỉ số</h3><ul>${Object.values(r.definitions).map(t => `<li>${e(t)}</li>`).join('')}</ul></div>`;
    };
    f.onsubmit = (ev) => { ev.preventDefault(); run(); };
    await run();
  }

  // ---------- Hợp nhất chi nhánh ----------
  async function con() {
    body.innerHTML = dateForm() + '<div id="out"></div>';
    const f = body.querySelector('#f'), out = body.querySelector('#out');
    const run = async () => {
      const r = await App.api('/api/adm/reports/consolidated?' + qs(f)), t = r.totals, s = r.sources;
      const tr = (x, name) => `<tr><td>${e(name)}</td><td class="num">${x.visits}</td><td class="num">${x.new_patients}</td><td class="num">${money(x.revenue)}</td><td class="num">${x.active_staff}</td></tr>`;
      out.innerHTML = `<div class="stats">${stat('Lượt khám hoàn tất', t.visits)}${stat('Bệnh nhân mới', t.new_patients)}${stat('Doanh thu', money(t.revenue))}${stat('Nhân sự hoạt động', t.active_staff)}</div>
        <div class="card"><h3>Theo chi nhánh</h3>${r.branches.length ? `<table><tr><th>Chi nhánh</th><th class="num">Lượt khám</th><th class="num">BN mới</th><th class="num">Doanh thu</th><th class="num">Nhân sự</th></tr>${r.branches.map(x => tr(x, `${x.branch} (${x.region || 'KV' + x.region_id})`)).join('')}</table>` : App.empty('Không có chi nhánh trong phạm vi', 'building')}</div>
        <div class="card"><h3>Theo khu vực</h3>${r.regions.length ? `<table><tr><th>Khu vực</th><th class="num">Lượt khám</th><th class="num">BN mới</th><th class="num">Doanh thu</th><th class="num">Nhân sự</th></tr>${r.regions.map(x => tr(x, x.region || 'KV' + x.region_id)).join('')}</table>` : App.empty('Không có dữ liệu', 'map-pin')}</div>
        <div class="card"><h3>Điều chuyển kho và lịch nhân sự (chỉ xem tóm tắt)</h3>
        <p>${I('package')} Phiếu điều chuyển kho: ${s.transfers.available ? `${s.transfers.total} phiếu trong kỳ ${Object.entries(s.transfers.by_status).map(([k, n]) => `<span class="tag">${e(k)}: ${n}</span>`).join(' ')}` : '<span class="muted">chưa có dữ liệu</span>'}</p>
        <p>${I('calendar-clock')} Ca làm việc: ${s.hr.available ? s.hr.shifts_by_branch.map(x => `<span class="tag">CN ${x.branch_id}: ${x.shifts} ca</span>`).join(' ') || 'không có ca trong kỳ' : '<span class="muted">chưa có dữ liệu</span>'}</p>
        <p class="muted">${e(r.note)}</p></div>`;
    };
    f.onsubmit = (ev) => { ev.preventDefault(); run(); };
    await run();
  }

  // ---------- Báo cáo tùy biến ----------
  async function tpl() {
    const [dsList, list] = await Promise.all([App.api('/api/adm/report-datasets'), App.api('/api/adm/report-templates')]);
    const dsOf = (k) => dsList.find(d => d.key === k);
    const periods = dsList[0]?.periods || {};
    body.innerHTML = `<div class="card"><h3>Tạo / sửa mẫu báo cáo</h3><form id="tf" class="form-grid">
      <label>Tên mẫu<input name="name" required maxlength="100"></label>
      <label>Tập dữ liệu<select name="dataset">${dsList.map(d => `<option value="${e(d.key)}">${e(d.label)}</option>`).join('')}</select></label>
      <label>Kỳ báo cáo<select name="period"><option value="">Chọn ngày khi chạy</option>${Object.entries(periods).map(([k, v]) => `<option value="${e(k)}">${e(v)}</option>`).join('')}</select></label>
      <fieldset style="grid-column:1/-1"><legend>Cột hiển thị (không chọn = tất cả)</legend><div id="cols"></div></fieldset>
      <fieldset style="grid-column:1/-1"><legend>Nhóm theo (tùy chọn)</legend><div id="grp"></div></fieldset>
      <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" name="shared" style="width:auto"> Chia sẻ cho người khác chạy</label>
      <div class="toolbar" style="grid-column:1/-1"><button class="pri" id="save">${I('save')} Lưu mẫu</button><button type="button" class="ghost" id="reset">Mẫu mới</button></div></form></div>
      <div class="card"><h3>Mẫu của tôi và mẫu được chia sẻ</h3>${list.length ? `<table><tr><th>Tên</th><th>Tập dữ liệu</th><th>Người tạo</th><th>Chia sẻ</th><th></th></tr>
      ${list.map(t => `<tr data-id="${t.id}"><td>${e(t.name)}</td><td>${e(t.dataset_label)}</td><td>${e(t.owner || '')}</td><td>${t.shared ? '<span class="tag ok">Chia sẻ</span>' : '<span class="tag">Riêng</span>'}</td>
      <td><div class="toolbar"><button class="ghost" data-a="run">${I('eye')} Chạy</button><button class="ghost" data-a="csv">${I('download')} CSV</button>${t.owner_id === App.user.id ? `<button class="ghost" data-a="edit">${I('edit')} Sửa</button>` : ''}</div></td></tr>`).join('')}</table>` : App.empty('Chưa có mẫu báo cáo', 'list')}</div><div id="res"></div>`;
    const tf = body.querySelector('#tf'), cols = body.querySelector('#cols'), grp = body.querySelector('#grp');
    let editing = null;
    const boxes = (box, name, items, sel = []) => { box.innerHTML = items.map(c => `<label style="display:inline-flex;flex-direction:row;align-items:center;gap:4px;margin-right:12px"><input type="checkbox" style="width:auto" name="${name}" value="${e(c.key)}" ${sel.includes(c.key) ? 'checked' : ''}> ${e(c.label)}</label>`).join('') || '<span class="muted">Không có</span>'; };
    const drawOpts = (key, c = [], g = []) => { const d = dsOf(key); boxes(cols, 'c', d.columns, c); boxes(grp, 'g', d.columns.filter(x => d.groupable.includes(x.key)), g); };
    const picked = (box) => [...box.querySelectorAll('input:checked')].map(i => i.value);
    drawOpts(dsList[0].key);
    tf.elements.dataset.addEventListener('change', () => drawOpts(tf.elements.dataset.value));
    body.querySelector('#reset').onclick = () => { editing = null; tf.reset(); drawOpts(tf.elements.dataset.value); };
    tf.onsubmit = async (ev) => {
      ev.preventDefault();
      const o = { name: tf.elements.name.value, dataset: tf.elements.dataset.value, columns: picked(cols), group_by: picked(grp), shared: tf.elements.shared.checked ? 1 : 0, filters: tf.elements.period.value ? { period: tf.elements.period.value } : {} };
      if (editing) await App.api('/api/adm/report-templates/' + editing, 'PUT', o); else await App.api('/api/adm/report-templates', 'POST', o);
      App.toast('Đã lưu mẫu báo cáo'); tpl();
    };
    const show = (r) => {
      body.querySelector('#res').innerHTML = `<div class="card"><h3>${e(r.template.name)}</h3>${r.rows.length ? `<table><tr>${r.columns.map(c => `<th>${e(c.label)}</th>`).join('')}</tr>${r.rows.slice(0, 200).map(x => `<tr>${r.columns.map(c => `<td>${x[c.key] == null ? '' : e(x[c.key])}</td>`).join('')}</tr>`).join('')}</table>` : App.empty('Không có dữ liệu trong kỳ', 'list')}
        <p class="muted">${r.rows.length} dòng${r.rows.length > 200 ? ' (hiển thị 200 dòng đầu, tải CSV để xem đủ)' : ''}${r.truncated ? '; kết quả bị cắt ở giới hạn tối đa' : ''}. Chạy theo phạm vi dữ liệu của bạn.</p></div>`;
      body.querySelector('#res').scrollIntoView?.({ block: 'nearest' });
    };
    body.querySelector('table')?.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button[data-a]'); if (!b) return; const id = b.closest('tr').dataset.id, t = list.find(x => String(x.id) === id);
      if (b.dataset.a === 'run') show(await App.api(`/api/adm/report-templates/${id}/run`, 'POST', {}));
      else if (b.dataset.a === 'csv') window.location.assign(`/api/adm/report-templates/${id}/run?format=csv`);   // chạy lại bằng GET không có; dùng form POST bên dưới
      else if (b.dataset.a === 'edit') {
        editing = t.id; tf.elements.name.value = t.name; tf.elements.dataset.value = t.dataset; tf.elements.period.value = t.filters.period || ''; tf.elements.shared.checked = !!t.shared;
        drawOpts(t.dataset, t.columns, t.group_by); tf.scrollIntoView?.({ block: 'nearest' });
      }
    });
  }

  // ---------- Lịch gửi ----------
  async function sch() {
    const [tpls, sc, users] = await Promise.all([App.api('/api/adm/report-templates'), App.api('/api/adm/report-schedules'), App.lookupUsers()]);
    const items = sc.items, tname = (id) => tpls.find(t => t.id === id)?.name || '#' + id;
    const when = (s) => `${FREQ[s.frequency]} lúc ${String(s.hour).padStart(2, '0')}:00${s.frequency === 'weekly' ? ', ' + WEEKDAYS[s.weekday] : ''}${s.frequency === 'monthly' ? ', ngày ' + s.day : ''}`;
    body.innerHTML = `<div class="card"><h3>Tạo lịch gửi báo cáo</h3>${tpls.length ? `<form id="sf" class="form-grid">
      <label>Mẫu báo cáo<select name="template_id">${tpls.map(t => `<option value="${t.id}">${e(t.name)}</option>`).join('')}</select></label>
      <label>Tần suất<select name="frequency"><option value="daily">Hằng ngày</option><option value="weekly">Hằng tuần</option><option value="monthly">Hằng tháng</option></select></label>
      <label>Giờ gửi (0-23)<input name="hour" type="number" min="0" max="23" value="8"></label>
      <label id="wd" hidden>Thứ<select name="weekday">${WEEKDAYS.map((w, i) => `<option value="${i}" ${i === 1 ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
      <label id="dm" hidden>Ngày trong tháng (1-28)<input name="day" type="number" min="1" max="28" value="1"></label>
      <label>Định dạng<select name="format"><option value="csv">CSV (mở bằng Excel)</option><option value="html">HTML in được</option></select></label>
      <fieldset style="grid-column:1/-1"><legend>Người nhận (mỗi người nhận số liệu theo phạm vi của chính họ)</legend><div id="rcp">${users.map(u => `<label style="display:inline-flex;flex-direction:row;align-items:center;gap:4px;margin-right:12px"><input type="checkbox" style="width:auto" value="${u.id}"> ${e(u.full_name)}</label>`).join('')}</div></fieldset>
      <div class="toolbar" style="grid-column:1/-1"><button class="pri">${I('plus')} Tạo lịch</button></div></form>` : App.empty('Cần tạo mẫu báo cáo trước (tab Báo cáo tùy biến)', 'list')}
      <p class="muted">${e(sc.note)}</p></div>
      <div class="card"><h3>Lịch đã tạo</h3><div class="toolbar"><button class="ghost" id="due">${I('refresh')} Chạy các lịch đến hạn</button></div>${items.length ? `<table><tr><th>Mẫu</th><th>Lịch</th><th>Người nhận</th><th>Định dạng</th><th>Lần chạy gần nhất</th><th>Trạng thái</th><th></th></tr>
      ${items.map(s => `<tr data-id="${s.id}"><td>${e(s.template || tname(s.template_id))}</td><td>${e(when(s))}</td><td class="num">${s.recipients.length}</td><td>${e(s.format)}</td><td>${e(s.last_run_at || '—')}</td><td>${s.active ? '<span class="tag ok">Đang chạy</span>' : '<span class="tag">Đã ngừng</span>'}</td>
      <td><div class="toolbar"><button class="ghost" data-a="runs">${I('log')} Lịch sử</button>${s.active ? `<button class="ghost" data-a="stop">${I('x')} Ngừng</button>` : ''}</div></td></tr>`).join('')}</table>` : App.empty('Chưa có lịch gửi', 'calendar-clock')}</div><div id="res"></div>`;
    const sf = body.querySelector('#sf');
    if (sf) {
      const sync = () => { const v = sf.elements.frequency.value; body.querySelector('#wd').hidden = v !== 'weekly'; body.querySelector('#dm').hidden = v !== 'monthly'; };
      sf.elements.frequency.addEventListener('change', sync); sync();
      sf.onsubmit = async (ev) => {
        ev.preventDefault();
        const f = sf.elements, o = { template_id: Number(f.template_id.value), frequency: f.frequency.value, hour: Number(f.hour.value), format: f.format.value, recipients: [...body.querySelectorAll('#rcp input:checked')].map(i => Number(i.value)) };
        if (o.frequency === 'weekly') o.weekday = Number(f.weekday.value); if (o.frequency === 'monthly') o.day = Number(f.day.value);
        await App.api('/api/adm/report-schedules', 'POST', o); App.toast('Đã tạo lịch gửi'); sch();
      };
    }
    body.querySelector('#due').onclick = async () => { const r = await App.api('/api/adm/report-schedules/run-due', 'POST', {}); App.toast(r.due ? `Đã chạy ${r.due} lịch đến hạn` : 'Chưa có lịch nào đến hạn'); sch(); };
    body.querySelector('table')?.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button[data-a]'); if (!b) return; const id = b.closest('tr').dataset.id;
      if (b.dataset.a === 'stop') { await App.api('/api/adm/report-schedules/' + id, 'DELETE'); App.toast('Đã ngừng lịch'); sch(); return; }
      const runs = await App.api(`/api/adm/report-schedules/${id}/runs`);
      body.querySelector('#res').innerHTML = `<div class="card"><h3>Lịch sử gửi</h3>${runs.length ? `<table><tr><th>Kỳ</th><th>Người nhận</th><th>Kết quả</th><th class="num">Số dòng</th><th>Thư</th><th>Ghi chú</th></tr>
        ${runs.map(x => `<tr><td>${e(x.period_key)}</td><td>${e(x.recipient)}</td><td><span class="tag ${x.status === 'ok' ? 'ok' : x.status === 'skipped' ? 'warn' : 'bad'}">${e(x.status)}</span></td><td class="num">${x.rows ?? ''}</td><td>${e(x.mail_status || '')}</td><td class="muted">${e(x.reason || '')}</td></tr>`).join('')}</table>` : App.empty('Chưa chạy lần nào', 'log')}</div>`;
    });
  }

  setTab('dis');
});
