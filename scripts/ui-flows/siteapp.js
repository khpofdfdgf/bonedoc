// Kịch bản nhóm APP (Đợt 6): /app bố cục rộng ở 1280 px (điều hướng trái, lưới trang chủ, hộp thoại giữa) + trang tải app /tai-app ở 390 và 1280 px.
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES -ErrorAction SilentlyContinue
//   node scripts/ui-check.js --build --entries site,patient,index --users none --flow scripts/ui-flows/siteapp.js --out "$env:KIROCREW_SCRATCH\siteapp"
// Bước thất bại: ném lỗi.
const PA = require('./_lib/patient');

const VIEWS = { '390': { w: 390, h: 844, mobile: true }, '1280': { w: 1280, h: 860, mobile: false } };

module.exports = async ({ B, base, step, shot }) => {
  const noOverflow = async () => {
    const o = await B.ev('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    if (o > 1) throw new Error('trang tràn ngang ' + o + 'px');
  };
  const rect = (sel) => B.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);

  // ---------- /app ở 1280 px ----------
  await B.viewport(VIEWS['1280']);
  await step('[1280px] /app: đăng nhập người bệnh, điều hướng cố định bên trái, nội dung rộng có giới hạn', async () => {
    await PA.login(B, base, '0909000600', { full_name: 'Lê Văn Máy Tính', dob: '1985-05-05', gender: 'male' });
    await B.goto(base + '/app#home');
    await B.waitFor("document.querySelector('[data-screen=\"home\"] .pa-hello')", 15000);
    await B.settle(3000);
    const nav = await rect('.pa-tabs'), main = await rect('.pa-main');
    if (!nav || nav.x !== 0 || nav.y !== 0 || nav.w < 200 || nav.w > 300) throw new Error('điều hướng không ở bên trái: ' + JSON.stringify(nav));
    if (Math.abs(nav.h - 860) > 2) throw new Error('điều hướng không cao hết màn hình: ' + JSON.stringify(nav));
    if (!main || main.w < 700 || main.w > 1200) throw new Error('nội dung: ' + JSON.stringify(main));
    if (main.x < nav.w - 1) throw new Error('nội dung đè lên điều hướng: ' + JSON.stringify({ nav, main }));
    const tabs = await B.ev("[...document.querySelectorAll('.pa-tab')].map((t) => t.getBoundingClientRect().x + ',' + Math.round(t.getBoundingClientRect().y)).join(' ')");
    const xs = new Set(tabs.split(' ').map((s) => s.split(',')[0]));
    if (xs.size !== 1) throw new Error('các mục điều hướng không xếp dọc: ' + tabs);
    await noOverflow();
    await shot('app-1280-trang-chu');
    return JSON.stringify({ nav: Math.round(nav.w), main: Math.round(main.w) });
  });
  await step('[1280px] /app: nút nhanh một hàng; bấm mục điều hướng chuyển màn hình', async () => {
    const q = await B.ev("(() => { const r = [...document.querySelectorAll('.pa-quick-btn')].map((b) => Math.round(b.getBoundingClientRect().y)); return { n: r.length, rows: new Set(r).size }; })()");
    if (q.n < 6 || q.rows !== 1) throw new Error('nút nhanh: ' + JSON.stringify(q));
    await PA.clickText(B, 'Hồ sơ', '.pa-tabs');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"records\"]')", 10000))) throw new Error('không mở được màn Hồ sơ');
    if (!(await B.ev("document.querySelector('.pa-tab.on')?.textContent.includes('Hồ sơ')"))) throw new Error('mục Hồ sơ chưa sáng');
    await shot('app-1280-ho-so');
    await B.goto(base + '/app#book');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"book\"]')", 10000))) throw new Error('không mở được màn Đặt khám');
    await B.settle(3000);
    const f = await B.ev("(() => { const f = document.querySelector('[data-screen=\"book\"] .pa-form, [data-screen=\"book\"] .pa-body > *'); return f ? Math.round(f.getBoundingClientRect().width) : 0; })()");
    if (f > 800) throw new Error('biểu mẫu kéo quá rộng: ' + f + 'px');
    await noOverflow();
    await shot('app-1280-dat-kham');
    return 'biểu mẫu ' + f + 'px';
  });
  await step('[1280px] /app: hộp chọn hồ sơ hiện ở giữa màn hình, không trượt từ dưới', async () => {
    const r = await PA.api(B, 'POST', '/api/patient/profiles', { relation: 'child', full_name: 'Lê Bé Máy Tính', dob: '2020-03-03', gender: 'male', confirm_guardian: true });
    if (r.status !== 200) throw new Error('thêm hồ sơ: ' + JSON.stringify(r));
    await PA.reload(B);
    await B.goto(base + '/app#home');
    if (!(await B.waitFor("document.querySelector('.pa-profilebar')", 15000))) throw new Error('không thấy thanh hồ sơ');
    await B.click('.pa-profilebar');
    if (!(await B.waitFor("document.querySelector('.pa-sheet')", 5000))) throw new Error('không mở hộp chọn');
    await B.settle(2000);
    const s = await rect('.pa-sheet');
    const mid = s.y + s.h / 2;
    if (Math.abs(mid - 430) > 150 || s.w > 600 || s.y < 20) throw new Error('hộp không ở giữa: ' + JSON.stringify(s));
    await shot('app-1280-hop-thoai');
    await PA.clickText(B, 'Lê Bé Máy Tính', '.pa-sheet');
    return JSON.stringify(s);
  });

  // ---------- /tai-app ----------
  for (const [vn, vp] of Object.entries(VIEWS)) {
    await B.viewport(vp);
    await step(`[${vn}px] /tai-app: có QR, hướng dẫn cài, nút Mở app, ghi chú cửa hàng`, async () => {
      await B.goto(base + '/tai-app');
      if (!(await B.waitFor("document.querySelector('main#sx-main h1')", 15000))) throw new Error('không dựng được /tai-app');
      if (!(await B.waitFor("(() => { const i = document.querySelector('.ga-qr img'); return !!i && i.complete && i.naturalWidth > 0; })()", 10000))) throw new Error('ảnh QR không tải được');
      const t = await B.text('main');
      for (const re of [/Cách cài app/, /Android/, /iPhone/, /Máy tính/, /Google Play và App Store: đang chuẩn bị/]) if (!re.test(t)) throw new Error('thiếu ' + re + ': ' + t.slice(0, 160));
      const href = await B.ev("[...document.querySelectorAll('main a.sx-btn')].map((a) => a.getAttribute('href')).join(' ')");
      if (!/(^| )\/app( |$)/.test(href)) throw new Error('thiếu nút mở /app: ' + href);
      if (await B.exists('a[href*="play.google.com"], a[href*="apps.apple.com"]')) throw new Error('có nút cửa hàng giả');
      const img = await rect('.ga-qr img');
      if (img.w < 150) throw new Error('QR quá nhỏ: ' + img.w);
      await noOverflow();
      await shot(`tai-app-${vn}`);
      return 'ok';
    });
    await step(`[${vn}px] /tai-app: đổi hướng dẫn theo thiết bị (iPhone nhắc iOS 16.4)`, async () => {
      await PA.clickText(B, 'iPhone', '[role=tablist]');
      const t = await B.text('#ga-panel');
      if (!/Safari/.test(t) || !/Thêm vào MH chính/.test(t) || !/16\.4/.test(t)) throw new Error('hướng dẫn iPhone: ' + t.slice(0, 200));
      await shot(`tai-app-iphone-${vn}`);
      await PA.clickText(B, 'Android', '[role=tablist]');
      if (!/Chrome/.test(await B.text('#ga-panel'))) throw new Error('hướng dẫn Android');
      return 'ok';
    });
    await step(`[${vn}px] /tai-app?pk=PK001 hiện tên phòng khám; mã sai thì không`, async () => {
      await B.goto(base + '/tai-app?pk=PK001');
      if (!(await B.waitFor("document.querySelector('.ga-hero-text b')", 10000))) throw new Error('không thấy tên phòng khám: ' + (await B.text('.ga-hero')).slice(0, 200));
      const name = await B.text('.ga-hero-text b');
      const qr = await B.ev("document.querySelector('.ga-qr img').getAttribute('src')");
      if (!/pk=PK001/.test(qr)) throw new Error('QR thiếu pk: ' + qr);
      await B.waitFor("(() => { const i = document.querySelector('.ga-qr img'); return !!i && i.complete && i.naturalWidth > 0; })()", 10000);
      await shot(`tai-app-pk-${vn}`);
      await B.goto(base + '/tai-app?pk=KHONGCO');
      await B.waitFor("document.querySelector('main#sx-main h1')", 10000);
      await B.settle(3000);
      if (await B.exists('.ga-hero-text b')) throw new Error('mã sai vẫn hiện tên');
      return name;
    });
  }
};
