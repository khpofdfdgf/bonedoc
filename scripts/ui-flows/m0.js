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
  // Đợt 5: đối tác có app theo loại + vị trí (apps.js)
  await step('đối tác CĐHA (tiếp nhận) mở /m: app Ca chụp; màn Tôi ghi loại + vị trí', async () => {
    await ST.login(B, base, login, 'doitac_cdha');
    const bar = await B.text('.st-appbar');
    if (!/Ca chụp/.test(bar)) throw new Error('thanh app: ' + bar);
    await ST.open(B, base, 'me');
    const t = await B.text('[data-screen="me"]');
    if (!/bản đầy đủ/i.test(t) || !/Tiếp nhận/.test(t)) throw new Error('nội dung: ' + t.slice(0, 200));
    return bar;
  });
  await step('bác sĩ đọc phim của đối tác: app Đọc phim mặc định, có thêm app Ca chụp', async () => {
    await ST.login(B, base, login, 'bsdoc_cdha');
    const bar = await B.text('.st-appbar');
    if (!/Đọc phim/.test(bar)) throw new Error('thanh app: ' + bar);
    if (!(await B.exists('.pa-tabs a[href="#dp_work"]'))) throw new Error('thiếu tab Chờ đọc');
    await B.click('.st-appbar');
    const sheet = await B.text('.pa-sheet, [role="dialog"]');
    if (!/Ca chụp/.test(sheet)) throw new Error('bảng chọn app: ' + sheet.slice(0, 200));
    return bar;
  });
  await step('đối tác mua thuốc và vận chuyển: đúng app', async () => {
    const out = [];
    for (const [u, label] of [['doitac_nhathuoc', 'Mua thuốc'], ['doitac_vanchuyen', 'Giao hàng'], ['giaohang_kv1', 'Giao hàng']]) {
      await ST.login(B, base, login, u);
      const bar = await B.text('.st-appbar');
      if (!bar.includes(label)) throw new Error(`${u}: thanh app ${bar}`);
      out.push(u + '=' + label);
    }
    return out.join(', ');
  });
  // Đợt 6: bố cục máy tính của app người bệnh (patient.css, chỉ body.pa:not(.staff)) không áp vào app nhân viên
  await step('máy tính 1280 px: app nhân viên giữ thanh tab ở đáy, không nhận bố cục máy tính của app người bệnh', async () => {
    await B.viewport({ w: 1280, h: 860, mobile: false });
    await ST.login(B, base, login, 'bacsi_kv1');
    const r = await B.ev("(() => { const t = document.querySelector('.pa-tabs'); if (!t) return null; const b = t.getBoundingClientRect(); return { staff: document.body.classList.contains('staff'), dir: getComputedStyle(t).flexDirection, top: Math.round(b.top), bottom: Math.round(b.bottom), h: innerHeight }; })()");
    if (!r || !r.staff) throw new Error('không thấy app nhân viên: ' + JSON.stringify(r));
    if (r.dir === 'column' || r.bottom < r.h - 2 || r.top < r.h / 2) throw new Error('thanh tab bị đổi bố cục: ' + JSON.stringify(r));
    await shot('nhan-vien-1280');
    await ST.mobile(B);
    return JSON.stringify(r);
  });
};
