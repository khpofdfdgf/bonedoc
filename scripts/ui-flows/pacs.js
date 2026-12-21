// Kịch bản CS (chia sẻ liên phòng khám): bệnh nhân bật chia sẻ trên app (390 px, OTP xác nhận lại) -> bác sĩ PK002 thấy khung "Từ phòng khám khác"
// ở màn hình khám, nhập dị ứng/thuốc vào bệnh án -> bệnh nhân thấy nhật ký "ai đã xem" -> bác sĩ xin xem hồ sơ đầy đủ, bệnh nhân duyệt trên thẻ trang chủ
// -> bệnh nhân rút đồng ý. Dữ liệu: scripts/ui-flows/pacs-seed.js
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/pacs-seed.js --flow scripts/ui-flows/pacs.js --out "$env:KIROCREW_SCRATCH\w3-CS\flow"
// Bước thất bại: ném lỗi.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const out = path.resolve(process.argv[process.argv.indexOf('--out') + 1]);
  const seed = JSON.parse(fs.readFileSync(path.join(out, 'cs-seed.json'), 'utf8'));
  const PHONE = '0909000700';
  const staff = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK002' },
    body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const clickStaff = async (sel, text) => {
    const ok = await B.ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.includes(${JSON.stringify(text)}) && !e.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy nút "${text}"`);
    await sleep(400);
  };
  const waitText = async (sel, re, ms = 12000) => {
    const ok = await B.waitFor(`new RegExp(${JSON.stringify(re.source)}).test((document.querySelector(${JSON.stringify(sel)}) || {}).innerText || '')`, ms);
    if (!ok) throw new Error(`Không thấy "${re}" trong ${sel}: ` + ((await B.text(sel).catch(() => '')) || '').slice(0, 300));
  };

  // Đăng nhập nhân viên xóa mọi cookie của trình duyệt: giữ lại cookie phiên bệnh nhân (pt) và gắn lại sau đó.
  let pt = null;
  const savePt = async () => { const r = await B.cdp('Network.getCookies', { urls: [base] }); pt = ((r.result ?? r).cookies || []).find((c) => c.name === 'pt') || pt; };
  const staffLogin = async () => {
    await savePt();
    await login('bacsi_pk2', 'PK002');
    if (pt) await B.cdp('Network.setCookie', { name: 'pt', value: pt.value, url: base, httpOnly: true, sameSite: 'Strict' });
  };

  await PA.mobile(B);
  let profileId;
  await step('bệnh nhân đăng nhập app, liên kết hồ sơ ở PK001 và PK002', async () => {
    await PA.login(B, base, PHONE, { full_name: seed.name, dob: '1985-05-05', gender: 'female' });
    const me = await PA.api(B, 'GET', '/api/patient/me');
    profileId = me.data.self_profile_id;
    await savePt();
    const db = new DatabaseSync(path.join(out, 'data', 'platform.db'));
    db.exec('PRAGMA busy_timeout = 5000');
    const ins = db.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?, 'staff', 'M1')");
    ins.run(profileId, 'PK001', seed.pk001.patient_id, 'BN-CS-PK1'); ins.run(profileId, 'PK002', seed.pk002.patient_id, 'BN-CS-PK2');
    db.close();
    return 'hồ sơ #' + profileId;
  });

  await step('màn hình Chia sẻ: mặc định tắt', async () => {
    await PA.open(B, base, 'sharing');
    await waitText('[data-screen="sharing"]', /Đang tắt/);
    const t = await B.text('[data-screen="sharing"]');
    if (!/Mặc định không chia sẻ gì/.test(t) || !/Phòng khám Mẫu 2/.test(t)) throw new Error('thiếu nội dung: ' + t.slice(0, 300));
    await shot('sharing-tat');
    return 'ok';
  });

  await step('bật chia sẻ: đọc văn bản, đồng ý, OTP xác nhận lại', async () => {
    await B.click('[data-screen="sharing"] input[role=switch]');
    if (!(await B.waitFor("document.querySelector('.pa-sheet .cs-text')", 8000))) throw new Error('không mở bảng văn bản đồng ý');
    await shot('sharing-van-ban');
    const draft = await B.text('.pa-sheet');
    if (!/Bản nháp/.test(draft) || !/Phiên bản/.test(draft)) throw new Error('thiếu nhãn phiên bản/bản nháp');
    await B.click('.pa-sheet .pa-check input[type=checkbox]');
    await PA.clickText(B, 'Bật chia sẻ', '.pa-sheet');
    const code = await B.waitFor("document.querySelector('[data-dev-code]')?.dataset.devCode", 10000);
    if (!code) throw new Error('không hiện hộp OTP xác nhận lại');
    await shot('sharing-otp');
    await B.type('.pa-otp', code);
    await waitText('[data-screen="sharing"]', /Đang bật/, 15000);
    await shot('sharing-bat');
    return 'đã bật';
  });

  await step('bác sĩ PK002 mở màn hình khám: có khung "Từ phòng khám khác" với dị ứng và thuốc từ PK001', async () => {
    await PA.mobile(B, false);
    await staffLogin();
    await B.ev("location.hash = '#clin_exam'");
    await B.waitFor("document.querySelector('[data-page=\"clin_exam\"]')");
    await clickStaff('[data-page="clin_exam"] button', seed.name);
    if (!(await B.waitFor("document.querySelector('[data-ext-summary]')", 15000))) throw new Error('không thấy khung "Từ phòng khám khác"');
    await waitText('[data-ext-summary]', /Penicillin/);
    const t = await B.text('[data-ext-summary]');
    if (!/Từ phòng khám khác/.test(t) || !/Simvastatin/.test(t) || !/Hen phế quản/.test(t)) throw new Error('thiếu nội dung: ' + t.slice(0, 400));
    await shot('bac-si-khung-ngoai');
    return t.slice(0, 120).replace(/\s+/g, ' ');
  });

  await step('nhập dị ứng và thuốc vào bệnh án', async () => {
    await B.ev(`(() => { for (const c of document.querySelectorAll('[data-ext-summary] input[type=checkbox]')) c.click(); })()`);
    await clickStaff('[data-ext-summary] button', 'Nhập vào bệnh án');
    const ok = await B.waitFor(`(() => { const t = document.body.innerText; return /Thuốc ngoài đã nhập/.test((document.querySelector('[data-ext-summary]') || {}).innerText || '') ; })()`, 15000);
    if (!ok) throw new Error('chưa thấy thuốc ngoài đã nhập: ' + (await B.text('[data-ext-summary]')).slice(0, 300));
    const al = await staff('GET', `/api/pa-share/patients/${seed.pk002.patient_id}/external-meds`);
    if (al.status !== 200 || al.data.length !== 1) throw new Error('external-meds: ' + JSON.stringify(al));
    await shot('bac-si-da-nhap');
    return 'ok';
  });

  await step('bệnh nhân thấy "Ai đã xem hồ sơ của tôi" và thông báo gộp', async () => {
    await PA.mobile(B);
    await PA.open(B, base, 'access_log');
    await waitText('[data-screen="access_log"]', /Phòng khám Mẫu 2/);
    const t = await B.text('[data-screen="access_log"]');
    if (!/BS\. Phòng khám 2/.test(t) || !/Theo đồng ý/.test(t)) throw new Error('nhật ký thiếu thông tin: ' + t.slice(0, 400));
    if (/Penicillin|Simvastatin/.test(t)) throw new Error('nhật ký không được chứa nội dung sức khỏe');
    await shot('nhat-ky');
    const n = await PA.api(B, 'GET', '/api/patient/notifications');
    const views = n.data.items.filter((x) => x.kind === 'share_view');
    if (views.length !== 1) throw new Error('thông báo xem phải gộp thành 1, có ' + views.length);
    return t.slice(0, 100).replace(/\s+/g, ' ');
  });

  await step('bác sĩ xin xem hồ sơ đầy đủ; bệnh nhân thấy thẻ ở trang chủ và duyệt', async () => {
    await staffLogin();
    const rq = await staff('POST', `/api/pa-share/visits/${seed.pk002.visit_id}/request`, { scope: 'full', reason: 'Đau ngực, cần xem các lần khám trước' });
    if (rq.status !== 200) throw new Error('gửi yêu cầu: ' + JSON.stringify(rq));
    await PA.mobile(B);
    await PA.open(B, base, 'home');
    if (!(await B.waitFor("document.querySelector('[data-card=\"share_pending\"] .pa-card')", 12000))) throw new Error('không thấy thẻ share_pending');
    await shot('the-cho-duyet');
    await B.click('[data-card="share_pending"] .pa-card');
    await waitText('[data-screen="share_requests"]', /Đang chờ bạn/);
    await shot('share-requests');
    await PA.clickText(B, 'Cho phép xem', '[data-screen="share_requests"]');
    await PA.clickText(B, 'Cho phép xem', '.pa-sheet');
    await waitText('[data-screen="share_requests"]', /Đã cho phép/);
    await staffLogin();
    const rec = await staff('GET', `/api/pa-share/requests/${rq.data.request_id}/record`);
    if (rec.status !== 200 || !rec.data.sources?.length) throw new Error('xem hồ sơ đầy đủ: ' + JSON.stringify(rec).slice(0, 300));
    return 'ok';
  });

  await step('bệnh nhân rút đồng ý (không cần OTP); bác sĩ không còn thấy tóm tắt', async () => {
    await PA.mobile(B);
    await PA.open(B, base, 'sharing');
    await waitText('[data-screen="sharing"]', /Đang bật/);
    await B.click('[data-screen="sharing"] input[role=switch]');
    await PA.clickText(B, 'Rút đồng ý', '.pa-sheet');
    await waitText('[data-screen="sharing"]', /Đang tắt/);
    if (await B.exists('[data-dev-code]')) throw new Error('rút đồng ý không được hỏi OTP');
    await shot('sharing-rut');
    await staffLogin();
    const ex = await staff('GET', `/api/pa-share/visits/${seed.pk002.visit_id}/external`);
    if (ex.data.consent !== false) throw new Error('vẫn còn đồng ý: ' + JSON.stringify(ex.data).slice(0, 200));
    return 'ok';
  });
};
