// Kịch bản nhóm R1 (tiếp đón): tạo bệnh nhân, đăng ký khám, đặt lịch + check-in, gọi số hàng chờ, lọc tái khám, gọi lại, phòng, kiosk, nhập/xuất.
//   node scripts/ui-check.js --build --pages patients,patients_import,register,appointments,appointments_report,followups,followups_recall,queue,queue_rooms,queue_kiosks --users none --flow scripts/ui-flows/r1.js
module.exports = async ({ B, base, step, login, shot }) => {
  const stamp = String(Date.now()).slice(-6);
  const NAME = 'Nguyễn Văn Thử' + stamp;
  const apiCall = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const page = async (k) => { await B.goto(base + '/quan-ly#' + k); return !!(await B.waitFor(`document.querySelector('[data-page="${k}"]')`)); };
  const clickText = async (txt, scope = 'body') => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button, ' + scope + ' a')})].find(x => x.textContent.trim().includes(${JSON.stringify(txt)})); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + txt);
    await B.waitFor('true');
    await new Promise((r) => setTimeout(r, 400));
  };
  const setVal = (sel, v) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const p = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
  const bodyHas = (t) => B.waitFor(`document.body.innerText.includes(${JSON.stringify(t)})`);
  let pid = null;

  // Dữ liệu mẫu chung chưa có chứng chỉ hành nghề cho bác sĩ: nhân sự thêm chứng chỉ để đặt lịch / vào khám được
  await login('nhansu_kv1');
  await step('chuẩn bị: nhân sự thêm chứng chỉ hành nghề cho nhân viên', async () => {
    const emps = await apiCall('GET', '/api/hr/employees');
    const list = Array.isArray(emps.data) ? emps.data : (emps.data.items || emps.data.rows || []);
    let n = 0;
    for (const e of list) {
      const r = await apiCall('POST', `/api/hr/employees/${e.id}/licenses`, { type: 'practice', number: 'CCHN-' + e.id, issued_at: '2020-01-01', expires_at: '2035-01-01' });
      if (r.status < 300) n++;
    }
    // ca làm việc của bác sĩ (đã công bố) ngày mai 08:00-12:00 để đặt lịch hẹn được
    const t = new Date(); t.setDate(t.getDate() + 1);
    const day = t.toLocaleDateString('sv-SE');
    let shifts = 0;
    for (const e of list.filter((x) => String(x.user_id) === '3' || /bác sĩ/i.test(String(x.position || x.title || '')))) {
      const r = await apiCall('POST', '/api/hr/shifts', { employee_id: e.id, work_date: day, start_time: '08:00', end_time: '12:00', kind: 'doctor', name: 'Ca sáng' });
      if (r.status < 300) shifts++;
    }
    return n ? `${n} chứng chỉ, ${shifts} ca bác sĩ` : 'không thêm được: ' + emps.status;
  });
  await login('quanly_kv1');

  await step('patients: tạo bệnh nhân mới (form, nháp, đồng ý)', async () => {
    if (!(await page('patients'))) return false;
    await clickText('Thêm bệnh nhân');
    await B.type('form.card input[name=full_name]', NAME);
    await B.type('form.card input[name=dob]', '1990-05-20');
    await B.type('form.card input[name=phone]', '09' + stamp + '12');
    await B.type('form.card input[name=address]', 'Hà Nội');
    await B.click('form.card input[name=consent]');
    const draft = await B.ev("!!sessionStorage.getItem('reception.patient_draft')");
    await shot('patients-form');
    await B.click('form.card button[type=submit]');
    const ok = await bodyHas('Thẻ BHYT');
    await shot('patients-detail');
    const r = await apiCall('GET', '/api/reception/patients?q=' + encodeURIComponent(NAME));
    pid = r.data[0]?.id;
    return ok && pid && draft ? 'mã BN ' + r.data[0].code : false;
  });

  await step('patients: tìm bệnh nhân, thêm thẻ BHYT', async () => {
    await page('patients');
    await B.type('[data-page=patients] form.toolbar input', NAME);
    await B.press('Enter');
    if (!(await bodyHas('Lượt khám gần đây'))) return false;
    await B.type('form input[name=card_no]', 'HC4010000000' + stamp.slice(0, 3));
    await B.type('form input[name=valid_from]', '2026-01-01');
    await setVal('form input[name=valid_from]', '2026-01-01');
    await setVal('form input[name=valid_to]', '2027-12-31');
    await clickText('Thêm thẻ');
    return (await bodyHas('HC4010000000')) ? true : false;
  });

  await step('register: tìm, chọn, cấp số, có phiếu + mã vạch + QR', async () => {
    await page('register');
    await B.type('[data-page=register] input', NAME);
    await B.press('Enter');
    if (!(await B.waitFor("document.querySelector('[data-page=register] form.card select[name=payer]')"))) return false;
    await B.type('form.card input[name=reason]', 'Đau đầu');
    await B.click('form.card button[type=submit]');
    const ok = await B.waitFor("document.querySelector('.ticket svg')");
    await shot('register-ticket');
    return ok ? await B.text('.ticket h3') : false;
  });

  await step('appointments: đặt lịch hẹn (tìm bệnh nhân, chọn bác sĩ, giờ)', async () => {
    await page('appointments');
    await B.type('form.card input[placeholder="Nhập rồi Enter"]', NAME);
    await B.press('Enter');
    await B.waitFor("document.querySelector('form.card select[name=patient_id] option')");
    const d = new Date(); d.setDate(d.getDate() + 1);
    const when = d.toLocaleDateString('sv-SE') + 'T10:00';
    await setVal('form.card input[name=start_at]', when);
    await B.click('form.card button[type=submit]');
    const doctor = await B.ev("document.querySelector('form.card select[name=doctor_id]')?.value");
    await setVal('[data-page=appointments] form.toolbar input[type=date]', when.slice(0, 10));
    await B.click('[data-page=appointments] form.toolbar button[type=submit]');
    const ok = await B.waitFor(`document.body.innerText.includes(${JSON.stringify(NAME)}) || document.body.innerText.includes('Đã đặt')`);
    await shot('appointments');
    return ok ? 'bác sĩ #' + doctor : false;
  });

  await step('appointments: mã QR lịch hẹn và huỷ lịch', async () => {
    const hasRow = await B.ev("!!document.querySelector('button[title=\"Mã QR lịch hẹn\"]')");
    if (!hasRow) return 'không có lịch ngày mai (bác sĩ chưa có ca): bỏ qua';
    await B.click('button[title="Mã QR lịch hẹn"]');
    const qr = await B.waitFor("document.querySelector('.qrbox svg')");
    await B.click('button[title="Huỷ lịch"]');
    await B.waitFor("document.querySelector('dialog[open]')");
    await clickText('Huỷ lịch', 'dialog[open] .modal-foot');
    const ok = await bodyHas('Đã huỷ');
    return qr && ok ? true : false;
  });

  await step('queue: gọi số tiếp theo, trạng thái "Đã gọi"', async () => {
    await page('queue');
    await bodyHas('Hàng chờ');
    const room = await B.ev("[...document.querySelectorAll('[data-page=queue] select option')].map(o => o.value).filter(Boolean)[0]");
    if (!room) return false;
    await B.select('[data-page=queue] select', room);
    await clickText('Gọi tiếp');
    const ok = await bodyHas('Đã gọi');
    await shot('queue');
    return ok ? 'phòng ' + room : false;
  });

  await step('queue: vào khám, đi CLS, quay lại', async () => {
    await clickText('Vào khám');
    if (!(await bodyHas('Đang khám'))) throw new Error('toast: ' + (await B.text('#toast')));
    await clickText('Đi CLS');
    if (!(await bodyHas('Chờ CLS'))) { await shot('queue-cls-fail'); throw new Error('không sang Chờ CLS: ' + (await B.text('#toast')) + ' | ' + (await B.text('[data-page=queue] table'))); }
    await clickText('Quay lại');
    // Quay lại: máy chủ đặt lại về hàng chờ (waiting) và ưu tiên lên đầu
    return !!(await B.waitFor("!!document.querySelector('[data-page=queue] table') && document.querySelector('[data-page=queue] table').innerText.includes('Chờ khám')"));
  });

  await step('followups: lọc theo trạng thái', async () => {
    if (pid) await apiCall('POST', '/api/reception/followups', { patient_id: pid, after_days: 7, note: 'Kiểm tra lại', source: 'manual' });
    await page('followups');
    const ok1 = await bodyHas(NAME);
    await B.select('[data-page=followups] select', 'booked');
    const ok2 = await B.waitFor(`!document.body.innerText.includes(${JSON.stringify(NAME)})`);
    await shot('followups');
    return ok1 && ok2 ? true : `chờ đặt: ${!!ok1}, lọc đã đặt: ${!!ok2}`;
  });

  await step('followups_recall: danh sách và thống kê bỏ hẹn', async () => {
    await page('followups_recall');
    const ok = await bodyHas('Tỷ lệ bỏ hẹn');
    await shot('followups-recall');
    return ok ? true : false;
  });

  await step('appointments_report: báo cáo tiếp đón có số liệu', async () => {
    await page('appointments_report');
    const ok = await bodyHas('Lượt đăng ký');
    await B.click('[data-page=appointments_report] form button[type=submit]');
    await shot('report');
    return ok && (await B.exists('a[href*="format=xlsx"]')) ? true : false;
  });

  await step('queue_rooms: thêm phòng + thiết bị', async () => {
    await page('queue_rooms');
    await bodyHas('Phòng');
    await B.type('form input[name=code]', 'XQ' + stamp.slice(-2));
    await B.type('form input[name=name]', 'Phòng thử');
    await B.click('form button[type=submit]');
    if (!(await bodyHas('Phòng thử'))) return false;
    await shot('rooms');
    return true;
  });

  await step('queue_kiosks: thêm kiosk, hiện mã một lần, lưu bố cục TV', async () => {
    await page('queue_kiosks');
    await bodyHas('Kiosk tự lấy số');
    await B.type('input[name=name][placeholder="Kiosk sảnh"]', 'Kiosk thử');
    await clickText('Thêm kiosk');
    const ok = await bodyHas('chỉ hiện một lần');
    await B.type('input[name=code][placeholder=SANH]', 'SANH');
    await B.type('input[name=name][placeholder="Sảnh tầng 1"]', 'Sảnh thử');
    await clickText('Lưu bố cục');
    const ok2 = await bodyHas('Mở TV');
    await shot('kiosks');
    return ok && ok2 ? true : false;
  });

  await step('patients_import: kiểm tra tệp CSV (chỉ kiểm tra) và xuất danh sách', async () => {
    await page('patients_import');
    await bodyHas('Nhập hồ sơ bệnh nhân');
    const csv = 'Họ tên,Ngày sinh,Giới tính,SĐT\nTrần Thị Nhập ' + stamp + ',1985-01-02,Nữ,0912' + stamp + '\n,,,';
    await B.ev(`(() => { const i = document.querySelector('input[type=file]'); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(csv)}], 'mau.csv', { type: 'text/csv' })); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await B.waitFor("document.body.innerText.includes('mau.csv')");
    await clickText('Chạy');
    const ok = await bodyHas('Tổng dòng');
    await shot('import');
    return ok ? true : false;
  });

  await step('điện thoại 390 px: hàng chờ và bệnh nhân không tràn ngang', async () => {
    await B.viewport({ w: 390, h: 844, mobile: true });
    const res = [];
    for (const k of ['patients', 'queue', 'appointments']) {
      await page(k);
      await new Promise((r) => setTimeout(r, 500));
      res.push(await B.ev('document.documentElement.scrollWidth <= window.innerWidth + 2'));
      await shot('mobile-' + k);
    }
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return res.every(Boolean) ? true : 'tràn ngang: ' + res.join(',');
  });
};
