// Kịch bản lõi app bệnh nhân (/app) ở màn hình điện thoại: đăng nhập OTP (mã thử) -> hoàn tất đăng ký -> trang chủ
// -> thêm hồ sơ người nhà -> đổi hồ sơ đang xem -> đăng xuất.
//   node scripts/ui-check.js --build --entries patient,index --users none --flow scripts/ui-flows/pa0.js --out "$env:KIROCREW_SCRATCH\pa0"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot }) => {
  await PA.mobile(B);
  await step('đăng nhập bằng SĐT + mã OTP, hoàn tất đăng ký', async () => {
    const r = await PA.login(B, base, '0909000100', { full_name: 'Nguyễn Văn Kịch Bản', dob: '1988-08-08', gender: 'male' });
    await shot('trang-chu');
    return r;
  });
  await step('trang chủ có lời chào và nút nhanh', async () => {
    const t = await B.text('[data-screen="home"]');
    if (!/Nguyễn Văn Kịch Bản/.test(t) || !/Đặt khám/.test(t)) throw new Error('thiếu nội dung: ' + t.slice(0, 200));
    return 'ok';
  });
  await step('thêm hồ sơ người nhà (API) rồi đổi hồ sơ ở thanh trên', async () => {
    const r = await PA.api(B, 'POST', '/api/patient/profiles', { relation: 'child', full_name: 'Nguyễn Bé Kịch Bản', dob: '2019-02-02', gender: 'female', confirm_guardian: true });
    if (r.status !== 200) throw new Error('thêm hồ sơ: ' + JSON.stringify(r));
    await PA.reload(B);
    if (!(await B.waitFor("document.querySelector('.pa-profilebar')", 10000))) throw new Error('không thấy thanh hồ sơ');
    await B.click('.pa-profilebar');
    await PA.clickText(B, 'Nguyễn Bé Kịch Bản', '.pa-sheet');
    const t = await B.text('.pa-profilebar');
    await shot('doi-ho-so');
    if (!/Nguyễn Bé Kịch Bản/.test(t)) throw new Error('chưa đổi hồ sơ: ' + t);
    return t;
  });
  await step('đăng xuất -> về màn hình đăng nhập', async () => {
    const r = await PA.api(B, 'POST', '/api/patient/auth/logout', {});
    if (r.status !== 200) throw new Error('đăng xuất: ' + JSON.stringify(r));
    await PA.reload(B);
    if (!(await B.waitFor("document.querySelector('.pa-login')", 10000))) throw new Error('không về màn hình đăng nhập');
    return 'ok';
  });
};
