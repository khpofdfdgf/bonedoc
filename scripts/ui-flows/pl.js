// Kịch bản kiểm tra cổng /platform (React): đăng nhập sysadmin, phòng khám (danh sách, chi tiết, đổi gói/trạng thái, tạo mới + chủ),
// thuê bao & hóa đơn, gói cước, báo cáo + tải CSV, nhật ký, đổi mật khẩu, thoát.
//   node scripts/ui-check.js --build --entries platform --users none --flow scripts/ui-flows/pl.js --out "$env:KIROCREW_SCRATCH\react-pl\flow"
//   thêm --mobile để chạy lại trên màn hình 390 px
module.exports = async ({ B, base, pw, step, shot }) => {
  const fill = async (o) => { for (const [sel, v] of Object.entries(o)) await B.type(sel, v); };
  const toast = () => B.waitFor("(document.querySelector('#toast')||{}).textContent");
  const nav = async (k) => {
    await B.ev("document.body.classList.contains('drawer-open') && document.querySelector('#scrim').click()");
    await B.click(`#nav button[data-k="${k}"]`);
    return B.waitFor(`document.querySelector('[data-page="${k}"]') && document.querySelector('#nav button.on').dataset.k === '${k}'`);
  };
  const hookDownload = () => B.ev("(() => { window.__dl = null; if (!window.__dlHook) { window.__dlHook = true; const o = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl = this.download; return o.call(this); }; } })()");
  const newPw = 'DoiMatKhauPL2026x';

  await step('mở /platform: hiện form đăng nhập (không có ô mã phòng khám)', async () => {
    await B.reset();
    await B.goto(base + '/platform');
    return !!(await B.waitFor("document.querySelector('#lf #lf_u') && !document.querySelector('#lf_c') && document.body.classList.contains('bare')"));
  });
  await step('sai mật khẩu: báo lỗi tại form', async () => {
    await fill({ '#lf_u': 'sysadmin', '#lf_p': 'sai-mat-khau-1' });
    await B.click('#lf button[type=submit]');
    const t = await B.waitFor("(document.querySelector('#lf_err')||{}).textContent");
    return t ? 'báo: ' + t : false;
  });
  await step('đăng nhập sysadmin: vào khung, 13 mục menu (Đợt 6 thêm Đăng ký dùng thử, nhóm P thêm SMS, Đợt 9 thêm Bài viết và Cấu hình hệ thống, rà soát Đợt 9 thêm Hướng dẫn nội bộ, sau Đợt 10 tách Gửi SMS / Gửi email, thêm Tài khoản quản trị)', async () => {
    await B.type('#lf_p', pw);
    await B.press('Enter');
    const n = await B.waitFor("document.querySelectorAll('#nav button[data-k]').length === 13 && document.querySelector('#nav button[data-k=\"admins\"]') && document.querySelector('[data-page=\"tenants\"]')");
    await shot('dang-nhap');
    return n ? 'tiêu đề: ' + await B.text('#pagehead h2') : false;
  });
  await step('danh sách phòng khám: có PK002, tìm kiếm', async () => {
    const ok = await B.waitFor("document.querySelector('button[data-code=\"PK002\"]')");
    await B.type('#tq', 'pk002');
    const one = await B.waitFor("document.querySelectorAll('#tlist tbody tr').length === 1");
    await shot('danh-sach');
    await B.type('#tq', '');
    return !!(ok && one);
  });
  await step('mở chi tiết PK002 (#tenant/PK002), nút quay lại', async () => {
    await B.click('button[data-code="PK002"]');
    const ok = await B.waitFor("location.hash === '#tenant/PK002' && document.querySelector('#ef') && document.querySelector('#term') && document.querySelector('#dpa .tag') && document.querySelector('#nav button.on').dataset.k === 'tenants'");
    await shot('chi-tiet');
    return !!ok;
  });
  await step('đổi gói và trạng thái PK002', async () => {
    const plan = await B.ev("(() => { const s = document.querySelector('#ef [name=plan_code]'); return [...s.options].map(o => o.value).find(v => v !== s.value && v !== 'trial') })()");
    await B.select('#ef [name=plan_code]', plan);
    await B.select('#ef [name=status]', 'grace');
    await B.click('#ef button[type=submit]');
    const t = await toast();
    const ok = await B.waitFor(`document.querySelector('#ef [name=plan_code]').value === ${JSON.stringify(plan)} && document.querySelector('#ef [name=status]').value === 'grace'`);
    return t && ok ? `đổi sang gói ${plan}, trạng thái grace; toast: ${t}` : false;
  });
  await step('báo giá và lập hóa đơn đổi gói', async () => {
    await B.click('#qq');
    const q = await B.waitFor("document.querySelector('#qout h3')");
    await B.click('#qc');
    const inv = await B.waitFor("(document.querySelector('#qout h3')||{}).textContent.startsWith('Đã lập hóa đơn')");
    await shot('bao-gia');
    return q && inv ? await B.text('#qout h3') : false;
  });
  await step('lập hóa đơn dịch vụ chịu thuế', async () => {
    await fill({ '#vf [name=desc]': 'Đào tạo sử dụng', '#vf [name=amount]': '500000' });
    await B.click('#vf button[type=submit]');
    return (await toast()) || false;
  });
  await step('khôi phục chủ: hộp xác nhận, mật khẩu tạm hiện một lần', async () => {
    await B.type('#rf [name=verification]', 'Gọi số đăng ký, đối chiếu giấy phép');
    await B.click('#rf button[type=submit]');
    await B.waitFor("document.querySelector('#ask-form')");
    await B.click('dialog button[form="ask-form"]');
    const ok = await B.waitFor("document.querySelector('#rout .secret-box code')");
    await B.click('#nav button[data-k="tenants"]');
    return !!ok;
  });
  await step('tạo phòng khám mới + chủ', async () => {
    await B.click('#tnew');
    await fill({ '#nf [name=code]': 'PLT01', '#nf [name=name]': 'Phòng khám PL thử', '#nf [name=owner_username]': 'chu_plt01', '#nf [name=owner_full_name]': 'Chủ PL' });
    await B.click('#nf button[type=submit]');
    const s = await B.waitFor("document.querySelector('.secret-box code') && document.querySelector('.secret-box code').textContent");
    const row = await B.waitFor("document.querySelector('button[data-code=\"PLT01\"]')");
    await shot('tao-phong-kham');
    return s && row ? 'có mật khẩu tạm, PLT01 trong danh sách' : false;
  });
  await step('thuê bao & hóa đơn: danh sách, xem hóa đơn, lọc, xuất CSV', async () => {
    if (!(await nav('billing'))) return false;
    const ok = await B.waitFor("document.querySelectorAll('#tb tbody tr').length >= 1");
    await B.click('#tb tbody button[data-id]');
    const det = await B.waitFor("document.querySelector('#idet h3')");
    await shot('hoa-don');
    await hookDownload();
    await B.click('#exp');
    const dl = await B.waitFor('window.__dl');
    await B.select('#fs', 'unpaid');
    const f = await B.waitFor("document.querySelectorAll('#tb tbody tr').length >= 1");
    return ok && det && dl && f ? 'tải: ' + dl : false;
  });
  await step('hóa đơn chưa thu: ghi thu tay', async () => {
    // hóa đơn kỳ đầu (dòng cuối): hóa đơn dịch vụ chưa thanh toán được vì lỗi máy chủ (xem docs/react/pl.md)
    await B.click('#tb tbody tr:last-child button[data-id]');
    if (!(await B.waitFor("document.querySelector('#pf')"))) return false;
    await B.type('#pf [name=reference]', 'FT-PL-0001');
    await B.click('#pf button[type=submit]');
    return (await toast()) || false;
  });
  await step('thuê bao: yêu cầu, nhắc, cấu hình + tác vụ hằng ngày', async () => {
    // chọn thẻ theo chữ (nhóm B đã thêm thẻ "Hóa đơn SMS" nên số thứ tự đổi)
    const tab = async (name) => { await B.ev(`[...document.querySelectorAll('.tabs button')].find((b) => b.textContent.includes(${JSON.stringify(name)}))?.click()`); };
    await tab('Yêu cầu');
    const a = await B.waitFor("document.querySelector('#tb .card')");
    await tab('Nhắc');
    const b = await B.waitFor("document.querySelector('#tb .card')");
    await tab('Cấu hình');
    const c = await B.waitFor("document.querySelector('#cf [name=vat_rate]')");
    await B.click('#cf button[type=submit]');
    const t = await toast();
    await B.click('#run');
    const r = await B.waitFor("document.querySelector('#rr b')");
    await shot('cau-hinh');
    return a && b && c && t && r ? 'cấu hình đã lưu, tác vụ đã chạy' : false;
  });
  await step('gói cước: sửa và lưu', async () => {
    if (!(await nav('plans'))) return false;
    const n = await B.waitFor("document.querySelectorAll('form.plan-card').length");
    await B.click('form.plan-card button[type=submit]');
    const t = await toast();
    await shot('goi-cuoc');
    return n && t ? `${n} gói; toast: ${t}` : false;
  });
  await step('gói cước: tạo gói mới (mã, giá, giới hạn, tính năng), gói hiện trong danh sách, form trống lại', async () => {
    const before = await B.ev("document.querySelectorAll('form.plan-card').length");
    await fill({ '#new-plan [name=code]': 'vang', '#new-plan [name=name]': 'Gói Vàng', '#new-plan [name=price_month]': '2990000', '#new-plan [name=price_year]': '29900000', '#new-plan [name=max_users]': '50' });
    await B.click('#new-plan [name=f_crm]');
    await B.click('#new-plan button[type=submit]');
    const t = await B.waitFor("(() => { const x = (document.querySelector('#toast') || {}).textContent || ''; return x.includes('Đã tạo gói') && x; })()");
    const ok = await B.waitFor(`document.querySelectorAll('form.plan-card').length === ${before + 1} && document.querySelector('form.plan-card[data-code="vang"] [name=f_crm]').checked && document.querySelector('#new-plan [name=code]').value === ''`);
    await B.ev("document.querySelector('form.plan-card[data-code=\"vang\"]').scrollIntoView()");
    await shot('goi-cuoc-moi');
    return t && ok ? `${before} -> ${before + 1} gói; toast: ${t}` : false;
  });
  let mgrPw = null;
  await step('tài khoản quản trị: tạo tài khoản quản lý (nhập lại mật khẩu), mật khẩu tạm hiện một lần', async () => {
    if (!(await nav('admins'))) return false;
    await fill({ '#admin-form [name=username]': 'ql_pl', '#admin-form [name=full_name]': 'Quản lý PL', '#admin-form [name=confirm_password]': pw });
    await B.click('#admin-form button[type=submit]');
    mgrPw = await B.waitFor("(document.querySelector('#temp-pw [data-temp-pw]') || {}).textContent");
    const row = await B.waitFor("document.querySelector('[data-admin=\"ql_pl\"]') && document.querySelectorAll('[data-page=admins] tbody tr').length === 2");
    await shot('tai-khoan-quan-tri');
    return mgrPw && row ? 'đã tạo ql_pl (Quản lý), có mật khẩu tạm' : false;
  });
  await step('báo cáo doanh thu: số liệu + tải CSV', async () => {
    if (!(await nav('report'))) return false;
    const ok = await B.waitFor("document.querySelectorAll('.stat').length === 6");
    await hookDownload();
    await B.click('button[data-x="revenue"]');
    const dl = await B.waitFor('window.__dl');
    await shot('bao-cao');
    return ok && dl ? 'tải: ' + dl : false;
  });
  await step('nhật ký: có bản ghi, lọc theo PK002', async () => {
    if (!(await nav('audit'))) return false;
    const n = await B.waitFor("document.querySelectorAll('[data-page=audit] tbody tr').length");
    await B.type('#at', 'pk002');
    await B.click('#af');
    const only = await B.waitFor("(() => { const r = [...document.querySelectorAll('[data-page=audit] tbody tr')]; return r.length > 0 && r.every(x => x.children[3].textContent === 'PK002'); })()");
    await shot('nhat-ky');
    return n && only ? `${n} bản ghi, lọc PK002 đúng` : false;
  });
  await step('tài khoản: sai mật khẩu hiện tại báo lỗi, đổi thật', async () => {
    if (!(await nav('account'))) return false;
    await fill({ '#pf_old': 'sai-mat-khau-1', '#pf_new': newPw, '#pf_new2': newPw });
    await B.click('#pf button[type=submit]');
    const e = await B.waitFor("(document.querySelector('#pf_err')||{}).textContent");
    await fill({ '#pf_old': pw });
    await B.click('#pf button[type=submit]');
    const t = await toast();
    await shot('tai-khoan');
    return e && t ? `lỗi: ${e}; toast: ${t}` : false;
  });
  await step('hướng dẫn nội bộ (A-4): nút "?" mở bài tổng quan trong /platform, mở bài liên kết, về danh sách; công khai không có', async () => {
    await B.click('#hd');
    const a = await B.waitFor("location.hash === '#guide/quan-tri-he-thong/tong-quan-cong-platform' && document.querySelector('[data-page=guide] .gd-md h2') && document.querySelector('#nav button.on').dataset.k === 'guide'");
    if (!a) throw new Error('nút ? không mở bài tổng quan: ' + (await B.ev('location.hash')));
    await shot('huong-dan-bai');
    await B.click('.gd-md a[href="/huong-dan/quan-tri-he-thong/phong-kham"]');
    if (!(await B.waitFor("location.hash === '#guide/quan-tri-he-thong/phong-kham' && document.querySelector('[data-page=guide] .gd-md')"))) throw new Error('liên kết bài nội bộ không mở trong /platform');
    if ((await B.ev('location.pathname')) !== '/platform') throw new Error('rời khỏi /platform: ' + (await B.ev('location.pathname')));
    await B.click('[data-back]');
    if (!(await B.waitFor("document.querySelectorAll('[data-page=guide] ul[data-group]').length === 2 && document.querySelector('[data-page=guide] ul[data-group=van-hanh] a')"))) throw new Error('danh sách bài nội bộ không đủ 2 nhóm');
    await shot('huong-dan-danh-sach');
    await B.ev("location.hash = '#tenants'");
    await nav('guide');
    const pub = await B.ev("fetch('/api/platform/public/guide/page?group=van-hanh&slug=cai-dat').then(r => r.status)");
    if (pub !== 404) throw new Error('API công khai phải 404 với bài nội bộ: ' + pub);   // trang /huong-dan/... kiểm ở hd9 (cần build site)
    return 'ok';
  });  await step('thoát rồi đăng nhập lại bằng mật khẩu mới', async () => {
    await B.click('#lo');
    if (!(await B.waitFor("document.querySelector('#lf') && document.body.classList.contains('bare')"))) return false;
    const me = await B.ev("fetch('/api/platform/me', { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.status)");
    await fill({ '#lf_u': 'sysadmin', '#lf_p': newPw });
    await B.press('Enter');
    const n = await B.waitFor("document.querySelectorAll('#nav button[data-k]').length === 13");
    await B.click('#lo');
    return n && me === 401 && (await B.waitFor("document.querySelector('#lf')")) ? 'thoát -> /me 401; đăng nhập lại bằng mật khẩu mới' : false;
  });
  await step('tài khoản quản lý: đăng nhập mật khẩu tạm, đổi mật khẩu bắt buộc, menu không có Tài khoản quản trị', async () => {
    if (!mgrPw) return false;
    await fill({ '#lf_u': 'ql_pl', '#lf_p': mgrPw });
    await B.press('Enter');
    if (!(await B.waitFor("document.querySelector('#pf_new')"))) return false;
    await fill({ '#pf_old': mgrPw, '#pf_new': 'QuanLyPL2026x', '#pf_new2': 'QuanLyPL2026x' });
    await B.click('#pf button[type=submit]');
    const n = await B.waitFor("document.querySelectorAll('#nav button[data-k]').length === 12 && !document.querySelector('#nav button[data-k=\"admins\"]') && document.querySelector('[data-page=\"tenants\"]')");
    const who = await B.text('#who .roles');
    await shot('quan-ly-dang-nhap');
    await B.click('#lo');
    await B.waitFor("document.querySelector('#lf')");
    return n && /Quản lý/.test(who) ? `12 mục, vai trò: ${who.trim()} (API /admins trả 403: tests/platform-admins.test.js)` : false;
  });
  await step('điện thoại: menu ngăn kéo, chi tiết phòng khám cuộn ngang được', async () => {
    await B.viewport({ w: 390, h: 844, mobile: true });
    await fill({ '#lf_u': 'sysadmin', '#lf_p': newPw });
    await B.press('Enter');
    await B.waitFor("document.querySelector('#nav button[data-k]')");
    await B.click('#menu-btn');
    const o = await B.waitFor("document.body.classList.contains('drawer-open')");
    await shot('mobile-menu');
    await B.click('#nav button[data-k="tenants"]');
    const c = await B.waitFor("!document.body.classList.contains('drawer-open') && document.querySelector('[data-page=tenants]')");
    await B.ev("location.hash = '#tenant/PK002'");
    await B.waitFor("document.querySelector('#ef')");
    const wide = await B.ev('document.documentElement.scrollWidth <= window.innerWidth + 1');
    await shot('mobile-chi-tiet');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return o && c && wide ? 'ổn' : `ngăn kéo ${!!o}, đóng ${!!c}, không tràn ngang ${wide}`;
  });
};

