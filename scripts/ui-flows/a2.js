// Kịch bản nhóm A2: tổng quan quản trị, báo cáo tự tạo + CSV, tích hợp, dữ liệu cá nhân, thuê bao.
//   node scripts/ui-check.js --build --entries index --pages adm_dashboard,adm_reports,adm_integrations,adm_privacy,sub_billing --users none --flow scripts/ui-flows/a2.js --out "$env:KIROCREW_SCRATCH\react-a2\flow"
module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const open = async (key) => { await B.goto(`${base}/quan-ly#${key}`); return B.waitFor(`document.querySelector('[data-page="${key}"]')`); };
  const has = (text, scope = 'body') => B.waitFor(`document.querySelector(${JSON.stringify(scope)}).innerText.includes(${JSON.stringify(text)})`);
  // Bấm nút/liên kết/thẻ theo chữ hiển thị (trong phạm vi scope)
  const clickText = async (text, scope = '[data-page]') => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button, ' + scope + ' a')})].find((x) => x.textContent.trim().includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + text);
    await B.settle(8000);
  };
  const tick = (sel) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; if (!el.checked) el.click(); return true; })()`);
  const post = (url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify(${JSON.stringify(body)}) }).then(r => r.json())`);
  const stamp = String(Date.now()).slice(-6);

  // Dữ liệu: một bệnh nhân (do tiếp tân tạo) cho yêu cầu chủ thể dữ liệu
  await login('tieptan_kv1');
  const pat = await post('/api/reception/patients', { full_name: 'Nguyen Van A2 ' + stamp, dob: '1990-05-05', gender: 'male', phone: '09' + stamp + '12', consent: true, confirm_new: true });
  const pid = pat.id || pat.patient?.id || pat.patient_id;

  // ---------- Quản lý khu vực 1 ----------
  await login('quanly_kv1');
  await step('tổng quan: có số liệu, tự làm mới ghi chú', async () => {
    if (!(await open('adm_dashboard'))) return false;
    const ok = await has('Lượt khám hôm nay') && await has('Tự làm mới mỗi 60 giây');
    await shot('dashboard');
    return !!ok;
  });
  await step('tổng quan: báo cáo doanh thu + xuất CSV', async () => {
    await clickText('Báo cáo doanh thu');
    if (!(await has('Tổng tiền thực thu') || await has('Chưa có dữ liệu tài chính'))) return false;
    await shot('dashboard-doanh-thu');
    await clickText('Xuất Excel (CSV)');
    await sleep(500);
    return true;
  });
  await step('tổng quan: tồn kho và hạn dùng', async () => {
    await clickText('Tồn kho và hạn dùng');
    return !!(await has('Nhập xuất tồn') || await has('Chưa có dữ liệu kho'));
  });

  await step('báo cáo: bệnh phổ biến + hiệu suất + hợp nhất', async () => {
    if (!(await open('adm_reports'))) return false;
    if (!(await has('Tổng ca có chẩn đoán'))) return false;
    await clickText('Xuất CSV');
    await clickText('Hiệu suất bác sĩ');
    if (!(await has('Định nghĩa các chỉ số'))) return false;
    await clickText('Hợp nhất chi nhánh');
    const ok = await has('Theo chi nhánh');
    await shot('bao-cao-hop-nhat');
    return !!ok;
  });
  const tplName = 'Mẫu A2 ' + stamp;
  await step('báo cáo tự tạo: tạo mẫu, chạy, tải CSV', async () => {
    await clickText('Báo cáo tùy biến');
    await B.waitFor("document.querySelector('[data-page=adm_reports] input[name=name]')");
    await B.type('[data-page="adm_reports"] input[name=name]', tplName);
    await clickText('Lưu mẫu');
    if (!(await has(tplName))) return false;
    const ok = await B.ev(`(() => { const tr = [...document.querySelectorAll('[data-page=adm_reports] tr')].find((r) => r.textContent.includes(${JSON.stringify(tplName)})); if (!tr) return false; [...tr.querySelectorAll('button')].find((b) => b.textContent.includes('Chạy')).click(); return true; })()`);
    if (!ok) return false;
    await B.settle(8000);
    if (!(await B.waitFor(`[...document.querySelectorAll('[data-page=adm_reports] h3')].some((h) => h.textContent === ${JSON.stringify(tplName)})`))) return false;
    await shot('bao-cao-tu-tao');
    await B.ev(`(() => { const tr = [...document.querySelectorAll('[data-page=adm_reports] tr')].find((r) => r.textContent.includes(${JSON.stringify(tplName)})); [...tr.querySelectorAll('button')].find((b) => b.textContent.includes('CSV')).click(); })()`);
    await sleep(600);
    return true;
  });
  await step('báo cáo: tạo lịch gửi', async () => {
    await clickText('Lịch gửi');
    if (!(await has('Tạo lịch gửi báo cáo'))) return false;
    await tick('[data-page=adm_reports] fieldset input[type=checkbox]');
    await clickText('Tạo lịch');
    return !!(await has('Hằng ngày lúc 08:00'));
  });

  await step('dữ liệu cá nhân: ghi nhận yêu cầu, xác minh, tải JSON', async () => {
    if (!(await open('adm_privacy'))) return false;
    await B.type('[data-page="adm_privacy"] input[name=patient_id]', pid);
    await B.select('[data-page="adm_privacy"] select[name=type]', 'export');
    await clickText('Ghi nhận');
    if (!(await has('Đã xác minh') || await has('Xác minh danh tính'))) return false;
    await clickText('Xác minh danh tính');
    await B.waitFor("document.querySelector('#ask-form input')");
    await B.type('#ask-form input', 'xuất trình CCCD trực tiếp');
    await B.click('button[form=ask-form]');
    if (!(await has('Tải JSON (che CCCD)'))) return false;
    await shot('privacy-yeu-cau');
    return true;
  });
  await step('dữ liệu cá nhân: ghi nhận sự cố + đánh dấu đã báo cơ quan', async () => {
    await clickText('Sự cố vi phạm dữ liệu');
    await B.type('[data-page="adm_privacy"] input[name=description]', 'Gửi nhầm phiếu kết quả ' + stamp);
    await clickText('Ghi nhận');
    if (!(await has('Xuất mẫu báo cáo'))) return false;
    await clickText('Đã báo cơ quan');
    await shot('privacy-su-co');
    return !!(await B.waitFor("![...document.querySelectorAll('[data-page=adm_privacy] button')].some((b) => b.textContent.includes('Đã báo cơ quan'))"));
  });
  await step('dữ liệu cá nhân: DPIA, quá hạn lưu trữ', async () => {
    await clickText('DPIA, phụ trách');
    if (!(await has('Hồ sơ đánh giá tác động (DPIA)'))) return false;
    await B.type('[data-page="adm_privacy"] input[name=title]', 'DPIA ' + stamp);
    await clickText('Tạo hồ sơ');
    if (!(await has('DPIA ' + stamp))) return false;
    await clickText('Hồ sơ quá hạn lưu trữ');
    return !!(await has('Bệnh án ngoại trú quá'));
  });

  // ---------- Chủ phòng khám ----------
  await login('chu_pk');
  await step('thuê bao: gói, hóa đơn, mức dùng', async () => {
    if (!(await open('sub_billing'))) return false;
    const ok = await has('Giới hạn và mức dùng') && await has('Hóa đơn thuê bao');
    await shot('sub-billing');
    return !!ok;
  });
  await step('thuê bao: xem hóa đơn đầu tiên', async () => {
    const ok = await B.ev("(() => { const b = [...document.querySelectorAll('[data-page=sub_billing] table button')].find((x) => /Thanh toán|Xem/.test(x.textContent)); if (!b) return false; b.click(); return true; })()");
    if (!ok) return 'chưa có hóa đơn';
    const r = await has('Tổng thanh toán');
    await shot('sub-billing-hoa-don');
    return !!r;
  });
  await step('thuê bao: DPA (chấp nhận nếu chưa) + bản kê xuất dữ liệu', async () => {
    if (!(await has('Thỏa thuận xử lý dữ liệu (DPA)'))) return false;
    if (await B.exists('[data-page=sub_billing] label.check input')) {
      await tick('[data-page=sub_billing] label.check input');
      await clickText('Chấp nhận');
      if (!(await has('Đã chấp nhận'))) return false;
    }
    await clickText('Tạo bản kê và mã băm');
    return !!(await has('SHA-256'));
  });
  await step('thuê bao: gửi yêu cầu nâng gói', async () => {
    await B.type('[data-page=sub_billing] input[name=extra_users]', '5');
    await clickText('Gửi yêu cầu');
    return !!(await has('Tài khoản mua thêm: 5'));
  });

  await step('tích hợp: thẻ BHYT chỉ báo khóa với chủ', async () => {
    if (!(await open('adm_integrations'))) return false;
    return !!(await has('Cấu hình phần này không thuộc vai trò quản trị'));
  });
  await step('tích hợp: thêm máy xét nghiệm, hiện khóa một lần', async () => {
    await clickText('Máy xét nghiệm');
    await B.waitFor("document.querySelector('[data-page=adm_integrations] input[name=name]')");
    await B.type('[data-page=adm_integrations] input[name=name]', 'Máy A2 ' + stamp);
    await clickText('Thêm máy');
    const ok = await has('Khóa thiết bị mới') && await has('Máy A2 ' + stamp);
    await shot('tich-hop-lis');
    return !!ok;
  });
  await step('tích hợp: tạo khóa API + webhook', async () => {
    await clickText('API và Webhook');
    if (!(await B.waitFor("document.querySelector('[data-page=adm_integrations] input[name=name]')"))) return 'gói chưa có tính năng API: ' + (await B.text('[data-page=adm_integrations]')).slice(0, 80);
    await B.type('[data-page=adm_integrations] input[name=name]', 'Đối tác A2 ' + stamp);
    await tick('[data-page=adm_integrations] input[name=scope]');
    await clickText('Tạo khóa');
    if (!(await has('Khóa API mới'))) return false;
    await B.type('[data-page=adm_integrations] input[name=url]', 'https://example.com/hook');
    await tick('[data-page=adm_integrations] input[name=event]');
    await clickText('Thêm webhook');
    const ok = await has('Secret webhook');
    await shot('tich-hop-api');
    return !!ok;
  });
  await step('tích hợp: từ điển ngôn ngữ', async () => {
    await clickText('Ngôn ngữ');
    return !!(await has('Từ điển giao diện'));
  });

  // ---------- Tiếp tân ----------
  await login('tieptan_kv1');
  await step('tiếp tân: chỉ thấy yêu cầu chủ thể dữ liệu, không có nút thực hiện', async () => {
    if (!(await open('adm_privacy'))) return false;
    const tabs = await B.ev("document.querySelectorAll('[data-page=adm_privacy] [role=tab]').length");
    const run = await B.ev("[...document.querySelectorAll('[data-page=adm_privacy] button')].some((b) => /Thực hiện|Từ chối/.test(b.textContent))");
    await shot('tiep-tan-privacy');
    return tabs === 1 && !run ? '1 thẻ, không có nút xử lý' : false;
  });
};
