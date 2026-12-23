// Kịch bản DK: bệnh nhân đặt khám trên app (390 px) -> tiếp tân check-in (id_checked) -> app thấy số thứ tự; PWA không lỗi console.
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/padk-seed.js --flow scripts/ui-flows/padk.js --out "$env:KIROCREW_SCRATCH\w3-DK\flow"
// Bước thất bại: ném lỗi.
const PA = require('./_lib/patient');

// Tiếp tân đăng nhập bằng Node (không đụng phiên trình duyệt của bệnh nhân)
async function staff(base, user, pw) {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
  const r = await call('POST', '/api/auth/login?clinic=PK001', { username: user, password: pw });
  if (r.status !== 200) throw new Error('đăng nhập ' + user + ': ' + JSON.stringify(r.data));
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}

module.exports = async ({ B, base, pw, step, shot }) => {
  const PHONE = '0909000211';
  let code, display;
  await PA.mobile(B);

  await step('đăng nhập app, vào Đặt khám: danh bạ có phòng khám', async () => {
    await PA.login(B, base, PHONE, { full_name: 'Nguyễn Văn Kịch Bản', dob: '1990-05-01', gender: 'male' });
    await PA.open(B, base, 'book');
    if (!(await B.waitFor("document.querySelectorAll('[data-screen=\"book\"] .pa-list a[href^=\"#book_clinic\"]').length > 0", 15000))) throw new Error('không thấy phòng khám nào');
    await shot('book');
    return (await B.text('[data-screen="book"]')).slice(0, 120);
  });

  await step('đặt khám: chi nhánh -> hôm nay -> giờ trống (mặc định không chọn bác sĩ: phòng khám xếp) -> đồng ý -> xác nhận -> có QR và mã lịch', async () => {
    await B.ev("document.querySelector('[data-screen=\"book\"] a[href^=\"#book_clinic?code=PK001\"]').click()");
    if (!(await B.waitFor("document.querySelector('.dk-days .pa-chip')", 15000))) throw new Error('không hiện danh sách ngày: ' + (await B.text('[data-screen="book_clinic"]')).slice(0, 200));
    if (await B.exists('.dk-doc')) throw new Error('mặc định không cho chọn bác sĩ nhưng vẫn hiện danh sách bác sĩ');
    // chi nhánh Khu vực 1 (bác sĩ Khu vực 1 có lịch làm việc cả ngày; tiếp tân Khu vực 1 check-in ở bước sau)
    const brSel = '[data-screen="book_clinic"] select[aria-label="Chi nhánh"]';
    if (await B.exists(brSel)) await B.select(brSel, '1');
    await B.ev("document.querySelector('.dk-days .pa-chip').click()");
    if (!(await B.waitFor("document.querySelectorAll('.dk-slots .pa-chip').length > 0", 15000))) { await shot('khong-gio'); const dbg = await B.ev("(async () => { const a = [...document.querySelectorAll('.dk-doc')].map(x => x.getAttribute('aria-selected')); const c = [...document.querySelectorAll('.dk-days .pa-chip')].map(x => x.getAttribute('aria-selected')); return JSON.stringify({ a, c: c.slice(0, 3), t: document.querySelector('[data-screen=book_clinic]').innerText.slice(-400) }); })()"); throw new Error('không có giờ trống hôm nay: ' + dbg); }
    await B.ev("document.querySelector('.dk-slots .pa-chip').click()");
    await B.type('textarea', 'Đau khớp gối khi leo cầu thang');
    await shot('chon-gio');
    await B.ev("document.querySelector('.pa-check input[type=checkbox]').click()");
    await PA.clickText(B, 'Xác nhận đặt lịch');
    if (!(await B.waitFor("document.querySelector('.dk-ok .dk-code') && document.querySelector('.dk-ok svg')", 15000))) throw new Error('chưa thấy màn hình thành công: ' + (await B.text('[data-screen="book_clinic"]')).slice(0, 300));
    code = (await B.text('.dk-code')).trim();
    await shot('thanh-cong');
    if (!/^[A-Z0-9]{6,10}$/.test(code)) throw new Error('mã lịch lạ: ' + code);
    return code;
  });

  await step('lịch hẹn của tôi: có lịch vừa đặt; chi tiết có QR và nút hủy', async () => {
    await PA.open(B, base, 'appointments');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"appointments\"] a.pa-item')", 15000))) throw new Error('danh sách lịch trống');
    await shot('lich-hen');
    await PA.open(B, base, 'appointment', { tenant: 'PK001', code });
    if (!(await B.waitFor("document.querySelector('[data-screen=\"appointment\"] .dk-qr svg')", 15000))) throw new Error('không có QR: ' + (await B.text('[data-screen="appointment"]')).slice(0, 200));
    const t = await B.text('[data-screen="appointment"]');
    if (!/Hủy lịch hẹn/.test(t) || !/Thêm vào lịch/.test(t)) throw new Error('thiếu nút: ' + t.slice(0, 300));
    await shot('chi-tiet');
    return 'ok';
  });

  await step('tiếp tân check-in lịch app (có id_checked) -> app_link báo kết quả', async () => {
    const tt = await staff(base, 'tieptan_kv1', pw);
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const list = await tt.get('/api/reception/appointments?date=' + today);
    const a = (list.data || []).find((x) => x.code === code);
    if (!a) throw new Error('tiếp tân không thấy lịch ' + code + ' (' + list.status + ')');
    if (a.source !== 'app') throw new Error('nguồn lịch phải là app: ' + a.source);
    const p = await tt.post('/api/reception/patients', { full_name: 'Nguyễn Văn Kịch Bản', dob: '1990-05-01', gender: 'male', phone: '0911000211', consent: true });
    if (p.status !== 200) throw new Error('tạo hồ sơ: ' + JSON.stringify(p.data));
    const r = await tt.post(`/api/reception/appointments/${a.id}/checkin`, { patient_id: p.data.id, id_checked: true });
    if (r.status !== 200) throw new Error('check-in: ' + JSON.stringify(r.data));
    display = r.data.display_no;
    if (!r.data.app_link || r.data.app_link.linked !== true) throw new Error('chưa liên kết: ' + JSON.stringify(r.data.app_link));
    return `số ${display}, ${r.data.app_link.message}`;
  });

  await step('app thấy số thứ tự: màn hình queue và thẻ trang chủ', async () => {
    await PA.open(B, base, 'queue');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"queue\"] .dk-queue-no')", 15000))) throw new Error('không thấy số thứ tự: ' + (await B.text('[data-screen="queue"]')).slice(0, 300));
    const t = await B.text('[data-screen="queue"] .dk-queue-no');
    if (!t.includes(String(display))) throw new Error(`số ${display} không có trong: ${t}`);
    await shot('so-thu-tu');
    await PA.open(B, base, 'home');
    if (!(await B.waitFor("document.querySelector('[data-card=\"queue_now\"] .dk-card-no')", 15000))) throw new Error('thẻ queue_now không hiện');
    await shot('trang-chu');
    return t.slice(0, 80);
  });

  await step('PWA: manifest, service worker đăng ký (phạm vi /app), không lưu đệm /api, không lỗi console', async () => {
    const m = await PA.api(B, 'GET', '/app.webmanifest');
    if (m.status !== 200 || m.data.start_url !== '/app' || m.data.scope !== '/app' || m.data.display !== 'standalone') throw new Error('manifest: ' + JSON.stringify(m));
    if (!(await B.ev("!!document.querySelector('link[rel=manifest]')"))) throw new Error('thiếu thẻ manifest');
    await PA.open(B, base, 'home');
    const sw = await B.waitFor("navigator.serviceWorker.getRegistration('/app').then(r => r && r.active ? r.scope : null)", 20000);
    if (!sw || !/\/app$/.test(sw)) throw new Error('service worker chưa hoạt động: ' + sw);
    await PA.open(B, base, 'appointments');   // tải thêm yêu cầu /api khi đã có service worker
    const keys = await B.ev("caches.keys().then(async ks => { const out = []; for (const k of ks) { const c = await caches.open(k); out.push(...(await c.keys()).map(r => new URL(r.url).pathname)); } return out; })");
    if ((keys || []).some((p) => p.startsWith('/api/'))) throw new Error('đã lưu đệm /api: ' + keys.join(','));
    const ic = await B.ev("Promise.all(['/app-icon-192.png','/app-icon-512.png','/app-icon-maskable-512.png','/app-offline.html'].map(u => fetch(u).then(r => r.status + ':' + r.headers.get('content-type'))))");
    if (!ic.every((x) => /^200:/.test(x))) throw new Error('thiếu tệp PWA: ' + ic.join(' '));
    return `scope ${sw}; đệm: ${(keys || []).length} tệp`;
  });
};
