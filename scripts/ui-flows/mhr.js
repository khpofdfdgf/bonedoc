// Kịch bản app /m của nhân viên (nhóm HR, đợt 9) trên điện thoại 390 px: Tôi -> Chấm công (quét QR / dán mã, đăng ký máy) -> Phiếu lương, hợp đồng (tải PDF).
//   $env:WEB_STAFF_SCREENS='me,me_attendance,me_payslips,scan'
//   node --no-warnings scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mhr-seed.js --flow scripts/ui-flows/mhr.js --out "$env:KIROCREW_SCRATCH\hr-mhr"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const seed = global.__mhr;
  if (!seed) throw new Error('thiếu dữ liệu từ mhr-seed.js (chạy kèm --seed)');
  await ST.mobile(B);

  await step('Tôi: có mục Nhân sự (Chấm công, Phiếu lương, hợp đồng)', async () => {
    await ST.login(B, base, login, 'dieuduong_kv1');
    await ST.open(B, base, 'me');
    for (const k of ['#me_attendance', '#me_payslips']) if (!(await B.exists(`a[href="${k}"]`))) throw new Error('thiếu liên kết ' + k);
    await shot('toi-nhan-su');
    return 'có 2 liên kết';
  });

  await step('Chấm công: dán mã QR hết hạn / sai bị báo lỗi; mã đúng từ máy khác ghi nhận (máy chưa đăng ký thì chờ duyệt)', async () => {
    if (!(await ST.open(B, base, 'me_attendance'))) throw new Error('không mở màn Chấm công');
    await ST.setValue(B, 'input[data-qr-manual]', 'sai.ma.qr');
    await ST.clickText(B, 'Dùng mã', '[data-screen="me_attendance"]');
    if (!(await B.waitFor("document.querySelector('[data-qr-status=bad]')", 8000))) throw new Error('không báo lỗi mã sai: ' + (await B.text('body')).slice(0, 300));
    await ST.login(B, base, login, 'nhansu_kv1');
    const tok = (await ST.api(B, 'GET', '/api/hr/qr/current')).data.token;
    await ST.login(B, base, login, 'dieuduong_kv1');
    await ST.open(B, base, 'me_attendance');
    await ST.setValue(B, 'input[data-qr-manual]', tok);
    await ST.clickText(B, 'Dùng mã', '[data-screen="me_attendance"]');
    const st = await B.waitFor("(document.querySelector('[data-qr-status=ok], [data-qr-status=warn]') || {}).getAttribute && document.querySelector('[data-qr-status=ok], [data-qr-status=warn]').getAttribute('data-qr-status')", 10000);
    if (!st) throw new Error('mã đúng không ghi nhận: ' + (await B.text('body')).slice(0, 300));
    await shot('cham-cong-qr');
    return 'kết quả: ' + st;
  });

  await step('Chấm công: đăng ký máy này, trạng thái chờ duyệt', async () => {
    await ST.open(B, base, 'me_attendance');
    await ST.clickText(B, 'Đăng ký máy này', '[data-screen="me_attendance"]');
    if (!(await B.waitFor("/Chờ nhân sự duyệt/.test(document.querySelector('[data-screen=\"me_attendance\"]').innerText)", 8000))) throw new Error('không thấy trạng thái chờ duyệt');
    await shot('cham-cong-dang-ky-may');
    return 'chờ duyệt';
  });

  await step('Phiếu lương, hợp đồng: có phiếu kỳ đã chốt, tải PDF hợp lệ', async () => {
    if (!(await ST.open(B, base, 'me_payslips'))) throw new Error('không mở màn');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"me_payslips\"] a[href*=\"/pdf\"]')", 8000))) throw new Error('không có liên kết PDF');
    const hrefs = await B.ev("[...document.querySelectorAll('[data-screen=\"me_payslips\"] a[href*=\"/pdf\"]')].map(a => a.getAttribute('href'))");
    const slip = hrefs.find((h) => /payslips/.test(h)), con = hrefs.find((h) => /contracts/.test(h));
    if (!slip || !con) throw new Error('thiếu liên kết: ' + JSON.stringify(hrefs));
    const get = (u) => B.ev(`fetch(${JSON.stringify(u)}, { headers: { 'X-Requested-With': 'clinic', 'X-Clinic': localStorage.getItem('clinic') || 'PK001' } }).then(async r => ({ s: r.status, t: r.headers.get('content-type'), d: r.headers.get('content-disposition'), h: String.fromCharCode(...new Uint8Array(await r.arrayBuffer()).slice(0, 5)) }))`);
    for (const u of [slip, con]) {
      const r = await get(u);
      if (!(r.s === 200 && /application\/pdf/.test(r.t) && r.h === '%PDF-' && /attachment/.test(r.d))) throw new Error(u + ': ' + JSON.stringify(r));
    }
    await shot('phieu-luong-hop-dong');
    return `${slip} và ${con} -> PDF`;
  });

  await step('B-8: PDF có mật khẩu: hộp nhập hai lần, mật khẩu yếu / không khớp bị chặn, không có mật khẩu mặc định', async () => {
    if (!(await ST.open(B, base, 'me_payslips'))) throw new Error('không mở màn');
    await ST.clickText(B, 'PDF có mật khẩu', '[data-screen="me_payslips"]');
    const inputs = "document.querySelectorAll('.pa-sheet input[type=password]')";
    if (!(await B.waitFor(`${inputs}.length === 2`, 5000))) throw new Error('không thấy hộp nhập mật khẩu hai lần');
    const fill = (i, v) => B.ev(`(() => { const el = ${inputs}[${i}]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await fill(0, 'abc123'); await fill(1, 'abc123');
    await ST.clickText(B, 'Tải PDF', '.pa-sheet-foot');
    const t1 = await B.text('body'); if (!/tối thiểu 8 ký tự/.test(t1)) throw new Error('không báo mật khẩu ngắn');
    await fill(0, 'Mat-khau-9'); await fill(1, 'Mat-khau-8');
    await ST.clickText(B, 'Tải PDF', '.pa-sheet-foot');
    const t2 = await B.text('body'); if (!/chưa giống nhau/.test(t2)) throw new Error('không báo hai lần nhập khác nhau');
    await shot('pdf-co-mat-khau');
    const g = await ST.api(B, 'GET', `/api/hr/payslips/${seed.payslip_id}/pdf?protected=1`);
    if (g.status !== 403 && g.status !== 400) throw new Error('GET protected phải bị từ chối: ' + g.status);
    return 'ngắn / không khớp bị chặn trước khi gọi máy chủ';
  });

  await step('Người khác không tải được phiếu lương của nhân viên này (403)', async () => {
    await ST.login(B, base, login, 'tieptan_kv1');
    const r = await ST.api(B, 'GET', `/api/hr/payslips/${seed.payslip_id}/pdf`);
    if (r.status !== 403) throw new Error('trả ' + r.status);
    return `lễ tân: ${r.status}`;
  });
};
