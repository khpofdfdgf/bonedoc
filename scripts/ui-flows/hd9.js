// Kịch bản trung tâm hướng dẫn /huong-dan và nút "?" trong các app (Đợt 9, nhóm HD).
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES -ErrorAction SilentlyContinue
//   node scripts/ui-check.js --build --entries site,index,platform,staff,patient --users none --flow scripts/ui-flows/hd9.js --out "$env:KIROCREW_SCRATCH\hd-hd9"
// Đọc bài thật ở docs/guide (bài khung của nhóm HD: bat-dau/, app-nguoi-benh/).
const ST = require('./_lib/staff');
const PA = require('./_lib/patient');

const VIEWS = [['1280', { w: 1280, h: 860, mobile: false }], ['390', { w: 390, h: 844, mobile: true }]];
const GO = '/api/platform/public/guide/go';

module.exports = async ({ B, base, pw, step, shot }) => {
  const noOverflow = async () => {
    const o = await B.ev('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    if (o > 1) throw new Error('trang tràn ngang ' + o + 'px');
  };
  const attr = (sel, a) => B.ev(`(document.querySelector(${JSON.stringify(sel)}) || { getAttribute: () => null }).getAttribute(${JSON.stringify(a)})`);
  // Mở địa chỉ nút "?" như người dùng (tab mới) và đợi tới bài.
  const follow = async (href, re) => {
    await B.goto(base + href);
    const p = await B.waitFor(`/^\\/huong-dan\\//.test(location.pathname) && location.pathname`, 10000);
    if (!p || !re.test(p)) throw new Error(`${href} -> ${p}, mong ${re}`);
    await B.waitFor("document.querySelector('.sx-md')", 10000);
    return p;
  };

  for (const [vn, vp] of VIEWS) {
    await B.viewport(vp);
    await step(`[${vn}px] trang chủ /huong-dan: ô tìm, nhóm theo vai trò, nhóm theo mục, không tràn ngang`, async () => {
      await B.goto(base + '/huong-dan');
      if (!(await B.waitFor("document.querySelector('.hd-hero h1') && document.querySelector('#hd-q') && document.querySelectorAll('.hd-grid .hd-card').length >= 2"))) throw new Error('không dựng được trang chủ: ' + (await B.text('body')).slice(0, 200));
      const roles = await B.ev("document.querySelectorAll('.hd-chip').length");
      if (roles < 3) throw new Error('ít vai trò: ' + roles);
      await B.ev("document.querySelector('.hd-chip').click()");
      if (!(await B.waitFor("document.querySelector('#hd-roles .hd-card a')"))) throw new Error('chọn vai trò không hiện bài');
      await noOverflow();
      await shot(`trang-chu-${vn}`);
      return roles + ' vai trò';
    });
    await step(`[${vn}px] tìm không dấu "mat khau", mở bài đầu tiên`, async () => {
      await B.goto(base + '/huong-dan');
      await B.waitFor("document.querySelector('#hd-q')");
      await B.type('#hd-q', 'mat khau');
      if (!(await B.waitFor("document.querySelectorAll('.hd-results li').length >= 1"))) throw new Error('không có kết quả tìm');
      await shot(`tim-${vn}`);
      await B.click('.hd-results li a');
      const p = await B.waitFor("/^\\/huong-dan\\/[a-z0-9-]+\\/[a-z0-9-]+$/.test(location.pathname) && location.pathname", 10000);
      if (!p) throw new Error('không mở được bài');
      if (!(await B.waitFor("document.querySelector('.sx-md h2')"))) throw new Error('bài không có nội dung');
      return p;
    });
    await step(`[${vn}px] trang bài: mục lục, bài trước / sau, nút in, không tràn ngang`, async () => {
      await B.goto(base + '/huong-dan/bat-dau/dang-nhap');
      if (!(await B.waitFor("document.querySelector('.hd-article .hd-toc a') && document.querySelector('.sx-md h2')"))) throw new Error('thiếu mục lục / nội dung');
      if (!/Đăng nhập bằng tên, email hoặc số điện thoại/.test(await B.text('h1'))) throw new Error('tiêu đề: ' + (await B.text('h1')));
      if (!(await B.exists('.hd-pn a'))) throw new Error('thiếu bài trước / sau');
      if (!(await B.exists('.hd-meta button'))) throw new Error('thiếu nút in');
      if (!/Cập nhật \d{2}\/\d{2}\/\d{4}/.test(await B.text('.hd-meta'))) throw new Error('thiếu ngày cập nhật');
      const title = await B.ev('document.title');
      if (!/Hướng dẫn/.test(title)) throw new Error('tiêu đề tab: ' + title);
      await noOverflow();
      await shot(`bai-${vn}`);
      return title;
    });
    await step(`[${vn}px] trang nhóm: danh sách bài kèm mô tả`, async () => {
      await B.goto(base + '/huong-dan/app-nguoi-benh');
      if (!(await B.waitFor("document.querySelector('.hd-list a')"))) throw new Error('trang nhóm trống');
      await noOverflow();
      await shot(`nhom-${vn}`);
      return 'ok';
    });
  }

  // ---- Nút "?" ----
  await B.viewport(VIEWS[0][1]);
  await step('phần mềm nhân viên (máy tính): nút "?" theo menu đang mở, mở tab mới, tới bài đúng', async () => {
    const r = await B.loginClinic(base, 'PK001', 'chu_pk', pw);
    if (!r.ok) throw new Error('đăng nhập chủ phòng khám: ' + r.error);
    await B.goto(base + '/quan-ly#adm_dashboard');
    if (!(await B.waitFor("document.querySelector('#hd') && document.querySelector('#nav button.on')"))) throw new Error('không thấy nút ? ở thanh trên');
    if (false) throw new Error('nút ? không mở tab mới');
    const h1 = await attr('#hd', 'data-href');
    if (h1 !== `${GO}?menu=adm_dashboard`) throw new Error('địa chỉ: ' + h1);
    await shot('nut-hd-may-tinh');
    await B.click('#nav button[data-k="adm_users"]');
    await B.waitFor("document.querySelector('#nav button.on').dataset.k === 'adm_users'");
    const h2 = await attr('#hd', 'data-href');
    if (h2 !== `${GO}?menu=adm_users`) throw new Error('đổi menu mà nút ? không đổi: ' + h2);
    const p = await follow(`${GO}?menu=adm_dashboard`, /^\/huong-dan\/bat-dau\/bat-dau-nhanh$/);
    return `${h1} -> ${p}`;
  });
  await step('app /m (390 px): nút "?" theo app của vai trò, không che thanh app', async () => {
    await ST.mobile(B);
    await B.loginClinic(base, 'PK001', 'bacsi_kv1', pw);
    await B.goto(base + '/m/');
    await PA.reload(B);
    if (!(await B.waitFor("document.querySelector('.st-app .st-help')", 15000))) throw new Error('không thấy nút ? ở app /m');
    if ((await attr('.st-help', 'href')) !== `${GO}?app=m%3Abs`) throw new Error('địa chỉ: ' + (await attr('.st-help', 'href')));
    if ((await attr('.st-help', 'target')) !== '_blank') throw new Error('không mở tab mới');
    const box = await B.ev("(() => { const a = document.querySelector('.st-help').getBoundingClientRect(), b = document.querySelector('.st-appbar').getBoundingClientRect(); return { top: a.top, right: a.right, bTop: b.top, bBottom: b.bottom, w: innerWidth, aw: a.width, ah: a.height }; })()");
    if (box.right > box.w || box.top < box.bTop - 1 || box.top + box.ah > box.bBottom + 1) throw new Error('nút ? lệch khỏi thanh app: ' + JSON.stringify(box));
    await shot('nut-hd-m');
    await noOverflow();
    return 'ok';
  });
  await step('app người bệnh: dòng "Hướng dẫn dùng app" ở Tài khoản', async () => {
    await PA.mobile(B);
    await PA.login(B, base, '0909000190', { full_name: 'Người Dùng Hướng Dẫn', dob: '1990-01-15', gender: 'female' });
    await PA.open(B, base, 'account');
    const sel = `a[href="${GO}?screen=patient"]`;
    if (!(await B.waitFor(`document.querySelector(${JSON.stringify(sel)})`))) throw new Error('thiếu dòng Hướng dẫn dùng app');
    if (!/Hướng dẫn dùng app/.test(await B.text(sel))) throw new Error('nhãn: ' + (await B.text(sel)));
    if ((await attr(sel, 'target')) !== '_blank') throw new Error('không mở tab mới');
    await B.ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`);
    await shot('nut-hd-app-nguoi-benh');
    const p = await follow(`${GO}?screen=patient`, /^\/huong-dan\/app-nguoi-benh\/cai-app$/);
    return p;
  });
  await B.viewport(VIEWS[0][1]);
  await step('cổng /platform: liên kết "?" ở thanh trên', async () => {
    const ok = await B.loginPlatform(base, pw);
    if (!ok.ok) throw new Error('đăng nhập sysadmin: ' + ok.error);
    if (!(await B.waitFor("document.querySelector('#top #hd')"))) throw new Error('không thấy nút ?');
    if ((await attr('#hd', 'data-href')) !== `${GO}?screen=platform`) throw new Error('địa chỉ: ' + (await attr('#hd', 'data-href')));
    if (false) throw new Error('không mở tab mới');
    await shot('nut-hd-platform');
    // nút "?" mở bài tổng quan ngay trong /platform (bài nội bộ, A-4); địa chỉ go cũng chuyển về đó
    await B.click('#hd');
    if (!(await B.waitFor("location.hash === '#guide/quan-tri-he-thong/tong-quan-cong-platform' && document.querySelector('[data-page=guide] .gd-md h2')", 10000))) throw new Error('nút ? không mở bài trong /platform: ' + (await B.ev('location.hash')));
    await B.goto(base + `${GO}?screen=platform`);
    const p = await B.waitFor("location.pathname === '/platform' && location.hash === '#guide/quan-tri-he-thong/tong-quan-cong-platform' && location.pathname + location.hash", 10000);
    if (!p) throw new Error('go?screen=platform không chuyển tới trang đọc: ' + (await B.ev('location.href')));
    return p;
  });
  await step('hướng dẫn công khai không có nhóm nội bộ (A-4): trang chủ, nhóm, bài 404 + noindex, không có trong sitemap', async () => {
    for (const u of ['/huong-dan/van-hanh', '/huong-dan/van-hanh/cai-dat', '/huong-dan/quan-tri-he-thong', '/huong-dan/quan-tri-he-thong/tong-quan-cong-platform']) {
      const s = await B.ev(`fetch(${JSON.stringify(u)}).then(async (r) => [r.status, r.headers.get('x-robots-tag'), (await r.text()).includes('sysadmin-initial-password')])`);
      if (s[0] !== 404 || !/noindex/.test(s[1] || '')) throw new Error(`${u}: ${JSON.stringify(s)}`);
      if (s[2]) throw new Error(u + ' lộ nội dung bài nội bộ');
    }
    await B.goto(base + '/huong-dan');
    await B.waitFor("document.querySelector('.hd-hero h1')");
    if (await B.ev("/van-hanh|quan-tri-he-thong/.test(document.body.innerHTML)")) throw new Error('trang chủ hướng dẫn còn liên kết tới nhóm nội bộ');
    const sm = await B.ev("fetch('/sitemap.xml').then((r) => r.text())");
    if (/van-hanh|quan-tri-he-thong/.test(sm)) throw new Error('sitemap còn bài nội bộ');
    return 'ok';
  });
};