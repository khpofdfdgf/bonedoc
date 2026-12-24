// Phiên đăng nhập: đăng nhập máy tính bằng mã QR (màn hình đăng nhập + điện thoại xác nhận), danh sách phiên, đăng xuất thiết bị khác,
// cảnh báo thiết bị mới, Quản trị > Tài khoản (số phiên, đăng xuất mọi thiết bị), cổng /platform > Tài khoản & 2FA.
//   node scripts/ui-check.js --build --entries index,platform,staff --users none --flow scripts/ui-flows/phien.js --out "$env:KIROCREW_SCRATCH\auth-flow-phien"
const ST = require('./_lib/staff');

const UA_PHONE = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
const UA_PC2 = 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0';
// Máy khách riêng (node) với User-Agent và cookie riêng: đóng vai điện thoại thật / máy tính khác.
function agent(base, ua, clinic = 'PK001') {
  const jar = {};
  const call = async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': clinic, 'User-Agent': ua, ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    return { status: res.status, data: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
  return { call, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}

module.exports = async ({ B, base, pw, step, shot, login }) => {
  const must = (c, msg) => { if (!c) throw new Error(msg); };
  const phone = agent(base, UA_PHONE);
  let token = '';

  await step('trang đăng nhập máy tính: bấm "Đăng nhập bằng mã QR", hiện mã QR và đếm ngược', async () => {
    await B.reset();
    await B.goto(base + '/quan-ly');
    must(await B.waitFor("document.querySelector('#lf #lf_c') && document.querySelector('#qrl_start')"), 'không thấy nút đăng nhập bằng mã QR');
    // ghi lại mã trong QR (máy chủ trả payload) để "điện thoại" ở bước sau quét
    await B.ev("(() => { if (window.__hooked) return; window.__hooked = true; const f = window.fetch; window.fetch = async (...a) => { const r = await f(...a); try { if (String(a[0]).includes('/api/auth/qr/start')) r.clone().json().then((d) => { window.__qr = d.payload; }); } catch {} return r; }; })()");
    await B.type('#lf_c', '');
    await B.click('#qrl_start');
    must(await B.waitFor("document.querySelector('#qrl_err')"), 'chưa nhập mã phòng khám mà vẫn tạo mã');
    await B.type('#lf_c', 'PK001');
    await B.click('#qrl_retry');
    must(await B.waitFor("document.querySelector('#qrl_box .qr svg') && window.__qr"), 'không hiện QR: ' + (await B.text('#qrl')));
    token = String(await B.ev('window.__qr')).split(':').slice(2).join(':');
    must(token.length > 30, 'mã trong QR quá ngắn');
    const t = await B.text('#qrl_status');
    must(/Đang chờ quét/.test(t), 'trạng thái: ' + t);
    await shot('qr-may-tinh');
    return t;
  });

  await step('điện thoại (đã đăng nhập) xác nhận: máy tính tự vào phần mềm', async () => {
    const l = await phone.post('/api/auth/login', { username: 'tieptan_kv1', password: pw });
    must(l.status === 200, 'điện thoại đăng nhập: ' + JSON.stringify(l.data));
    const i = await phone.post('/api/auth/qr/inspect', { token });
    must(i.status === 200 && /Chrome/.test(i.data.device), 'inspect: ' + JSON.stringify(i.data));
    must(await B.waitFor("/Đã quét/.test((document.querySelector('#qrl_status')||{}).textContent||'')", 8000), 'máy tính không báo đã quét');
    must((await phone.post('/api/auth/qr/approve', { token })).status === 200, 'approve lỗi');
    const n = await B.waitFor("document.querySelectorAll('#nav button[data-k]').length", 12000);
    must(n, 'máy tính không vào được sau khi duyệt: ' + (await B.text('#qrl')));
    const me = await B.ev("fetch('/api/me', { headers: { 'X-Clinic': 'PK001' } }).then((r) => r.json())");
    must(me.user.username === 'tieptan_kv1', 'sai tài khoản: ' + me.user.username);
    return `${n} mục menu, vào bằng ${me.user.username}`;
  });

  await step('Phiên đăng nhập: thấy máy này và điện thoại, cảnh báo thiết bị mới', async () => {
    await B.click('#ses');
    must(await B.waitFor("document.querySelectorAll('#sessions tbody tr').length >= 2", 8000), 'không thấy danh sách phiên');
    const rows = await B.ev("[...document.querySelectorAll('#sessions tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))");
    must(rows.some((r) => /Thiết bị này/.test(r) && /Mã QR/.test(r)), 'không đánh dấu máy này: ' + rows.join(' | '));
    must(rows.some((r) => /Chrome trên Android/.test(r)), 'không thấy điện thoại: ' + rows.join(' | '));
    must(!(await B.text('#sessions')).includes('127.0.0.1'), 'lộ IP đầy đủ');
    must(await B.exists('#login-alerts [data-alert]'), 'thiếu cảnh báo đăng nhập từ thiết bị mới');
    await shot('phien-dang-nhap');
    await B.click('#login-alerts [data-a="seen"]');
    must(await B.waitFor("!document.querySelector('#login-alerts') && !document.querySelector('#login-alert-banner')", 6000), 'cảnh báo chưa mất sau khi xem');
    return rows.length + ' phiên';
  });

  await step('"Đăng xuất mọi thiết bị khác": điện thoại bị đăng xuất, máy này giữ nguyên', async () => {
    await B.click('#revoke-others');
    must(await B.waitFor("document.querySelector('#ask-form')"), 'không hỏi xác nhận');
    await B.click('button[form="ask-form"]');
    must(await B.waitFor("document.querySelectorAll('#sessions [data-f=\"ip\"]').length === 1", 8000), 'danh sách chưa còn 1 phiên: ' + (await B.text('#main')).slice(0, 600));
    must((await phone.get('/api/me')).status === 401, 'điện thoại vẫn còn phiên');
    must(await B.exists('#nav button[data-k]'), 'máy này bị đăng xuất');
    return 'còn 1 phiên';
  });

  await step('điện thoại: màn Quét mã đăng nhập máy tính, xem máy xin vào và xác nhận', async () => {
    await ST.mobile(B);
    // một "máy tính khác" xin mã
    const pc2 = agent(base, UA_PC2);
    const s = await pc2.post('/api/auth/qr/start', {});
    must(s.status === 200, 'start: ' + JSON.stringify(s.data));
    const ok = await ST.open(B, base, 'me_qrlogin');
    must(ok, 'không mở màn quét');
    await B.type('.qr-scanner form input', s.data.payload);
    await B.press('Enter');
    must(await B.waitFor("document.querySelector('[data-qr-confirm]')", 8000), 'không hiện màn xác nhận: ' + (await B.text('[data-screen="me_qrlogin"]')));
    const t = await B.text('[data-qr-confirm]');
    must(/Firefox trên Linux/.test(t) && /\*/.test(t), 'thiếu thông tin máy: ' + t);
    await shot('dien-thoai-xac-nhan');
    await B.click('[data-a="approve"]');
    must(await B.waitFor("document.querySelector('[data-qr-done]')", 8000), 'không báo đã xác nhận');
    const p = await pc2.post('/api/auth/qr/poll', { id: s.data.id });
    must(p.data.status === 'approved', 'máy tính 2 chưa nhận: ' + JSON.stringify(p.data));
    must((await pc2.post('/api/auth/qr/poll', { id: s.data.id })).data.status === 'expired', 'mã dùng được hai lần');
    await ST.open(B, base, 'me_sessions');
    must(await B.waitFor("document.querySelectorAll('[data-screen=\"me_sessions\"] .pa-item').length >= 2", 8000), 'điện thoại không thấy danh sách phiên');
    await shot('dien-thoai-phien');
    return 'máy tính 2 vào được, mã dùng một lần';
  });

  await step('Quản trị > Tài khoản: số phiên đang mở và "Đăng xuất mọi thiết bị"', async () => {
    await B.viewport({ w: 1366, h: 860, mobile: false });
    await login('admin_kv1');
    await B.goto(base + '/quan-ly#adm_users');
    must(await B.waitFor("document.querySelector('tr[data-user=\"tieptan_kv1\"] [data-f=\"sessions\"]')", 12000), 'không thấy số phiên');
    const before = await B.text('tr[data-user="tieptan_kv1"] [data-f="sessions"]');
    must(/^[1-9]/.test(before), 'tieptan_kv1 phải có phiên: ' + before);
    await shot('quan-tri-tai-khoan');
    await B.click('tr[data-user="tieptan_kv1"] [data-a="logout-all"]');
    must(await B.waitFor("document.querySelector('#ask-form')"), 'không hỏi xác nhận');
    await B.click('button[form="ask-form"]');
    must(await B.waitFor("/^0 /.test((document.querySelector('tr[data-user=\"tieptan_kv1\"] [data-f=\"sessions\"]')||{}).textContent||'')", 8000), 'số phiên chưa về 0');
    return before + ' -> 0';
  });

  await step('Quản trị > An ninh: cài đặt cảnh báo đăng nhập và mã QR', async () => {
    await B.goto(base + '/quan-ly#adm_security');
    must(await B.waitFor("document.querySelector('#login-settings #ls-alert') && document.querySelector('#login-settings #ls-qr')", 12000), 'không thấy cài đặt');
    must(await B.ev("document.querySelector('#ls-alert').checked && document.querySelector('#ls-qr').checked"), 'mặc định phải bật');
    await shot('cai-dat-dang-nhap');
    return 'mặc định bật';
  });

  await step('cổng /platform: Tài khoản & 2FA có Phiên đăng nhập, Tài khoản quản trị có số phiên', async () => {
    await B.reset();
    await B.goto(base + '/platform');
    must(await B.waitFor("document.querySelector('#lf #lf_u')"), 'không thấy đăng nhập');
    await B.type('#lf_u', 'sysadmin'); await B.type('#lf_p', pw); await B.press('Enter');
    must(await B.waitFor("document.querySelector('#nav button[data-k=\"account\"]')", 12000), 'không vào được cổng');
    await B.click('#nav button[data-k="account"]');
    must(await B.waitFor("document.querySelector('#sessions tbody tr')", 8000), 'không thấy phiên');
    must(/Thiết bị này/.test(await B.text('#sessions')), 'không đánh dấu thiết bị này');
    await shot('nen-tang-phien');
    await B.click('#nav button[data-k="admins"]');
    must(await B.waitFor("document.querySelector('[data-page=\"admins\"] [data-f=\"sessions\"]')", 8000), 'thiếu cột Phiên đang mở');
    return 'ok';
  });
};
