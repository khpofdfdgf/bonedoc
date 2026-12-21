// Tab "Tra cứu bệnh án": tìm bệnh nhân, dòng thời gian khám (lọc theo ICD-10/ngày), theo dõi bệnh mạn tính, báo cáo tái khám.
// Mỗi lần xem hồ sơ được ghi nhật ký; ngoài phạm vi được xem thì dùng "truy cập khẩn cấp".
App.view('clin_records', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const $ = (s, r = el) => r.querySelector(s);
  const $$ = (s, r = el) => [...r.querySelectorAll(s)];
  const STATUS = { draft: 'Nháp', examining: 'Đang khám', completed: 'Đã hoàn tất', signed: 'Đã ký' };
  let tab = 'search', current = null;

  el.innerHTML = `<div class="tabs" role="tablist"><button data-t="search" class="on">${App.icon('search')} Tra cứu</button><button data-t="report">${App.icon('chart')} Tái khám đúng hẹn</button></div><div id="pane"></div>`;
  const pane = $('#pane');
  $$('.tabs button').forEach(b => b.addEventListener('click', () => { tab = b.dataset.t; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); (tab === 'search' ? searchView : reportView)(); }));

  // ---------------------------------------------------------------- Tra cứu
  function searchView() {
    pane.innerHTML = `<form id="sf" class="toolbar"><input name="q" placeholder="Họ tên, mã bệnh nhân hoặc số điện thoại" required minlength="2" style="min-width:300px">
      <button class="pri">${App.icon('search')} Tìm</button></form><div id="out"></div>`;
    $('#sf').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const rows = await App.api(`${A}/records?q=${encodeURIComponent(App.form(ev.target).q)}`);
      $('#out').innerHTML = `<div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Mã</th><th>Họ tên</th><th>Ngày sinh</th><th>Điện thoại</th><th></th></tr></thead><tbody>${rows.map(p =>
        `<tr><td>${E(p.code)}</td><td><b>${E(p.full_name)}</b></td><td>${E(p.dob)}</td><td>${E(p.phone)}${p.region_id && p.records_visible === false ? ` <span class="tag warn" title="Khu vực khác chỉ liên kết phần bệnh nhân: xem bệnh án cần truy cập khẩn cấp">KV${E(p.region_id)}: chưa chia sẻ bệnh án</span>` : ''}</td><td><button data-id="${E(p.id)}">${App.icon('eye', 14)} Xem hồ sơ</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Không thấy bệnh nhân phù hợp', 'search')}</div>`;
      $$('button[data-id]', $('#out')).forEach(b => b.addEventListener('click', () => timeline(b.dataset.id)));
    });
  }

  // Ngoài phạm vi điều trị/ca chờ cùng chi nhánh: chỉ xem qua "truy cập khẩn cấp" (bắt buộc lý do, có hạn, ghi nhật ký mức cao).
  function breakGlassForm(pid) {
    $('#out').innerHTML = `<form id="bg" class="card" style="border-left:4px solid var(--bad)"><h3>${App.icon('alert-triangle')} Truy cập khẩn cấp</h3>
      <p class="muted">Bạn không thuộc nhóm được xem hồ sơ này. Nếu khẩn cấp, nhập lý do; việc truy cập được ghi nhật ký mức cao và quản lý sẽ xem lại.</p>
      <textarea name="reason" placeholder="Lý do truy cập khẩn cấp (tối thiểu 15 ký tự)" required minlength="15"></textarea>
      <div class="toolbar" style="margin:8px 0 0"><button class="danger">${App.icon('alert-triangle')} Xác nhận truy cập khẩn cấp</button></div></form>`;
    $('#bg').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const r = await App.api(`${A}/break-glass`, 'POST', { patient_id: Number(pid), reason: App.form(ev.target).reason });
      App.toast('Đã cấp quyền đến ' + String(r.expires_at).replace('T', ' ').slice(0, 16) + ' (UTC)'); timeline(pid);
    });
  }

  async function timeline(pid, f = {}) {
    current = pid;
    const qs = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    let d;
    try { d = await App.api(`${A}/records/${pid}${qs ? '?' + qs : ''}`); } catch { return breakGlassForm(pid); }
    const p = d.patient;
    $('#out').innerHTML = `<div class="card" style="border-left:4px solid ${p.allergy ? 'var(--bad)' : 'var(--ok)'}"><div class="toolbar" style="margin:0"><h3 style="margin:0">${App.icon('user')} ${E(p.full_name)} <span class="muted">${E(p.code)} · ${E(p.dob)}</span></h3>
        <span class="grow"></span><button class="ghost" id="back">${App.icon('arrow-left')} Quay lại danh sách</button></div>
      ${p.allergy ? `<p style="margin:6px 0 0;color:var(--bad);font-weight:700">${App.icon('alert-triangle')} DỊ ỨNG: ${E(p.allergy)}</p>` : '<p class="muted" style="margin:6px 0 0">Chưa ghi nhận dị ứng.</p>'}
      ${p.medical_history ? `<p class="muted" style="margin:4px 0 0">Tiền sử: ${E(p.medical_history)}</p>` : ''}</div>
      <div id="chronic"></div>
      <form id="ff" class="toolbar"><input name="icd" placeholder="Lọc theo mã ICD-10 (vd. I10)" value="${E(f.icd || '')}" style="width:190px"><label class="muted" style="flex-direction:row;align-items:center;gap:4px">Từ <input name="from" type="date" value="${E(f.from || '')}"></label>
        <label class="muted" style="flex-direction:row;align-items:center;gap:4px">Đến <input name="to" type="date" value="${E(f.to || '')}"></label><button>${App.icon('filter')} Lọc</button></form>
      ${d.encounters.length ? d.encounters.map(e => `<div class="card"><div class="toolbar" style="margin:0 0 6px"><b>${E(App.date(e.registered_at))}</b><span>${E(e.doctor_name)}</span><span class="tag ${e.status === 'signed' ? 'ok' : e.status === 'completed' ? 'ok' : 'warn'}">${E(STATUS[e.status] || e.status)}</span>
        ${e.copied_from ? '<span class="tag warn" title="Có nội dung sao chép từ lượt khám trước">có nội dung sao chép</span>' : ''}<span class="grow"></span>
        <a href="${A}/encounters/${E(e.id)}/print" target="_blank" rel="noopener">${App.icon('printer', 14)} In bệnh án</a></div>
        <p style="margin:2px 0"><b>${E(e.dx_primary_icd)}</b> ${E(e.dx_primary_text)} ${(e.dx_secondary || []).map(x => `<span class="tag">${E(x.icd)}</span>`).join(' ')}</p>
        ${e.reason ? `<p style="margin:2px 0" class="muted">Lý do: ${E(e.reason)}</p>` : ''}${e.conclusion ? `<p style="margin:2px 0">${E(e.conclusion)}</p>` : ''}
        <p class="muted" style="margin:2px 0">Đơn: ${e.prescriptions.map(r => `<a href="${A}/prescriptions/${E(r.id)}/print" target="_blank" rel="noopener">${E(r.code)}</a>`).join(', ') || '—'} · CLS: ${e.orders.map(o => E(o.service_name)).join(', ') || '—'}</p></div>`).join('')
        : `<div class="card">${App.empty('Không có bệnh án phù hợp bộ lọc', 'file-medical')}</div>`}`;
    $('#back').addEventListener('click', searchView);
    $('#ff').addEventListener('submit', (ev) => { ev.preventDefault(); timeline(pid, App.form(ev.target)); });
    chronicView(pid);
  }

  // ---------------------------------------------------------------- Bệnh mạn tính
  function chart(s) {
    const pts = s.points.slice(-12);
    if (!pts.length) return '<p class="muted" style="margin:4px 0">Chưa có số đo.</p>';
    const W = 420, H = 130, pad = 28, vals = pts.map(p => p.value).concat([s.low, s.high].filter(v => v != null));
    let lo = Math.min(...vals), hi = Math.max(...vals); if (lo === hi) { lo -= 1; hi += 1; } const span = hi - lo; lo -= span * .1; hi += span * .1;
    const x = (i) => pad + (pts.length === 1 ? (W - 2 * pad) / 2 : i * (W - 2 * pad) / (pts.length - 1)), y = (v) => H - pad / 1.4 - (v - lo) / (hi - lo) * (H - pad * 1.4);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
    const tl = (v, lab) => v == null ? '' : `<line x1="${pad}" x2="${W - 8}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" style="stroke:var(--warn);stroke-dasharray:5 4" /><text x="${W - 8}" y="${(y(v) - 3).toFixed(1)}" text-anchor="end" font-size="10" style="fill:var(--warn)">${lab} ${v}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" role="img" aria-label="Biểu đồ ${E(s.label)}"><rect x="0" y="0" width="${W}" height="${H}" style="fill:var(--surface-2)"/>${tl(s.high, 'mục tiêu ≤')}${tl(s.low, 'mục tiêu ≥')}
      <path d="${line}" style="fill:none;stroke:var(--brand);stroke-width:2"/>${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="4" style="fill:${p.in_target ? 'var(--ok)' : 'var(--bad)'}"><title>${E(App.date(p.at))}: ${p.value} ${E(s.unit || '')}</title></circle>`).join('')}
      <text x="${pad}" y="12" font-size="10" style="fill:var(--muted)">${E(s.label)}${s.unit ? ' (' + E(s.unit) + ')' : ''}</text></svg>`;
  }
  async function chronicView(pid) {
    const box = $('#chronic'); if (!box) return;
    let list; try { list = await App.api(`${A}/patients/${pid}/chronic`); } catch { return; }
    const defaults = App.hasRole('doctor') ? await App.api(`${A}/chronic/defaults`).catch(() => []) : [];
    const charts = await Promise.all(list.filter(c => c.status === 'active').map(c => App.api(`${A}/chronic/${c.id}/chart`)));
    box.innerHTML = `<div class="card"><div class="toolbar" style="margin:0 0 8px"><h3 style="margin:0">${App.icon('heart')} Bệnh mạn tính đang theo dõi</h3><span class="grow"></span>
      ${defaults.length ? `<select id="cd">${defaults.map(x => `<option value="${E(x.icd)}">${E(x.icd)} — ${E(x.name)}</option>`).join('')}</select><button id="cadd">${App.icon('plus')} Thêm theo dõi</button>` : ''}</div>
      ${charts.length ? charts.map(c => `<div style="margin-bottom:12px"><div class="toolbar" style="margin:0 0 4px"><b>${E(c.icd)} ${E(c.name)}</b>${c.not_at_goal ? '<span class="tag bad">chưa đạt mục tiêu (2 lần liên tiếp vượt ngưỡng)</span>' : '<span class="tag ok">đạt mục tiêu</span>'}<span class="grow"></span>
        ${App.hasRole('doctor') ? `<button class="ghost" data-close="${E(c.id)}">${App.icon('x', 14)} Kết thúc theo dõi</button>` : ''}</div>
        <div style="display:flex;flex-wrap:wrap;gap:12px">${c.series.map(s => `<div style="flex:1 1 300px;min-width:0">${chart(s)}${s.not_at_goal ? `<span class="tag bad">${E(s.label)}: chưa đạt</span>` : ''}</div>`).join('')}</div></div>`).join('')
        : App.empty('Chưa theo dõi bệnh mạn tính nào', 'heart')}</div>`;
    const add = $('#cadd'); if (add) add.addEventListener('click', async () => {
      await App.api(`${A}/patients/${pid}/chronic`, 'POST', { icd: $('#cd').value }); App.toast('Đã thêm theo dõi'); chronicView(pid);
    });
    $$('[data-close]', box).forEach(b => b.addEventListener('click', async () => {
      const reason = prompt('Lý do kết thúc theo dõi:'); if (!reason) return;
      await App.api(`${A}/chronic/${b.dataset.close}/close`, 'POST', { reason }); chronicView(pid);
    }));
  }

  // ---------------------------------------------------------------- Báo cáo tái khám đúng hẹn
  async function reportView() {
    pane.innerHTML = `<form id="rf" class="toolbar"><label class="muted" style="flex-direction:row;align-items:center;gap:4px">Từ <input name="from" type="date"></label>
      <label class="muted" style="flex-direction:row;align-items:center;gap:4px">Đến <input name="to" type="date"></label><button class="pri">${App.icon('chart')} Xem báo cáo</button></form><div id="rep"></div>`;
    const run = async (f) => {
      const qs = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
      const r = await App.api(`${A}/reports/followup-adherence${qs ? '?' + qs : ''}`);
      $('#rep').innerHTML = `<div class="stats"><div class="stat"><span class="label">Lượt có hẹn tái khám</span><span class="value">${E(r.total)}</span></div>
        <div class="stat"><span class="label">Tái khám đúng hẹn</span><span class="value">${E(r.on_time)}</span></div>
        <div class="stat"><span class="label">Tỷ lệ đúng hẹn</span><span class="value">${r.rate == null ? '—' : E(r.rate) + '%'}</span></div></div>
        <div class="card">${r.by_disease.length ? `<div class="table-wrap"><table><thead><tr><th>Bệnh (ICD-10)</th><th class="num">Có hẹn</th><th class="num">Đúng hẹn</th><th class="num">Trễ</th><th class="num">Bỏ hẹn</th><th class="num">Đang chờ</th><th class="num">Tỷ lệ</th></tr></thead><tbody>${r.by_disease.map(x =>
          `<tr><td><b>${E(x.icd)}</b> ${E(x.name)}</td><td class="num">${E(x.total)}</td><td class="num">${E(x.on_time)}</td><td class="num">${E(x.late)}</td><td class="num">${E(x.missed)}</td><td class="num">${E(x.pending)}</td><td class="num">${x.rate == null ? '—' : E(x.rate) + '%'}</td></tr>`).join('')}</tbody></table></div>
          <p class="muted">Đúng hẹn: quay lại không quá ${E(r.grace_days)} ngày sau ngày hẹn. Nhắc tái khám do lễ tân gửi theo ngày hẹn bác sĩ ghi.</p>` : App.empty('Chưa có lượt khám hẹn tái khám trong khoảng này', 'calendar-check')}</div>`;
    };
    $('#rf').addEventListener('submit', (ev) => { ev.preventDefault(); run(App.form(ev.target)); });
    run({});
  }

  searchView();
});
