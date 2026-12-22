// Kịch bản nhóm PA (Đợt 8, 390 px): app người bệnh đăng nhập bằng EMAIL + mã thử -> hoàn tất đăng ký -> Bảo mật: đặt mật khẩu
// -> đăng xuất -> đăng nhập lại bằng mật khẩu (nút "Đăng nhập bằng mật khẩu") -> sai mật khẩu báo lời chung -> thêm số điện thoại (mã thử) trong Bảo mật.
//   node scripts/ui-check.js --build --entries patient,index --users none --flow scripts/ui-flows/paauth.js --out "$env:KIROCREW_SCRATCH\paauth"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot }) => {
  const stamp = String(Date.now()).slice(-6);
  const MAIL = `paauth${stamp}@example.vn`, PW = 'MatKhau' + stamp, PHONE = '0914' + stamp;
  const need = (c, m) => { if (!c) throw new Error(m); };
  await PA.mobile(B);

  await step('màn hình đăng nhập có một ô "Số điện thoại hoặc email" và hai nút', async () => {
    await B.goto(base + '/app'); await PA.reload(B);
    need(await B.waitFor("document.querySelector('.pa-login input[name=id]')", 15000), 'không thấy ô định danh');
    const t = await B.text('.pa-login');
    need(/Số điện thoại hoặc email/.test(t) && /Nhận mã/.test(t) && /Đăng nhập bằng mật khẩu/.test(t), 'thiếu chữ: ' + t.slice(0, 200));
    await shot('dang-nhap');
    return 'ok';
  });
  await step('đăng nhập bằng email + mã thử, hoàn tất đăng ký', async () => {
    const r = await PA.login(B, base, MAIL, { full_name: 'Nguyễn Thị Email', dob: '1992-06-06', gender: 'female' });
    await shot('trang-chu-email');
    const me = await PA.api(B, 'GET', '/api/patient/me');
    need(me.data.account.email_masked && !me.data.account.phone_masked, 'tài khoản phải chỉ có email: ' + JSON.stringify(me.data.account));
    return r;
  });
  await step('Bảo mật: đặt mật khẩu', async () => {
    await PA.open(B, base, 'security');
    const t0 = await B.text('[data-screen="security"]');
    need(/cách đăng nhập/i.test(t0) && /Mật khẩu/.test(t0), 'thiếu khối cách đăng nhập: ' + t0.slice(0, 200));
    await PA.clickText(B, 'Đặt', '[data-block="sign-in"]');
    await B.type('[data-form="password"] input[name=new-password]', PW);
    await shot('bao-mat-dat-mat-khau');
    await PA.clickText(B, 'Lưu mật khẩu', '[data-form="password"]');
    const ok = await B.waitFor("(document.querySelector('[data-block=sign-in]')||{}).innerText?.includes('Đã đặt')", 10000);
    need(ok, 'chưa thấy "Đã đặt": ' + (await B.text('[data-screen="security"]')).slice(0, 300));
    await shot('bao-mat-da-dat');
    return 'ok';
  });
  await step('đăng xuất rồi đăng nhập lại bằng mật khẩu', async () => {
    const out = await PA.api(B, 'POST', '/api/patient/auth/logout', {});
    need(out.status === 200, 'đăng xuất: ' + JSON.stringify(out));
    await B.goto(base + '/app#home'); await PA.reload(B);
    need(await B.waitFor("document.querySelector('.pa-login input[name=id]')", 15000), 'không về màn hình đăng nhập');
    await B.type('.pa-login input[name=id]', MAIL);
    await PA.clickText(B, 'Đăng nhập bằng mật khẩu', '.pa-login');
    need(await B.waitFor("document.querySelector('.pa-login input[type=password]')", 8000), 'không hiện ô mật khẩu');
    need(/Quên mật khẩu\? Đăng nhập bằng mã rồi đặt mật khẩu mới/.test(await B.text('.pa-login')), 'thiếu dòng quên mật khẩu');
    await shot('dang-nhap-mat-khau');
    await B.type('.pa-login input[type=password]', 'SaiMatKhau1');
    await B.click('.pa-login button[type=submit]');
    need(await B.waitFor("(document.querySelector('.pa-login .pa-err')||{}).textContent === 'Sai thông tin đăng nhập'", 8000), 'sai mật khẩu phải báo lời chung: ' + (await B.text('.pa-login')).slice(0, 200));
    await shot('sai-mat-khau');
    await B.type('.pa-login input[type=password]', PW);
    await B.click('.pa-login button[type=submit]');
    need(await B.waitFor("document.querySelector('.pa-tabs')", 15000), 'đăng nhập bằng mật khẩu không vào được: ' + (await B.text('.pa-login')).slice(0, 200));
    await shot('vao-bang-mat-khau');
    return 'ok';
  });
  await step('Bảo mật: thêm số điện thoại bằng mã thử (phiên mới đăng nhập)', async () => {
    await PA.open(B, base, 'security');
    await PA.clickText(B, 'Thêm', '[data-block="sign-in"]');
    await B.type('[data-contact="phone"] input[name=new-phone]', PHONE);
    await PA.clickText(B, 'Gửi mã', '[data-contact="phone"]');
    const code = await B.waitFor("document.querySelector('[data-contact=phone] [data-dev-code]')?.dataset.devCode", 10000);
    need(code, 'không thấy mã thử gửi tới số mới: ' + (await B.text('[data-screen="security"]')).slice(0, 300));
    await B.type('[data-contact="phone"] .pa-otp', code);
    const ok = await B.waitFor("/\\*\\*\\*\\*/.test(document.querySelector('[data-block=sign-in]')?.innerText || '')", 10000);
    need(ok, 'số điện thoại chưa hiện: ' + (await B.text('[data-screen="security"]')).slice(0, 300));
    const me = await PA.api(B, 'GET', '/api/patient/me');
    need(me.data.account.phone_masked && me.data.account.email_masked && me.data.account.has_password, 'tài khoản phải có đủ: ' + JSON.stringify(me.data.account));
    await shot('bao-mat-du-cach-dang-nhap');
    return 'ok';
  });
};
