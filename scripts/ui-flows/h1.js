// Kịch bản nhóm H1 (nhân sự: hồ sơ, hợp đồng, tuyển dụng, đào tạo, nghỉ việc, cổng nhân viên, báo cáo).
//   node scripts/ui-check.js --build --pages hr_employees,hr_org,hr_contracts,hr_offboard,hr_recruit,hr_training,hr_portal,hr_reports \
//     --users none --flow scripts/ui-flows/h1.js [--mobile] --out "$env:KIROCREW_SCRATCH\react-h1\flow"
module.exports = async ({ B, base, step, shot, login }) => {
  const tag = String(Date.now()).slice(-6);
  const name = 'Nguyen Van Kiem ' + tag, cccd = '07' + String(Date.now()).slice(-10);
  const today = new Date().toLocaleDateString('sv-SE');
  const J = JSON.stringify;
  const api = (u) => B.ev(`fetch(${J(u)}, { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.json())`);

  // Đặt giá trị ô nhập/chọn như người dùng (React nhận sự kiện input/change). Trùng tên thì lấy ô cuối trang (form mới mở).
  const setv = (page, nameAttr, v) => B.ev(`(() => { const els = document.querySelectorAll('[data-page="${page}"] [name="${nameAttr}"]'); const el = els[els.length - 1]; if (!el) return false;
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${J(String(v))});
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
  const fill = async (page, o) => { for (const [k, v] of Object.entries(o)) if (!(await setv(page, k, v))) throw new Error(`Không thấy ô ${k} trong ${page}`); };
  // Bấm nút theo chữ (trong trang, hoặc trong hộp thoại đang mở)
  const clickText = async (text, scope = 'document') => {
    const ok = await B.ev(`(() => { const root = ${scope === 'document' ? 'document' : `document.querySelector(${J(scope)})`}; if (!root) return false;
      const b = [...root.querySelectorAll('button, a')].find((x) => x.textContent.trim().includes(${J(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + text);
    await B.waitFor('true', 300); await B.ev('new Promise((r) => setTimeout(r, 500))');
  };
  // Gửi form chứa ô có tên nameAttr
  const submitOf = async (page, nameAttr, last = false) => {
    const ok = await B.ev(`(() => { const els = document.querySelectorAll('[data-page="${page}"] [name="${nameAttr}"]'); const el = els[${last} ? els.length - 1 : 0]; const f = el && el.form; if (!f) return false; f.requestSubmit(); return true; })()`);
    if (!ok) throw new Error('Không thấy form của ô ' + nameAttr);
    await B.ev('new Promise((r) => setTimeout(r, 900))');
  };
  const open = async (key) => { await B.goto(`${base}/quan-ly#${key}`); return B.waitFor(`document.querySelector('[data-page="${key}"]')`); };
  const hasText = (page, s) => B.waitFor(`document.querySelector('[data-page="${page}"]').innerText.includes(${J(s)})`);
  const toast = () => B.ev("(document.querySelector('#toast')||{}).textContent || ''");

  await login('nhansu_kv1');

  await step('hồ sơ: mở trang, có danh sách và thống kê', async () => {
    if (!(await open('hr_employees'))) return false;
    const ok = await hasText('hr_employees', 'Chứng chỉ sắp hết hạn (90 ngày)');
    await shot('hr_employees');
    return !!ok;
  });
  await step('hồ sơ: thêm nhân viên', async () => {
    await clickText('Thêm nhân viên');
    await fill('hr_employees', { full_name: name, dob: '1990-05-20', national_id: cccd, join_date: today, position: 'Điều dưỡng', department: 'Khám bệnh', tax_code: 'MST' + tag, phone: '0912' + tag });
    await submitOf('hr_employees', 'full_name');
    return !!(await hasText('hr_employees', name));
  });
  await step('hồ sơ: CCCD che, xem đầy đủ phải ghi lý do', async () => {
    await clickText('Hồ sơ', '[data-page="hr_employees"] tbody tr:first-child');
    const masked = await B.ev(`document.querySelector('[data-page="hr_employees"] tbody tr:first-child td:nth-child(5)').innerText`);
    await B.click('[data-page="hr_employees"] tbody tr:first-child button[title="Xem CCCD đầy đủ"]');
    await B.waitFor("document.querySelector('#ask-form textarea, #ask-form input')");
    await B.type('#ask-form input', 'Kiểm tra hồ sơ khi tiếp nhận');
    await B.press('Enter');
    const full = await B.waitFor(`document.querySelector('[data-page="hr_employees"] tbody tr:first-child td:nth-child(5)').innerText.includes(${J(cccd)})`);
    return full ? `CCCD che: ${masked.trim()}` : false;
  });
  await step('hồ sơ: thêm chứng chỉ hành nghề và người phụ thuộc', async () => {
    await clickText('Hồ sơ', '[data-page="hr_employees"] tbody tr:first-child');
    if (!(await B.waitFor('document.querySelector(\'[data-page="hr_employees"] [name="number"]\')'))) return false;
    await fill('hr_employees', { number: 'CCHN-' + tag, expires_at: '2027-02-01' });
    await submitOf('hr_employees', 'number');
    const lic = await hasText('hr_employees', 'CCHN-' + tag);
    await fill('hr_employees', { name: 'Con ' + tag, relation: 'Con', tax_code: 'PT' + tag, from_month: today.slice(0, 7) });
    await submitOf('hr_employees', 'relation');
    const dep = await hasText('hr_employees', 'Con ' + tag);
    await shot('hr_employees_ho_so');
    return !!(lic && dep);
  });
  await step('tổ chức: xem sơ đồ, thêm phòng ban và chức danh', async () => {
    if (!(await open('hr_org'))) return false;
    // Trang có hai ô "name" (phòng ban, chức danh): ô đầu là phòng ban
    await B.ev(`(() => { const el = document.querySelector('[data-page="hr_org"] [name="parent_id"]').form.elements.name;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'Phòng H1 ${tag}'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await submitOf('hr_org', 'parent_id');
    const ok = await hasText('hr_org', 'Phòng H1 ' + tag);
    await fill('hr_org', { name: 'Chức danh H1 ' + tag });
    await submitOf('hr_org', 'name', true);
    const ok2 = await hasText('hr_org', 'Chức danh H1 ' + tag);
    await shot('hr_org');
    return !!(ok && ok2);
  });

  const emp = (await api('/api/hr/employees?q=' + encodeURIComponent(name)))[0];
  await step('hợp đồng: tạo hợp đồng cho nhân viên mới', async () => {
    if (!emp) return false;
    await open('hr_contracts');
    await fill('hr_contracts', { employee_id: emp.id, type: 'fixed', start_date: today, end_date: '2027-12-31', base_salary: 9000000, insurance_salary: 8000000, al_name: 'Ăn trưa', al_amount: 730000 });
    await submitOf('hr_contracts', 'base_salary');
    const ok = await hasText('hr_contracts', name);
    await shot('hr_contracts');
    return !!ok;
  });
  await step('hợp đồng: phụ lục đổi lương', async () => {
    await clickText('Phụ lục lương', '[data-page="hr_contracts"] tbody tr:first-child');
    if (!(await B.waitFor('document.querySelector(\'[data-page="hr_contracts"] [name="effective_from"]\')'))) return false;
    await fill('hr_contracts', { effective_from: today, base_salary: 9500000, reason: 'Tăng lương định kỳ' });
    await submitOf('hr_contracts', 'effective_from');
    return !!(await hasText('hr_contracts', 'Tăng lương định kỳ'));
  });

  await step('tuyển dụng: tạo nhu cầu', async () => {
    await open('hr_recruit');
    await fill('hr_recruit', { title: 'Điều dưỡng ' + tag, position: 'Điều dưỡng', headcount: 2, salary_min: 8000000, salary_max: 12000000 });
    await submitOf('hr_recruit', 'title');
    return !!(await hasText('hr_recruit', 'Điều dưỡng ' + tag));
  });
  await step('tuyển dụng: thêm ứng viên rồi chuyển giai đoạn', async () => {
    const reqs = await api('/api/hr/requisitions');
    const r = reqs.find((x) => x.title === 'Điều dưỡng ' + tag);
    await fill('hr_recruit', { full_name: 'Ung Vien ' + tag, phone: '0988' + tag, source: 'Facebook', requisition_id: r ? r.id : '' });
    await submitOf('hr_recruit', 'source');
    if (!(await hasText('hr_recruit', 'Ung Vien ' + tag))) return false;
    await clickText('Sàng lọc', '[data-page="hr_recruit"] .card .card');
    const c = (await api('/api/hr/candidates')).find((x) => x.full_name === 'Ung Vien ' + tag);
    await shot('hr_recruit');
    return c && c.stage === 'screening' ? 'ứng viên ở giai đoạn Sàng lọc' : `giai đoạn: ${c && c.stage}`;
  });

  await step('đào tạo: tạo khóa, nhân sự tự đăng ký', async () => {
    await open('hr_training');
    await fill('hr_training', { title: 'Kiểm soát nhiễm khuẩn ' + tag, kind: 'infection_control', hours: 4, cme_hours: 2, start_date: today, end_date: '2027-01-31' });
    await B.ev(`document.querySelector('[data-page="hr_training"] [name="mandatory"]').click()`);
    await submitOf('hr_training', 'title');
    if (!(await hasText('hr_training', 'Kiểm soát nhiễm khuẩn ' + tag))) return false;
    const row = `[data-page="hr_training"] tbody tr:first-child`;
    await clickText('Đăng ký', row);
    const ok = await hasText('hr_training', 'Đào tạo của tôi');
    await shot('hr_training');
    return !!ok;
  });
  await step('đào tạo: điểm danh hoàn thành, cộng CME', async () => {
    await clickText('Điểm danh', '[data-page="hr_training"] tbody tr:first-child');
    if (!(await B.waitFor("document.querySelector('#tr-att')"))) return false;
    await B.click('button[form="tr-att"]');
    const ok = await B.waitFor("!document.querySelector('#tr-att')");
    const mine = await api('/api/hr/me');
    const tr = await api(`/api/hr/employees/${mine.employee.id}/training`);
    return ok && tr.cme_total >= 2 ? `CME tích lũy: ${tr.cme_total}` : false;
  });

  await step('nghỉ việc: tạo hồ sơ, hoàn tất danh mục bàn giao, cho nghỉ', async () => {
    await open('hr_offboard');
    await fill('hr_offboard', { employee_id: emp.id, kind: 'resignation', notice_date: today, last_day: today, reason: 'Chuyển nơi ở' });
    await submitOf('hr_offboard', 'last_day');
    if (!(await B.waitFor("document.querySelector('[data-page=\"hr_offboard\"] input[type=checkbox]')"))) return false;
    const n = await B.ev(`(async () => { let c = 0; for (let k = 0; k < 40; k++) { const b = document.querySelector('[data-page="hr_offboard"] input[type=checkbox]:not(:checked):not(:disabled)'); if (!b) break; b.click(); c++; await new Promise((r) => setTimeout(r, 700)); } return c; })()`);
    await shot('hr_offboard');
    await clickText('Hoàn tất nghỉ việc');
    const ok = await hasText('hr_offboard', 'Giấy xác nhận làm việc');
    const after = await api('/api/hr/employees/' + emp.id);
    return ok ? `đã tích ${n} mục; trạng thái hồ sơ: ${after.status}` : false;
  });

  await step('báo cáo: xem báo cáo cơ cấu và đổi loại báo cáo', async () => {
    await open('hr_reports');
    if (!(await B.waitFor('document.querySelector(\'[data-page="hr_reports"] table\')'))) return false;
    await shot('hr_reports');
    const opts = await B.ev(`[...document.querySelectorAll('[data-page="hr_reports"] select option:not(:disabled)')].map(o => o.value)[1]`);
    if (opts) { await setv('hr_reports', 'type', opts); }
    await B.ev(`(() => { const s = document.querySelector('[data-page="hr_reports"] select'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, ${J(opts || '')}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await B.ev('new Promise((r) => setTimeout(r, 900))');
    return await B.waitFor(`document.querySelector('[data-page="hr_reports"] .card h3')`) ? 'đã đổi loại báo cáo' : false;
  });

  // Nhân viên (bác sĩ) xem cổng tự phục vụ
  await B.reset();
  await login('bacsi_kv1');
  await step('cổng nhân viên: xem số liệu, chấm công, gửi đơn nghỉ', async () => {
    if (!(await open('hr_portal'))) return false;
    if (!(await hasText('hr_portal', 'Phép năm còn lại'))) return false;
    await clickText('Chấm công', '[data-page="hr_portal"]');
    const t = await toast();
    await fill('hr_portal', { from_date: today, to_date: today, reason: 'Việc gia đình' });
    await submitOf('hr_portal', 'from_date');
    await shot('hr_portal');
    return `toast: ${t}`;
  });
  await step('cổng nhân viên: mobile 390 px, không tràn ngang', async () => {
    await B.viewport({ w: 390, h: 844, mobile: true });
    await open('hr_portal');
    await B.ev('new Promise((r) => setTimeout(r, 700))');
    const over = await B.ev('document.documentElement.scrollWidth > window.innerWidth + 2');
    await shot('hr_portal_mobile');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return over ? 'trang tràn ngang' : true;
  });
  await step('đào tạo: nhân viên thường thấy khóa, không thấy mục quản lý', async () => {
    await open('hr_training');
    const t = await B.ev(`document.querySelector('[data-page="hr_training"]').innerText`);
    return t.includes('Khóa đào tạo') && !t.includes('Chưa hoàn thành khóa bắt buộc') ? true : false;
  });
};
