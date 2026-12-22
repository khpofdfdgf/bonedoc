// Kịch bản nhóm H2 (Nhân sự - Lương): xếp ca, chấm công, xin phép + duyệt, thưởng/ứng, tính và chốt lương, nhân viên xem phiếu, KPI.
//   node scripts/ui-check.js --build --pages hr_payroll,hr_adjust,hr_shifts,hr_timesheet,hr_attendance,hr_kpi --users none --flow scripts/ui-flows/h2.js --out "$env:KIROCREW_SCRATCH\react-h2\flow"
// Vai: nhansu_kv1 (hr), quanly_kv1 (manager), ketoan_kv1 (accountant), tieptan_kv1 (nhân viên thường). Máy chủ tạm có sẵn hồ sơ liên kết (scripts/ui-seed/hr-links.js).
module.exports = async ({ B, step, shot, login, sleep }) => {
  const iso = (d) => d.toLocaleDateString('sv-SE');
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const TODAY = plus(0), MONTH = TODAY.slice(0, 7);
  const q = JSON.stringify;
  const call = (method, url, body) => B.ev(`fetch(${q(url)}, { method: ${q(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body === undefined ? 'undefined' : q(JSON.stringify(body))} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  // Mở trang theo khóa menu, chờ khung React của trang và điều kiện `ready` (biểu thức JS)
  const open = async (key, ready) => {
    await B.waitFor("document.querySelector('#nav button[data-k]')");
    await sleep(400);
    await B.ev(`location.hash = ${q('#' + key)}`);
    return !!(await B.waitFor(`document.querySelector('[data-page="${key}"]') && ${ready || 'true'}`));
  };
  // Gán giá trị cho ô nhập không điều khiển (form đọc lúc gửi)
  const setv = (sel, v) => B.ev(`(() => { const els = document.querySelectorAll(${q(sel)}); els.forEach(el => { const p = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(el, ${q(String(v))}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }); return els.length; })()`);
  const okToast = (re) => B.waitFor(`(() => { const t = document.getElementById('toast'); return t && !t.classList.contains('err') && ${re}.test(t.innerText) ? t.innerText : null; })()`);
  const confirmOk = async () => { await B.waitFor("document.querySelector('button[form=\"ask-form\"]')"); await B.click('button[form="ask-form"]'); };
  const must = (v, msg) => { if (!v) throw new Error(msg); return v; };
  const pageText = (key, re) => B.waitFor(`/${re}/.test(document.querySelector('[data-page="${key}"]').innerText)`);

  const emp = {};   // chức danh -> id nhân viên

  // ---- Nhân sự (hr) ----
  await login('nhansu_kv1');
  await step('chuẩn bị: hợp đồng lương cho nhân viên (API)', async () => {
    const list = (await call('GET', '/api/hr/employees')).data;
    let n = 0;
    for (const e of list) {
      emp[e.position] = e.id;
      const r = await call('POST', '/api/hr/contracts', { employee_id: e.id, type: 'indefinite', start_date: '2026-01-01', base_salary: 9000000 });
      if (r.status === 200) n++;
    }
    must(emp['Lễ tân'], 'không thấy hồ sơ Lễ tân');
    return `${n} hợp đồng, ${list.length} nhân viên`;
  });

  await step('hr_shifts: xếp ca hàng loạt cho tuần này (nháp)', async () => {
    must(await open('hr_shifts', "document.querySelectorAll('#bulk-form select[name=employee_ids] option').length >= 12"), 'không mở được trang xếp ca');
    const monday = await B.ev("document.querySelector('#bulk-form input[name=from]').value");
    await B.ev("document.querySelectorAll('#bulk-form select[name=employee_ids] option').forEach(o => { o.selected = true; })");
    await setv('#bulk-form input[name=start_time]', '08:00');
    await setv('#bulk-form input[name=end_time]', '14:00');   // 6 giờ x 6 ngày: không vượt giới hạn giờ/tuần
    await B.click('#bulk-form button[type=submit]');
    must(await okToast(/Đã tạo \d+ ca nháp/), 'không thấy thông báo tạo ca');
    must(await B.waitFor("document.querySelectorAll('[data-page=hr_shifts] td .tag.warn').length > 0"), 'lịch tuần chưa hiện ca nháp');
    await shot('xep-ca-nhap');
    return 'tuần ' + monday;
  });
  await step('hr_shifts: xuất bản tuần, chuyển tuần sau/trước', async () => {
    await B.click('#pub');
    must(await okToast(/Đã xuất bản \d+ ca/), 'không thấy thông báo xuất bản');
    await B.click('#next');
    const t1 = await B.waitFor("document.querySelector('[data-page=hr_shifts] .toolbar b').innerText");
    await B.click('#prev');
    const t2 = await B.waitFor("document.querySelector('[data-page=hr_shifts] .toolbar b').innerText");
    must(t1 !== t2, 'tuần không đổi');
    await shot('xep-ca-da-xuat-ban');
    return `${t1} → ${t2}`;
  });
  await step('hr_shifts: thêm ngày lễ', async () => {
    await setv('#hol-form input[name=date]', plus(30));
    await setv('#hol-form input[name=name]', 'Ngày lễ thử nghiệm');
    await B.click('#hol-form button[type=submit]');
    return await okToast(/Đã thêm ngày lễ/);
  });

  await step('hr_timesheet: điều chỉnh công cho nhân viên rồi xem chi tiết', async () => {
    must(await open('hr_timesheet', "document.querySelector('[data-page=hr_timesheet] table')"), 'không mở được bảng công');
    await B.click('[data-act=detail]');
    must(await B.waitFor("document.querySelector('#adj-form')"), 'không có form điều chỉnh');
    await setv('#adj-form input[name=work_date]', TODAY);
    await setv('#adj-form input[name=check_in]', '08:00');
    await setv('#adj-form input[name=check_out]', '17:00');
    await setv('#adj-form input[name=note]', 'Điều chỉnh khi kiểm thử giao diện');
    await B.click('#adj-form button[type=submit]');
    must(await okToast(/Đã điều chỉnh công/), 'điều chỉnh không thành công');
    await shot('bang-cong-chi-tiet');
    return 'đã điều chỉnh ngày ' + TODAY;
  });

  // ---- Nhân viên: chấm công, xin phép, ứng ----
  await login('tieptan_kv1');
  await step('nhân viên: chấm công vào/ra', async () => {
    must(await open('hr_attendance', "document.querySelector('#chk')"), 'không mở được trang chấm công');
    await B.click('#chk');
    const t = await okToast(/Đã chấm công/);
    await shot('nhan-vien-cham-cong');
    return t || false;
  });
  await step('nhân viên: gửi đơn xin phép năm', async () => {
    await setv('#leave-form select[name=type]', 'annual');
    await setv('#leave-form input[name=from_date]', plus(7));
    await setv('#leave-form input[name=to_date]', plus(8));
    await setv('#leave-form input[name=reason]', 'Việc gia đình');
    await B.click('#leave-form button[type=submit]');
    return await okToast(/Đã gửi đơn|vượt/);
  });
  await step('nhân viên: đề nghị tạm ứng 1.000.000', async () => {
    await setv('#adv-form input[name=amount]', 1000000);
    await setv('#adv-form input[name=installments]', 1);
    await setv('#adv-form input[name=reason]', 'Ứng lương thử nghiệm');
    await B.click('#adv-form button[type=submit]');
    return await okToast(/Đã gửi đề nghị/);
  });
  await step('nhân viên: xin tăng ca (có đồng ý của người lao động)', async () => {
    await setv('#ot-form input[name=work_date]', TODAY);
    await setv('#ot-form input[name=hours]', 2);
    await B.ev("document.querySelector('#ot-form input[name=consent]').click()");
    await B.click('#ot-form button[type=submit]');
    return await okToast(/Đã gửi/) || 'không có thông báo (máy chủ từ chối)';
  });

  // ---- Nhân sự duyệt phép/tăng ca, lập thưởng ----
  await login('nhansu_kv1');
  await step('hr: duyệt đơn nghỉ phép', async () => {
    must(await open('hr_attendance', "document.querySelector('[data-act=leave-ok]')"), 'không thấy đơn chờ duyệt');
    await B.click('[data-act=leave-ok]');
    return await okToast(/Đã xử lý|ảnh hưởng/);
  });
  await step('hr: duyệt đơn tăng ca', async () => {
    if (!(await B.exists('[data-act=ot-ok]'))) return 'không có đơn tăng ca chờ (máy chủ đã từ chối khi gửi)';
    await B.click('[data-act=ot-ok]');
    return await okToast(/Đã duyệt/);
  });
  await step('hr_adjust: nhân sự lập khoản thưởng cho nhân viên', async () => {
    must(await open('hr_adjust', "document.querySelectorAll('#adj-form select[name=employee_id] option').length >= 12"), 'không mở được trang thưởng/chuyên cần/ứng');
    await setv('#adj-form select[name=employee_id]', emp['Lễ tân']);
    await setv('#adj-form select[name=kind]', 'bonus');
    await setv('#adj-form input[name=amount]', 500000);
    await setv('#adj-form input[name=reason]', 'Thưởng thử nghiệm');
    await B.click('#adj-form button[type=submit]');
    return must(await okToast(/Đã lập khoản/), 'không lập được khoản');
  });

  // ---- Quản lý: duyệt thưởng/ứng, quy tắc trừ thưởng chuyên cần, lương ----
  await login('quanly_kv1');
  await step('hr_adjust: duyệt thưởng, duyệt và chi tạm ứng', async () => {
    must(await open('hr_adjust', "document.querySelector('[data-act=adj-ok]')"), 'không thấy khoản thưởng chờ duyệt');
    await B.click('[data-act=adj-ok]');
    must(await okToast(/Đã duyệt/), 'không duyệt được thưởng');
    must(await B.waitFor("document.querySelector('[data-act=adv-ok]')"), 'không thấy yêu cầu ứng');
    await B.click('[data-act=adv-ok]');
    must(await okToast(/Đã duyệt/), 'không duyệt được ứng');
    must(await B.waitFor("document.querySelector('[data-act=adv-pay]')"), 'không có nút chi tiền');
    await B.click('[data-act=adv-pay]');
    must(await okToast(/Đã chi tiền/), 'không chi được tiền ứng');
    await shot('thuong-phat-ung');
    return true;
  });
  await step('hr_adjust: thêm quy tắc trừ thưởng chuyên cần khi đi trễ rồi xóa', async () => {
    await setv('#rule-form input[name=from_min]', 5);
    await setv('#rule-form input[name=amount]', 20000);
    await B.click('#rule-form button[type=submit]');
    must(await okToast(/Đã thêm quy tắc/), 'không thêm được quy tắc');
    await B.click('[data-page=hr_adjust] button[title="Xóa quy tắc"]');
    await confirmOk();
    return await okToast(/Đã xóa/);
  });

  await step('hr_payroll: tạo kỳ lương tháng này và tính lương', async () => {
    must(await open('hr_payroll', "document.querySelector('[data-page=hr_payroll] form input[name=month]')"), 'không mở được trang lương');
    await setv('[data-page=hr_payroll] form input[name=month]', MONTH);
    await B.click('[data-page=hr_payroll] form button[type=submit]');
    must(await okToast(/Đã tạo kỳ/), 'không tạo được kỳ lương');
    await B.click('[data-act=calc]');
    const t = must(await okToast(/Đã tính \d+ phiếu/), 'không tính được lương');
    await B.click('[data-act=view]');
    must(await B.waitFor("document.querySelectorAll('[data-page=hr_payroll] .stat').length >= 4"), 'không hiện phiếu lương');
    await shot('bang-luong');
    return t;
  });
  await step('hr_payroll: duyệt cấp 1', async () => {
    await B.click('[data-act=review]');
    return await okToast(/Đã duyệt cấp 1/);
  });
  await step('hr_payroll: các tab bảo hiểm, thuế, cấu hình, giao hàng', async () => {
    const out = [];
    for (const label of ['Bảo hiểm', 'Quyết toán thuế năm', 'Thành phần & hoa hồng', 'Giao hàng, khiếu nại, tích hợp']) {
      await B.ev(`[...document.querySelectorAll('[data-page=hr_payroll] [role=tab]')].find(b => b.innerText.trim() === ${q(label)}).click()`);
      await sleep(900);
      out.push(label + ': ' + (await B.ev("document.querySelectorAll('[data-page=hr_payroll] .card').length")) + ' thẻ');
      await shot('luong-' + out.length);
    }
    return out.join('; ');
  });

  await login('ketoan_kv1');
  await step('hr_payroll: kế toán chốt kỳ lương', async () => {
    must(await open('hr_payroll', "document.querySelector('[data-act=lock]')"), 'không thấy nút chốt');
    await B.click('[data-act=lock]');
    await confirmOk();
    const t = await okToast(/Đã chốt/);
    if (!t) throw new Error('không chốt được: ' + (await B.text('#toast')));
    return t;
  });

  await login('tieptan_kv1');
  await step('nhân viên: xem phiếu lương của mình', async () => {
    must(await open('hr_payroll', "document.querySelector('[data-page=hr_payroll] table')"), 'không có bảng phiếu lương');
    const href = must(await B.ev("(document.querySelector('[data-page=hr_payroll] a[href*=\"/print\"]') || {}).getAttribute('href')"), 'không có liên kết phiếu');
    const r = await B.ev(`fetch(${q(href)}, { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.status)`);
    must(r === 200, 'in phiếu trả ' + r);
    // Đợt 9: tải PDF phiếu lương của chính mình (kỳ đã chốt)
    const pdfHref = must(await B.ev("(document.querySelector('[data-page=hr_payroll] a[href*=\"/pdf\"]') || {}).getAttribute('href')"), 'không có liên kết tải PDF');
    const pdf = await B.ev(`fetch(${q(pdfHref)}, { headers: { 'X-Requested-With': 'clinic' } }).then(async r => ({ s: r.status, t: r.headers.get('content-type'), h: String.fromCharCode(...new Uint8Array(await r.arrayBuffer()).slice(0, 5)) }))`);
    must(pdf.s === 200 && /application\/pdf/.test(pdf.t) && pdf.h === '%PDF-', 'tải PDF phiếu lương: ' + JSON.stringify(pdf));
    await shot('nhan-vien-phieu-luong');
    return 'in phiếu ' + href + ' -> 200; PDF ' + pdfHref + ' -> ' + pdf.t;
  });
  // ---- KPI ----
  await login('nhansu_kv1');
  await step('hr_kpi: tạo mẫu theo chức danh, chu kỳ, mở phiếu', async () => {
    must(await open('hr_kpi', "document.querySelector('#tpl-form')"), 'không mở được KPI');
    await setv('#tpl-form input[name=position]', 'Lễ tân');
    await setv('#tpl-form input[name=name]', 'KPI lễ tân');
    await setv('#tpl-form textarea[name=items]', 'Đúng giờ;50;;manual\nTuân thủ quy trình;50');
    await B.click('#tpl-form button[type=submit]');
    must(await pageText('hr_kpi', 'KPI lễ tân .Đúng giờ 50%'), 'mẫu KPI chưa hiện sau khi tạo');
    await setv('#cycle-form input[name=name]', 'Chu kỳ ' + MONTH);
    await setv('#cycle-form input[name=from_date]', MONTH + '-01');
    await setv('#cycle-form input[name=to_date]', TODAY);
    await B.click('#cycle-form button[type=submit]');
    must(await pageText('hr_kpi', 'Chu kỳ ' + MONTH), 'chu kỳ chưa hiện sau khi tạo');
    await B.click('[data-act=open]');
    must(await B.waitFor("document.querySelectorAll('[data-page=hr_kpi] [data-act=mgr]').length > 0"), 'chưa mở được phiếu đánh giá');
    return 'đã tạo mẫu, chu kỳ và mở phiếu';
  });
  await login('tieptan_kv1');
  await step('hr_kpi: nhân viên tự đánh giá', async () => {
    must(await open('hr_kpi', "document.querySelector('[data-act=self]')"), 'không thấy phiếu để tự đánh giá');
    await B.click('[data-act=self]');
    must(await B.waitFor("document.querySelector('#kpi-score')"), 'không mở hộp chấm điểm');
    await setv('#kpi-score input[name^=s_]', 80);
    await shot('kpi-tu-danh-gia');
    await B.click('button[form=kpi-score]');
    // Kiểm tra bằng dữ liệu hiển thị (thông báo thành công có thể đã tắt khi bước bấm chờ mạng rảnh xong)
    must(await B.waitFor("!document.querySelector('#kpi-score')"), 'hộp chấm điểm chưa đóng sau khi lưu');
    must(await pageText('hr_kpi', 'Chờ quản lý chấm'), 'trạng thái phiếu chưa chuyển sang chờ quản lý chấm');
    return 'tự chấm 80 điểm, phiếu chờ quản lý chấm';
  });
  await login('quanly_kv1');
  await step('hr_kpi: quản lý chấm, chốt và tạo thưởng chờ duyệt', async () => {
    must(await open('hr_kpi', "document.querySelector('[data-act=mgr]')"), 'không thấy phiếu để chấm');
    await B.click('[data-act=mgr]');
    must(await B.waitFor("document.querySelector('#kpi-score')"), 'không mở hộp chấm điểm');
    await setv('#kpi-score input[name^=s_]', 90);
    await B.click('button[form=kpi-score]');
    must(await B.waitFor("!document.querySelector('#kpi-score')"), 'hộp chấm điểm chưa đóng');
    must(await B.waitFor("document.querySelector('[data-act=final]')"), 'không có nút chốt sau khi chấm');
    await B.click('[data-act=final]');
    must(await pageText('hr_kpi', 'Đã chốt'), 'phiếu chưa chuyển sang đã chốt');
    const adj = (await call('GET', '/api/hr/adjustments?month=' + MONTH)).data;
    const kpi = adj.filter((a) => a.status === 'pending' && a.kind === 'bonus');
    await shot('kpi-chot');
    return `phiếu đã chốt; khoản thưởng chờ duyệt trong tháng: ${kpi.length} (mức thưởng theo hạng mặc định có thể là 0)`;
  });
  await login('tieptan_kv1');
  await step('nhân viên: điện thoại, phiếu lương và chấm công', async () => {
    await B.viewport({ w: 390, h: 844, mobile: true });
    await sleep(500);
    await shot('mobile-phieu-luong');
    must(await open('hr_attendance', "document.querySelector('#chk')"), 'không mở được chấm công');
    await sleep(500);
    await shot('mobile-cham-cong');
    const over = await B.ev('document.documentElement.scrollWidth > window.innerWidth + 2');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return over ? 'cảnh báo: trang tràn ngang' : true;
  });

};
