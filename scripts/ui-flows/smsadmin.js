// Kịch bản trang "SMS" của admin hệ thống (/platform#sms, nhóm P): xem trạng thái cổng, mẫu tin, gửi thử tới một số, thấy nhật ký (số đã che), thống kê tháng.
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES,Env:SMS_PROVIDER,Env:PUBLIC_URL -ErrorAction SilentlyContinue
//   node scripts/ui-check.js --build --entries site,index,platform --users none --platform --flow scripts/ui-flows/smsadmin.js --out "$env:KIROCREW_SCRATCH\smsadmin"
module.exports = async ({ B, base, pw, step, shot }) => {
  const phone = '09' + String(Date.now()).slice(-8);
  await B.viewport({ w: 1280, h: 900, mobile: false });

  await step('admin hệ thống đăng nhập, có mục menu SMS', async () => {
    const ok = await B.loginPlatform(base, pw);
    if (!ok.ok) throw new Error('đăng nhập sysadmin: ' + ok.error);
    await B.goto(base + '/platform#sms');
    if (!(await B.waitFor("document.querySelector('[data-page=sms]') && document.querySelector('#nav button.on').dataset.k === 'sms'"))) throw new Error('không mở được trang SMS');
    if (!(await B.exists('#nav button[data-k="sms"]'))) throw new Error('thiếu mục menu SMS');
    return 'ok';
  });
  await step('trạng thái: nhà cung cấp, mô phỏng (không chạy thật), giới hạn, bảng mẫu tin', async () => {
    if (!(await B.waitFor("document.querySelector('#sms-status [data-sms=mode]')"))) throw new Error('không thấy thẻ trạng thái');
    const mode = await B.text('#sms-status [data-sms=mode]');
    if (!/Mô phỏng/.test(mode)) throw new Error('chế độ: ' + mode);
    const t = await B.text('#sms-status');
    if (!/Brandname/.test(t) || !/Địa chỉ nhận trạng thái/.test(t)) throw new Error('thiếu brandname / địa chỉ DLR: ' + t.slice(0, 200));
    if (!(await B.exists('#sms-limits table'))) throw new Error('thiếu bảng giới hạn');
    const tpl = await B.text('#sms-templates');
    for (const k of ['otp_login', 'otp_elevate', 'otp_trial', 'delivery_otp', 'appt_remind']) if (!tpl.includes(k)) throw new Error('thiếu mẫu ' + k);
    if (!/Ma xac thuc Bonedoc cua ban la \{code\}/.test(tpl)) throw new Error('thiếu nội dung mẫu');
    await shot('sms-trang-thai');
    return mode;
  });
  await step('gửi thử tới một số: báo đã ghi (mô phỏng), nhật ký có dòng với số đã che', async () => {
    await B.type('#sms-test-phone', phone);
    await B.click('#sms-test-send');
    if (!(await B.waitFor("document.querySelector('#sms-test-out')"))) throw new Error('không thấy kết quả gửi thử');
    const out = await B.text('#sms-test-out');
    if (!/Mô phỏng/.test(out)) throw new Error(out);
    const mask = phone.slice(0, 3) + '****' + phone.slice(-3);
    if (!(await B.waitFor(`document.querySelector('#sms-log').innerText.includes(${JSON.stringify(mask)})`))) throw new Error('nhật ký chưa có số đã che ' + mask + ': ' + (await B.text('#sms-log')).slice(0, 300));
    const log = await B.text('#sms-log');
    if (log.includes(phone)) throw new Error('nhật ký lộ số rõ');
    if (!/Mô phỏng/.test(log) || !/test/.test(log)) throw new Error('dòng nhật ký thiếu trạng thái / mẫu');
    await shot('sms-gui-thu');
    return out;
  });
  await step('lọc nhật ký theo trạng thái và loại; thống kê tháng có dòng', async () => {
    await B.select('#sms-ls', 'failed');
    await B.click('#sms-lf');
    if (!(await B.waitFor("document.querySelector('#sms-log .empty')"))) throw new Error('lọc "Lỗi" lẽ ra không có dòng');
    await B.select('#sms-ls', 'mock');
    await B.select('#sms-lk', 'notice');
    await B.click('#sms-lf');
    if (!(await B.waitFor("document.querySelectorAll('#sms-log tbody tr').length >= 1"))) throw new Error('lọc "Mô phỏng + Chăm sóc" lẽ ra có dòng');
    if (!(await B.waitFor("document.querySelectorAll('#sms-usage tbody tr').length >= 1"))) throw new Error('thống kê tháng không có dòng: ' + (await B.text('#sms-usage')).slice(0, 200));
    const u = await B.text('#sms-usage');
    if (!/Hệ thống/.test(u)) throw new Error('thống kê: ' + u.slice(0, 200));
    await shot('sms-nhat-ky');
    return 'ok';
  });
  await step('mục Gửi email riêng: trạng thái (mô phỏng), địa chỉ gửi, giới hạn, mẫu thư', async () => {
    const nav = await B.text('#nav button[data-k="sms"]') + ' | ' + await B.text('#nav button[data-k="email"]');
    if (!/Gửi Zalo \/ SMS/.test(nav) || !/Gửi email/.test(nav)) throw new Error('nhãn menu: ' + nav);
    await B.click('#nav button[data-k="email"]');
    if (!(await B.waitFor("document.querySelector('#em-status [data-em=mode]')"))) throw new Error('không thấy thẻ trạng thái email');
    const mode = await B.text('#em-status [data-em=mode]');
    if (!/Mô phỏng/.test(mode)) throw new Error('chế độ: ' + mode);
    const t = await B.text('#em-status');
    if (!/Địa chỉ gửi/.test(t)) throw new Error('thiếu địa chỉ gửi: ' + t.slice(0, 200));
    const cf = await B.text('#em-status [data-em=clinic-from]');
    if (!cf.includes('{clinic}')) throw new Error('thiếu mẫu tên thư phòng khám: ' + cf);
    if (!(await B.exists('#em-limits table'))) throw new Error('thiếu bảng giới hạn email');
    const tpl = await B.text('#em-templates');
    for (const k of ['otp_login', 'otp_reset', 'test']) if (!tpl.includes(k)) throw new Error('thiếu mẫu thư ' + k);
    await shot('email-trang-thai');
    return mode;
  });
  await step('Đợt 8: gửi thử email: báo mô phỏng, nhật ký có địa chỉ đã che, không lộ địa chỉ rõ', async () => {
    const addr = 'thu' + String(Date.now()).slice(-6) + '@example.com';
    await B.type('#em-test-email', addr);
    await B.click('#em-test-send');
    if (!(await B.waitFor("document.querySelector('#em-test-out')"))) throw new Error('không thấy kết quả gửi thử');
    const out = await B.text('#em-test-out');
    if (!/Mô phỏng/.test(out)) throw new Error(out);
    if (!(await B.waitFor("document.querySelectorAll('#em-log tbody tr').length >= 1"))) throw new Error('nhật ký email chưa có dòng: ' + (await B.text('#em-log')).slice(0, 300));
    const log = await B.text('#em-log');
    if (log.includes(addr)) throw new Error('nhật ký lộ địa chỉ rõ');
    if (!/\*\*\*@example\.com/.test(log) || !/Mô phỏng/.test(log)) throw new Error('dòng nhật ký thiếu địa chỉ đã che / trạng thái: ' + log.slice(0, 300));
    await shot('email-gui-thu');
    return out;
  });
  await step('cấu hình email trên giao diện: sai mật khẩu báo ở ô; đúng mật khẩu lưu SMTP, trạng thái chạy thật; mật khẩu SMTP không hiện lại; trả về mô phỏng', async () => {
    if (!(await B.waitFor("document.querySelector('[data-form=email-config] select[name=EMAIL_PROVIDER]')"))) throw new Error('không thấy khung cấu hình email');
    await B.select('[data-form=email-config] select[name=EMAIL_PROVIDER]', 'smtp');
    if (!(await B.waitFor("document.querySelector('[data-form=email-config] [name=SMTP_HOST]')"))) throw new Error('chọn SMTP không hiện ô máy chủ');
    await B.type('[data-form=email-config] [name=EMAIL_FROM]', 'khongtraloi@bonedoc.vn');
    await B.type('[data-form=email-config] [name=EMAIL_CLINIC_FROM_NAME]', '{clinic} qua Bonedoc');
    await B.type('[data-form=email-config] [name=SMTP_HOST]', 'smtp.bonedoc.vn');
    await B.type('[data-form=email-config] [name=SMTP_PASS]', 'MatKhauSmtp#1');
    await B.type('[data-form=email-config] [name=password]', 'SaiMatKhau123');
    await B.click('[data-form=email-config] button[type=submit]');
    const err = await B.waitFor("(() => { const i = document.querySelector('[data-form=email-config] [name=password]'); const e = i && i.closest('label').querySelector('.field-err'); return e ? e.textContent : null; })()");
    if (!err) throw new Error('sai mật khẩu không báo lỗi');
    await B.type('[data-form=email-config] [name=password]', pw);
    await B.click('[data-form=email-config] button[type=submit]');
    if (!(await B.waitFor("/Đang chạy thật/.test((document.querySelector('#em-status [data-em=mode]') || {}).textContent || '')", 10000))) throw new Error('trạng thái không đổi sang chạy thật: ' + (await B.text('#em-status')).slice(0, 200));
    const html = await B.ev("document.querySelector('[data-form=email-config]').outerHTML + JSON.stringify([...document.querySelectorAll('[data-form=email-config] input')].map((i) => i.value))");
    if (html.includes('MatKhauSmtp#1')) throw new Error('mật khẩu SMTP hiện lại trên trang');
    const cf = await B.ev("document.querySelector('[data-form=email-config] [name=EMAIL_CLINIC_FROM_NAME]').value");
    if (cf !== '{clinic} qua Bonedoc') throw new Error('không lưu mẫu tên thư phòng khám: ' + cf);
    await shot('email-cau-hinh');
    await B.select('[data-form=email-config] select[name=EMAIL_PROVIDER]', 'mock');
    await B.type('[data-form=email-config] [name=password]', pw);
    await B.click('[data-form=email-config] button[type=submit]');
    if (!(await B.waitFor("/Mô phỏng/.test((document.querySelector('#em-status [data-em=mode]') || {}).textContent || '')", 10000))) throw new Error('không trả về mô phỏng');
    return 'sai mật khẩu: ' + err;
  });
  await step('không tràn ngang ở 1280 px; trang 390 px vẫn dùng được', async () => {
    const o1 = await B.ev('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    if (o1 > 1) throw new Error('tràn ngang ' + o1 + 'px ở 1280');
    await B.viewport({ w: 390, h: 844, mobile: true });
    await B.goto(base + '/platform#sms');
    if (!(await B.waitFor("document.querySelector('#sms-status')"))) throw new Error('không dựng được trang ở 390 px');
    await shot('sms-390');
    await B.viewport({ w: 1280, h: 900, mobile: false });
    return 'ok';
  });
};
