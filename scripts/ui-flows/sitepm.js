// Kịch bản trang web phần mềm /phan-mem + trang admin hệ thống "Đăng ký dùng thử" (Đợt 6, nhóm PM).
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES -ErrorAction SilentlyContinue
//   Chạy thêm với $env:TRIAL_REQUIRE_OTP = '1' để thử bước xác minh SĐT bằng mã SMS (mô phỏng trả dev_code); bỏ biến sau khi chạy.
//   node scripts/ui-check.js --build --entries site,index,platform --users none --flow scripts/ui-flows/sitepm.js --out "$env:KIROCREW_SCRATCH\sitepm"
const PAGES = [['', /Phần mềm quản lý phòng khám nhiều cơ sở/], ['bang-gia', /Bảng giá/], ['dung-thu', /Đăng ký dùng thử/], ['bao-mat', /Bản nháp, chờ luật sư duyệt/], ['dieu-khoan', /Bản nháp, chờ luật sư duyệt/]];
const VIEWS = [['390', { w: 390, h: 844, mobile: true }], ['1280', { w: 1280, h: 860, mobile: false }]];

module.exports = async ({ B, base, pw, step, shot }) => {
  const stamp = String(Date.now()).slice(-6);
  const clinic = 'PK Thử Nghiệm ' + stamp;
  const phone = '09' + stamp + '12';
  let otpMode = false;   // true khi máy chủ bắt buộc mã SMS (ô #otp có trên biểu mẫu)
  const noOverflow = async () => {
    const o = await B.ev('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    if (o > 1) throw new Error('trang tràn ngang ' + o + 'px');
  };

  for (const [vn, vp] of VIEWS) {
    await B.viewport(vp);
    await step(`[${vn}px] mở 5 trang /phan-mem, đúng nội dung, không tràn ngang`, async () => {
      for (const [pg, re] of PAGES) {
        await B.goto(`${base}/phan-mem${pg ? '/' + pg : ''}`);
        if (!(await B.waitFor("document.querySelector('main#sx-main h1, main#sx-main h2')"))) throw new Error('không dựng được /phan-mem/' + pg);
        await B.waitFor("!document.querySelector('.sx-loading')");
        const t = await B.text('main');
        if (!re.test(t)) throw new Error(`/phan-mem/${pg}: thiếu nội dung ${re}: ${t.slice(0, 120)}`);
        const title = await B.ev('document.title');
        if (!/Bonedoc/.test(title)) throw new Error('tiêu đề: ' + title);
        await noOverflow();
        await shot(`${pg || 'gioi-thieu'}-${vn}`);
      }
      return 'ok';
    });
    await step(`[${vn}px] bảng giá đọc API: 3 gói, có giá và tính năng; chân trang có thông tin đơn vị`, async () => {
      await B.goto(base + '/phan-mem/bang-gia');
      if (!(await B.waitFor("document.querySelectorAll('.sw-plan').length >= 3"))) throw new Error('không có thẻ gói');
      const t = await B.text('.sw-plan[data-plan="standard"]');
      if (!/1\.990\.000/.test(t) || !/Hóa đơn điện tử/.test(t)) throw new Error('thẻ gói Chuẩn: ' + t.slice(0, 200));
      const foot = await B.text('footer');
      if (!/Mã số thuế/.test(foot) || !/(Đang cập nhật|\d)/.test(foot)) throw new Error('chân trang: ' + foot.slice(0, 200));
      for (const href of ['/tai-app', '/pk/PK001', '/phan-mem/dieu-khoan', '/phan-mem/bao-mat']) if (!(await B.exists(`footer a[href="${href}"]`))) throw new Error('thiếu liên kết chân trang ' + href);
      await shot(`bang-gia-day-${vn}`);
      return t.split('\n')[0];
    });
  }

  await B.viewport(VIEWS[0][1]);
  await step('[390px] biểu mẫu dùng thử: gửi trống báo lỗi từng ô, chưa gọi máy chủ', async () => {
    await B.goto(base + '/phan-mem/dung-thu');
    if (!(await B.waitFor("document.querySelector('form[data-state=form] #full_name')"))) throw new Error('không có biểu mẫu');
    await B.click('form button[type=submit]');
    const n = await B.waitFor("document.querySelectorAll('form .sx-err').length >= 6 && document.querySelectorAll('form .sx-err').length");
    if (!n) throw new Error('không thấy lỗi từng ô');
    if (await B.exists('[data-state=done]')) throw new Error('không được báo thành công');
    await shot('dung-thu-loi-390');
    return n + ' ô báo lỗi';
  });
  await step('[390px] điền đúng và gửi: báo đã nhận', async () => {
    await B.type('#full_name', 'Trần Thị Bình');
    await B.type('#phone', phone);
    await B.type('#email', `binh${stamp}@example.com`);
    await B.type('#clinic_name', clinic);
    await B.type('#province', 'Hà Nội');
    await B.type('#branches', '3');
    await B.type('#message', 'Muốn xem phần đặt lịch và nhà thuốc.');
    await B.click('#consent');
    otpMode = await B.exists('#otp');
    if (otpMode) {
      await B.click('form button[type=submit]');   // chưa có mã: báo lỗi ở ô mã, chưa lưu
      if (!(await B.waitFor("document.querySelector('#otp-e')"))) throw new Error('thiếu mã mà không báo lỗi ở ô mã');
      await B.click('#otp-send');
      const dev = await B.waitFor("(document.querySelector('[data-sw=dev-code]')||{}).textContent");
      if (!dev) throw new Error('không thấy mã thử (dev_code)');
      if (!(await B.waitFor("document.querySelector('#otp-send').disabled"))) throw new Error('nút gửi lại không đếm ngược');
      await B.type('#otp', /(\d{6})/.exec(dev)[1]);
    }
    await shot('dung-thu-dien-390');
    await B.click('form button[type=submit]');
    if (!(await B.waitFor("document.querySelector('[data-state=done]')"))) throw new Error('không thấy thông báo thành công: ' + (await B.text('form')).slice(0, 200));
    const t = await B.text('[data-state=done]');
    if (!/Đã nhận đăng ký/.test(t)) throw new Error(t);
    await shot('dung-thu-xong-390');
    return 'ok';
  });
  await step('gửi lại cùng SĐT trong 24 giờ: vẫn báo đã nhận, không lộ trùng', async () => {
    await B.goto(base + '/phan-mem/dung-thu');
    await B.waitFor("document.querySelector('form[data-state=form] #full_name')");
    if (await B.exists('#otp')) return 'bỏ qua: bắt buộc mã SMS, gửi lại mã phải chờ 60 giây';
    await B.type('#full_name', 'Trần Thị Bình'); await B.type('#phone', phone); await B.type('#email', `binh${stamp}@example.com`);
    await B.type('#clinic_name', clinic + ' (lần 2)'); await B.type('#province', 'Hà Nội');
    await B.click('#consent');
    await B.click('form button[type=submit]');
    if (!(await B.waitFor("document.querySelector('[data-state=done]')"))) throw new Error('lần 2 không báo nhận');
    return 'ok';
  });

  for (const [vn, vp] of [VIEWS[1], VIEWS[0]]) {
    await B.viewport(vp);
    await step(`[${vn}px] admin hệ thống thấy đăng ký trên /platform#trials, chỉ một bản`, async () => {
      const ok = await B.loginPlatform(base, pw);
      if (!ok.ok) throw new Error('đăng nhập sysadmin: ' + ok.error);
      await B.goto(base + '/platform#trials');
      if (!(await B.waitFor("document.querySelector('[data-page=trials]')"))) throw new Error('không mở được trang trials');
      if (!(await B.waitFor(`document.querySelector('#trials-list') && document.querySelector('#trials-list').innerText.includes(${JSON.stringify(clinic)})`))) throw new Error('không thấy đăng ký: ' + (await B.text('#main')).slice(0, 200));
      const t = await B.text('#trials-list');
      if (!t.includes(phone)) throw new Error('admin không thấy SĐT đã giải mã');
      if (t.includes('(lần 2)')) throw new Error('đăng ký trùng không được lưu');
      if (!(await B.exists('#nav button[data-k="trials"]'))) throw new Error('thiếu mục menu');
      if (otpMode && !t.includes('SĐT đã xác minh')) throw new Error('admin không thấy nhãn SĐT đã xác minh');
      if (!otpMode && !t.includes('SĐT chưa xác minh')) throw new Error('admin không thấy nhãn SĐT chưa xác minh');
      await shot(`admin-${vn}`);
      return 'ok';
    });
  }
  await B.viewport(VIEWS[1][1]);
  await step('admin: đổi sang "Đã liên hệ", rồi tạo phòng khám dùng thử, hiện mật khẩu tạm một lần', async () => {
    await B.goto(base + '/platform#trials');
    await B.waitFor(`document.querySelector('#trials-list') && document.querySelector('#trials-list').innerText.includes(${JSON.stringify(clinic)})`);
    const row = `#trials-list tr:has(.row-actions)`;
    await B.click(`${row} [data-act="contacted"]`);
    if (!(await B.waitFor("document.querySelector('#trials-list').innerText.includes('Đã liên hệ')"))) throw new Error('không đổi được trạng thái');
    await B.click(`${row} [data-act="create"]`);
    if (!(await B.waitFor("document.querySelector('#ask-form input')"))) throw new Error('không thấy hộp nhập mã');
    await B.type('#ask-form input', 'T' + String(Date.now()).slice(-6));
    await B.press('Enter');
    if (!(await B.waitFor("document.querySelector('.secret-box')"))) throw new Error('không hiện mật khẩu tạm: ' + (await B.text('body')).slice(0, 200));
    const t = await B.text('.secret-box');
    if (!/Mật khẩu tạm: \S{10,}/.test(t)) throw new Error(t);
    await shot('admin-tao-phong-kham');
    await B.click('#tr-close');
    if (!(await B.waitFor("document.querySelector('#trials-list').innerText.includes('Đã tạo phòng khám')"))) throw new Error('trạng thái chưa thành "Đã tạo"');
    return 'ok';
  });
};
