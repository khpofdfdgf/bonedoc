// Kịch bản lõi app nhân viên trên điện thoại (/m): đăng nhập -> đúng app theo vai trò -> đổi app (tài khoản nhiều vai trò) -> màn hình Tôi.
//   node scripts/ui-check.js --build --entries staff,index --users none --flow scripts/ui-flows/m0.js --out "$env:KIROCREW_SCRATCH\m0"
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login }) => {
  await ST.mobile(B);
  await step('bác sĩ mở /m: vào app Bác sĩ, có thanh tab', async () => {
    await ST.login(B, base, login, 'bacsi_kv1');
    const t = await B.text('.st-appbar');
    if (!/Bác sĩ/.test(t)) throw new Error('thanh app: ' + t);
    if (!(await B.exists('.pa-tabs a[href="#bs_queue"]'))) throw new Error('thiếu tab Hàng chờ');
    await shot('bac-si');
    return t;
  });
  await step('màn hình Tôi: thông tin tài khoản, đăng xuất', async () => {
    await ST.open(B, base, 'me');
    const t = await B.text('[data-screen="me"]');
    if (!/Đăng xuất/.test(t) || !/BS\. Khu vực 1/.test(t)) throw new Error('nội dung: ' + t.slice(0, 200));
    await shot('toi');
    return 'ok';
  });
  await step('chủ phòng khám: app Quản lý', async () => {
    await ST.login(B, base, login, 'chu_pk');
    const t = await B.text('.st-appbar');
    if (!/Quản lý/.test(t)) throw new Error('thanh app: ' + t);
    return t;
  });
  await step('đối tác mở /m: không có app, có liên kết bản đầy đủ', async () => {
    await ST.login(B, base, login, 'doitac_cdha');
    await ST.open(B, base, 'me');
    const t = await B.text('[data-screen="me"]');
    if (!/bản đầy đủ/i.test(t)) throw new Error('nội dung: ' + t.slice(0, 200));
    return 'ok';
  });
};
