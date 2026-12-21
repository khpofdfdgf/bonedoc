// Tab "Báo cáo chuyên môn" (KB-29): số liệu khám và điều trị theo khoảng ngày, chi nhánh, bác sĩ; xuất CSV (mở bằng Excel) và bản in (PDF qua in trình duyệt).
App.view('clin_reports', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const $ = (s, r = el) => r.querySelector(s);
  const now = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const f = { from: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-01`, to: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`, branch_id: '', doctor_id: '' };
  const isMgr = App.hasRole('manager');
  const qs = (extra = '') => `from=${f.from}&to=${f.to}${f.branch_id ? `&branch_id=${f.branch_id}` : ''}${f.doctor_id && isMgr ? `&doctor_id=${f.doctor_id}` : ''}${extra}`;
  const pct = (v) => v == null ? '—' : `${v}%`;
  const bar = (n, max) => `<div style="background:var(--brand-soft);border-radius:4px;height:8px;min-width:60px"><div style="background:var(--brand);height:8px;border-radius:4px;width:${max ? Math.round(n / max * 100) : 0}%"></div></div>`;
  const doctors = isMgr ? await App.lookupUsers('doctor').catch(() => []) : [];

  async function load() {
    const r = await App.api(`${A}/reports/summary?${qs()}`);
    const t = r.totals, maxI = Math.max(1, ...r.top_icd.map(x => x.n)), maxD = Math.max(1, ...r.top_drugs.map(x => x.rx));
    el.innerHTML = `<form id="ff" class="toolbar"><label>Từ<input type="date" name="from" value="${E(f.from)}" required></label><label>Đến<input type="date" name="to" value="${E(f.to)}" required></label>
        <label>Chi nhánh<input type="number" name="branch_id" min="1" value="${E(f.branch_id)}" placeholder="Tất cả" style="width:110px"></label>
        ${isMgr ? `<label>Bác sĩ<select name="doctor_id"><option value="">Tất cả</option>${doctors.map(d => `<option value="${E(d.id)}" ${String(d.id) === String(f.doctor_id) ? 'selected' : ''}>${E(d.full_name)}</option>`).join('')}</select></label>` : ''}
        <button class="pri">${App.icon('filter')} Xem</button><span class="grow"></span>
        <a href="${A}/reports/summary?${qs('&format=csv')}"><button type="button" class="ghost">${App.icon('download', 14)} Excel (CSV)</button></a>
        <a href="${A}/reports/summary?${qs('&format=csv&detail=1')}"><button type="button" class="ghost">${App.icon('download', 14)} Chi tiết từng lượt</button></a>
        <a href="${A}/reports/summary?${qs('&format=html')}" target="_blank" rel="noopener"><button type="button" class="ghost">${App.icon('printer', 14)} In / PDF</button></a></form>
      <div class="stats"><div class="stat"><span class="label">Lượt khám hoàn tất</span><span class="value">${E(t.encounters)}</span></div><div class="stat"><span class="label">Bệnh nhân</span><span class="value">${E(t.patients)}</span></div>
        <div class="stat"><span class="label">Đơn thuốc</span><span class="value">${E(t.prescriptions)}</span></div><div class="stat"><span class="label">Thời gian khám TB</span><span class="value">${t.avg_exam_minutes == null ? '—' : E(t.avg_exam_minutes) + ' phút'}</span></div>
        <div class="stat"><span class="label">Đơn có kháng sinh</span><span class="value">${pct(r.antibiotic.rate)}</span></div><div class="stat"><span class="label">Đơn có cảnh báo bị bỏ qua</span><span class="value">${pct(r.ignored_alerts.rate)}</span></div>
        <div class="stat"><span class="label">Bệnh mạn tính đạt mục tiêu</span><span class="value">${pct(r.chronic.at_goal_rate)}</span></div></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))"><div class="card"><h3>Top bệnh ICD-10</h3>${r.top_icd.length ? `<table style="width:100%"><tbody>${r.top_icd.map(x => `<tr><td><b>${E(x.icd)}</b> ${E(x.name || '')}</td><td class="num">${E(x.n)}</td><td style="width:90px">${bar(x.n, maxI)}</td></tr>`).join('')}</tbody></table>` : App.empty('Chưa có dữ liệu', 'chart')}</div>
        <div class="card"><h3>Thuốc kê nhiều nhất</h3>${r.top_drugs.length ? `<table style="width:100%"><tbody>${r.top_drugs.map(x => `<tr><td>${E(x.name)} <span class="muted">${E(x.active_ingredient)}</span></td><td class="num">${E(x.rx)} đơn</td><td style="width:90px">${bar(x.rx, maxD)}</td></tr>`).join('')}</tbody></table>` : App.empty('Chưa có dữ liệu', 'pill')}</div>
        <div class="card"><h3>Theo bác sĩ</h3>${r.by_doctor.length ? `<table style="width:100%"><tbody>${r.by_doctor.map(x => `<tr><td>${E(x.name)}</td><td class="num">${E(x.n)}</td></tr>`).join('')}</tbody></table>` : App.empty('Chưa có dữ liệu', 'users')}</div>
        <div class="card"><h3>Theo chuyên khoa</h3>${r.by_specialty.length ? `<table style="width:100%"><tbody>${r.by_specialty.map(x => `<tr><td>${E(x.specialty)}</td><td class="num">${E(x.n)}</td></tr>`).join('')}</tbody></table>` : App.empty('Chưa có dữ liệu', 'stethoscope')}</div>
        <div class="card"><h3>Theo chương ICD-10</h3>${r.icd_chapters.length ? `<table style="width:100%"><tbody>${r.icd_chapters.map(x => `<tr><td>${E(x.chapter)}</td><td class="num">${E(x.n)}</td></tr>`).join('')}</tbody></table>` : App.empty('Chưa có dữ liệu', 'list-ordered')}</div></div>
      <p class="muted">${E(r.note)}</p>`;
    $('#ff').addEventListener('submit', (ev) => { ev.preventDefault(); Object.assign(f, App.form(ev.target)); load(); });
  }
  await load();
});
