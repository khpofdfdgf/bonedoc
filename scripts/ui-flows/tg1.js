// Kịch bản TG1 (AB-19): khung "Từ phòng khám khác" ở màn hình khám của bác sĩ, kiểm ở 390 px: không tràn ngang trang, không phần tử nào vượt khung nhìn.
// Bệnh nhân bật chia sẻ (cùng bước với pacs.js), bác sĩ PK002 mở lượt khám ở 390 px, nhập thuốc ngoài vào bệnh án, xem lại khung.
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/tg1-seed.js --flow scripts/ui-flows/tg1.js --out "$env:KIROCREW_SCRATCH\tg-tg1"
// Bước thất bại: ném lỗi.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const out = path.resolve(process.argv[process.argv.indexOf('--out') + 1]);
  const seed = JSON.parse(fs.readFileSync(path.join(out, 'cs-seed.json'), 'utf8'));
  const PHONE = '0909000701';
  const clickStaff = async (sel, text) => {
    const ok = await B.ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.includes(${JSON.stringify(text)}) && !e.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy nút "${text}"`);
    await sleep(400);
  };
  const waitText = async (sel, re, ms = 12000) => {
    const ok = await B.waitFor(`new RegExp(${JSON.stringify(re.source)}).test((document.querySelector(${JSON.stringify(sel)}) || {}).innerText || '')`, ms);
    if (!ok) throw new Error(`Không thấy "${re}" trong ${sel}: ` + ((await B.text(sel).catch(() => '')) || '').slice(0, 300));
  };
  // Mọi phần tử nhìn thấy có mép phải vượt khung nhìn (hoặc trang cuộn ngang) -> danh sách lỗi
  const overflow = (scope) => B.ev(`(() => {
    const vw = document.documentElement.clientWidth, bad = [];
    const de = document.documentElement;
    if (de.scrollWidth > vw + 1) bad.push('trang cuộn ngang: scrollWidth ' + de.scrollWidth + ' > ' + vw);
    const root = document.querySelector(${JSON.stringify(scope)});
    if (!root) return ['không thấy ' + ${JSON.stringify(scope)}];
    if (root.scrollWidth > root.clientWidth + 1) bad.push('khung cuộn ngang: ' + root.scrollWidth + ' > ' + root.clientWidth);
    for (const el of root.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height && (r.right > vw + 1 || r.left < -1)) bad.push((el.tagName + '.' + String(el.className).slice(0, 30) + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + '] ' + (el.textContent || '').trim().slice(0, 24)));
      if (bad.length > 8) break;
    }
    return bad;
  })()`);

  let pt = null;
  const savePt = async () => { const r = await B.cdp('Network.getCookies', { urls: [base] }); pt = ((r.result ?? r).cookies || []).find((c) => c.name === 'pt') || pt; };

  await PA.mobile(B);
  await step('bệnh nhân đăng nhập app, liên kết hồ sơ ở PK001 và PK002, bật chia sẻ', async () => {
    await PA.login(B, base, PHONE, { full_name: seed.name, dob: '1985-05-05', gender: 'female' });
    const me = await PA.api(B, 'GET', '/api/patient/me');
    const profileId = me.data.self_profile_id;
    await savePt();
    const db = new DatabaseSync(path.join(out, 'data', 'platform.db'));
    db.exec('PRAGMA busy_timeout = 5000');
    const ins = db.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?, 'staff', 'M1')");
    ins.run(profileId, 'PK001', seed.pk001.patient_id, 'BN-CS-PK1'); ins.run(profileId, 'PK002', seed.pk002.patient_id, 'BN-CS-PK2');
    db.close();
    await PA.open(B, base, 'sharing');
    await waitText('[data-screen="sharing"]', /Đang tắt/);
    await B.click('[data-screen="sharing"] input[role=switch]');
    if (!(await B.waitFor("document.querySelector('.pa-sheet .cs-text')", 8000))) throw new Error('không mở bảng văn bản đồng ý');
    await B.click('.pa-sheet .pa-check input[type=checkbox]');
    await PA.clickText(B, 'Bật chia sẻ', '.pa-sheet');
    const code = await B.waitFor("document.querySelector('[data-dev-code]')?.dataset.devCode", 10000);
    if (!code) throw new Error('không hiện hộp OTP xác nhận lại');
    await B.type('.pa-otp', code);
    await waitText('[data-screen="sharing"]', /Đang bật/, 15000);
    return 'hồ sơ #' + profileId;
  });

  await step('bác sĩ PK002 ở 390 px: khung "Từ phòng khám khác" không tràn ngang', async () => {
    await login('bacsi_pk2', 'PK002');
    if (pt) await B.cdp('Network.setCookie', { name: 'pt', value: pt.value, url: base, httpOnly: true, sameSite: 'Strict' });
    await PA.mobile(B);
    await B.ev("location.hash = '#clin_exam'");
    await B.waitFor("document.querySelector('[data-page=\"clin_exam\"]')");
    await clickStaff('[data-page="clin_exam"] button', seed.name);
    if (!(await B.waitFor("document.querySelector('[data-ext-summary]')", 15000))) throw new Error('không thấy khung "Từ phòng khám khác"');
    await waitText('[data-ext-summary]', /Penicillin/);
    await B.ev("document.querySelector('[data-ext-summary]').scrollIntoView({ block: 'start' })");
    await sleep(300);
    await shot('tg1-khung-390');
    const bad = await overflow('[data-ext-summary]');
    if (bad.length) throw new Error('khung tràn ở 390 px: ' + bad.join(' | '));
    const w = await B.ev('window.innerWidth');
    return `innerWidth ${w}, không tràn`;
  });

  await step('sau khi nhập dị ứng + thuốc vào bệnh án, khung vẫn không tràn', async () => {
    await B.ev(`(() => { for (const c of document.querySelectorAll('[data-ext-summary] input[type=checkbox]')) c.click(); })()`);
    await clickStaff('[data-ext-summary] button', 'Nhập vào bệnh án');
    if (!(await B.waitFor(`/Thuốc ngoài đã nhập/.test((document.querySelector('[data-ext-summary]') || {}).innerText || '')`, 15000))) throw new Error('chưa thấy thuốc ngoài đã nhập');
    await B.ev("document.querySelector('[data-ext-summary]').scrollIntoView({ block: 'start' })");
    await sleep(300);
    await shot('tg1-da-nhap-390');
    const bad = await overflow('[data-ext-summary]');
    if (bad.length) throw new Error('khung tràn sau khi nhập: ' + bad.join(' | '));
    return 'ok';
  });
};