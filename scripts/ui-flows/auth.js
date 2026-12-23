// Kịch bản kiểm tra khung React: đăng nhập (sai/đúng), đổi mật khẩu, 2FA, thu gọn menu, ngăn kéo trên điện thoại, thoát.
//   node scripts/ui-check.js --build --users none --flow scripts/ui-flows/auth.js
module.exports = async ({ B, base, pw, step, shot }) => {
  const fill = async (o) => { for (const [sel, v] of Object.entries(o)) await B.type(sel, v); };

  await step('mở trang: hiện form đăng nhập', async () => {
    await B.reset();
    await B.goto(base + '/quan-ly');
    return !!(await B.waitFor("document.querySelector('#lf #lf_c') && document.body.classList.contains('bare')"));
  });
  await step('sai mật khẩu: báo lỗi tại form', async () => {
    await fill({ '#lf_c': 'PK001', '#lf_u': 'tieptan_kv1', '#lf_p': 'sai-mat-khau-1' });
    await B.click('#lf button[type=submit]');
    const t = await B.waitFor("(document.querySelector('#lf_err')||{}).textContent");
    return t ? 'báo: ' + t : false;
  });
  await step('đúng mật khẩu: vào khung, có menu', async () => {
    await B.type('#lf_p', pw);
    await B.press('Enter');
    const n = await B.waitFor("document.querySelectorAll('#nav button[data-k]').length");
    await shot('sau-dang-nhap');
    return n ? `${n} mục menu, tiêu đề: ${await B.text('#pagehead h2')}` : false;
  });
  await step('đổi trang bằng menu', async () => {
    await B.click('#nav button[data-k="appointments"]');
    return (await B.waitFor("location.hash === '#appointments' && (document.querySelector('#pagehead h2')||{}).textContent")) || false;
  });
  await step('mở đổi mật khẩu: có 5 luật, bỏ chọn menu', async () => {
    await B.click('#pw');
    const n = await B.waitFor("document.querySelectorAll('#pf_rules li').length === 5 && !document.querySelector('#nav button.on') && document.querySelector('#pagehead').childElementCount === 0");
    await B.type('#pf_new', 'abc');
    const ok = await B.waitFor("document.querySelectorAll('#pf_rules li.ok').length >= 1");
    await shot('doi-mat-khau');
    await B.click('#pf_cancel');
    return !!(n && ok && (await B.waitFor("!document.querySelector('#pf') && document.querySelector('#nav button.on')")));
  });
  await step('mật khẩu mới chưa khớp: báo đúng ô nhập lại', async () => {
    await B.click('#pw');
    await fill({ '#pf_old': pw, '#pf_new': 'MatKhauMoi2026', '#pf_new2': 'MatKhauKhac2026' });
    await B.click('#pf button[type=submit]');
    const t = await B.waitFor("document.querySelector('#pf_new2.invalid') && document.querySelector('#pf_err').textContent");
    await B.click('#pf_cancel');
    return t || false;
  });
  await step('mở bảo mật 2FA: có mã QR và khóa', async () => {
    await B.click('#sec');
    const ok = await B.waitFor("document.querySelector('.qr svg') && document.querySelector('code.secret').textContent.length > 10");
    await shot('bat-2fa');
    await B.click('#tf_back');
    return !!ok;
  });
  await step('thu gọn / mở rộng menu (máy tính)', async () => {
    await B.click('#menu-btn');
    const c = await B.waitFor("document.body.classList.contains('collapsed')");
    await B.click('#menu-btn');
    const e = await B.waitFor("!document.body.classList.contains('collapsed')");
    return !!(c && e);
  });
  await step('điện thoại: menu thành ngăn kéo, bấm nền mờ để đóng', async () => {
    await B.viewport({ w: 390, h: 844, mobile: true });
    await B.waitFor("matchMedia('(max-width: 899px)').matches && document.querySelector('#menu-btn').title === 'Mở menu'");
    await B.click('#menu-btn');
    const o = await B.waitFor("document.body.classList.contains('drawer-open')");
    await shot('ngan-keo-dien-thoai');
    await B.click('#scrim');
    const c = await B.waitFor("!document.body.classList.contains('drawer-open')");
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return !!(o && c);
  });
  await step('đổi mật khẩu thật rồi đăng nhập lại bằng mật khẩu mới', async () => {
    const npw = 'DoiMatKhau2026x';
    await B.click('#pw');
    await fill({ '#pf_old': pw, '#pf_new': npw, '#pf_new2': npw });
    await B.click('#pf button[type=submit]');
    const t = await B.waitFor("(document.querySelector('#toast')||{}).textContent");
    await B.click('#lo');
    if (!(await B.waitFor("document.querySelector('#lf')"))) return false;
    await fill({ '#lf_u': 'tieptan_kv1', '#lf_p': npw });
    await B.press('Enter');
    const n = await B.waitFor("document.querySelectorAll('#nav button[data-k]').length");
    return n ? 'toast: ' + t : false;
  });
  await step('thoát: về form đăng nhập, phiên bị xóa', async () => {
    await B.click('#lo');
    const ok = await B.waitFor("document.querySelector('#lf') && document.body.classList.contains('bare')");
    const me = await B.ev("fetch('/api/me', { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.status)");
    return ok && me === 401 ? 'GET /api/me -> 401' : false;
  });
};
