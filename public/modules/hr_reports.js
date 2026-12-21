// Tab Báo cáo nhân sự và lương (NS-21): lọc theo kỳ, phòng ban, khu vực; xuất CSV; cột lương chỉ cho người có quyền.
App.view('hr_reports', async (el, App) => {
  const { esc } = App, ic = (n) => App.icon(n);
  const canSal = (App.user.perms || []).includes('hr.salary.view'), month = new Date().toLocaleDateString('sv-SE').slice(0, 7);
  const f = App.hrRep || (App.hrRep = { type: 'structure', from_month: month, to_month: month, group_by: '', department: '', region_id: '', include_draft: false });
  const { types } = await App.api('/api/hr/reports');
  if (!types.find(t => t.key === f.type)?.allowed) f.type = 'structure';
  const regions = (App.scope?.regions || []);
  const qs = (extra = '') => { const p = new URLSearchParams({ from_month: f.from_month, to_month: f.to_month }); for (const k of ['group_by', 'department', 'region_id']) if (f[k]) p.set(k, f[k]); if (f.include_draft) p.set('include_draft', '1'); return p.toString() + extra; };
  let out = null; try { out = await App.api(`/api/hr/reports/${f.type}?${qs()}`); } catch { /* đã báo lỗi */ }
  const MONEY = /gross|net|tax|insurance|cost|revenue|amount|balance|repaid|bhxh|bhyt|bhtn|penalty|advance|labor|base|employee_total|employer_total/;
  const cell = (v, k = '') => typeof v === 'number' ? `<td class="num">${MONEY.test(k) ? App.money(v) : v}</td>` : `<td>${esc(v ?? '')}</td>`;
  el.innerHTML = `
  <form class="toolbar" id="f"><label>Báo cáo<select name="type">${types.map(t => `<option value="${t.key}" ${t.key === f.type ? 'selected' : ''} ${t.allowed ? '' : 'disabled title="Cần quyền xem lương"'}>${esc(t.title)}${t.allowed ? '' : ' (cần quyền xem lương)'}</option>`).join('')}</select></label>
    <label>Từ tháng<input type="month" name="from_month" value="${f.from_month}"></label><label>Đến tháng<input type="month" name="to_month" value="${f.to_month}"></label>
    <label>Nhóm theo<select name="group_by"><option value="">Mặc định</option><option value="department">Phòng ban</option><option value="position">Chức danh</option><option value="branch">Chi nhánh</option><option value="employee">Nhân viên</option><option value="category">Nhóm dịch vụ (hoa hồng)</option></select></label>
    <label>Phòng ban<input name="department" value="${esc(f.department)}"></label>${regions.length > 1 ? `<label>Khu vực<select name="region_id"><option value="">Tất cả</option>${regions.map(r => `<option value="${r}" ${String(r) === String(f.region_id) ? 'selected' : ''}>KV ${r}</option>`).join('')}</select></label>` : ''}
    <label><input type="checkbox" name="include_draft" ${f.include_draft ? 'checked' : ''}> Gồm kỳ nháp</label><button class="pri">${ic('search')} Xem</button>
    <a class="ghost" href="/api/hr/reports/${f.type}?${qs('&format=csv')}">${ic('download')} Xuất CSV</a></form>
  <div class="card">${out ? `<h3>${esc(out.title)}</h3>${out.periods ? `<p class="muted">Kỳ lương: ${out.periods.map(p => `${esc(p.month)} (${p.status === 'locked' ? 'đã chốt' : 'nháp'})`).join(', ') || 'chưa có kỳ đã chốt trong khoảng này'}</p>` : ''}
    <table><tr>${out.columns.map(c => `<th class="${typeof out.total?.[c.key] === 'number' ? 'num' : ''}">${esc(c.label)}</th>`).join('')}</tr>
    ${out.rows.map(r => `<tr>${out.columns.map(c => cell(r[c.key], c.key)).join('')}</tr>`).join('') || `<tr><td colspan="${out.columns.length}">${App.empty('Không có dữ liệu', 'chart')}</td></tr>`}
    ${out.total ? `<tr><th>${out.columns.map(c => cell(out.total[c.key], c.key).replace('<td', '<td style="font-weight:600"')).join('')}</th></tr>` : ''}</table>` : App.empty('Không tải được báo cáo', 'alert-triangle')}</div>
  ${canSal ? `<div class="card"><h3>${ic('download')} Tải nhanh</h3><div class="toolbar"><label>Tháng BH<input type="month" id="im" value="${month}"></label><a class="ghost" id="ia" href="#">Bảng kê BHXH (CSV)</a>
    <label>Năm thuế<input type="number" id="ty" value="${new Date().getFullYear()}" min="2020" max="2100"></label><a class="ghost" id="ta" href="#">Quyết toán thuế (CSV)</a><a class="ghost" id="tx" href="#">Quyết toán thuế (XML 05/QTT)</a></div></div>` : ''}`;
  const form = el.querySelector('#f'); form.group_by.value = f.group_by;
  form.addEventListener('submit', (ev) => { ev.preventDefault(); const b = App.form(form); Object.assign(f, b, { include_draft: form.include_draft.checked }); App.go('hr_reports'); });
  form.type.addEventListener('change', () => { f.type = form.type.value; f.group_by = ''; App.go('hr_reports'); });
  if (canSal) { const L = (id, fn) => el.querySelector(id).addEventListener('click', (ev) => { ev.preventDefault(); location.href = fn(); });
    L('#ia', () => `/api/hr/insurance/statement?month=${el.querySelector('#im').value}&format=csv`); L('#ta', () => `/api/hr/tax/annual?year=${el.querySelector('#ty').value}&format=csv`); L('#tx', () => `/api/hr/tax/annual?year=${el.querySelector('#ty').value}&format=xml`); }
});
