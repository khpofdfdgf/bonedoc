// Kịch bản app bệnh nhân, màn hình điện thoại 390 px (nhóm TH): bệnh nhân có đơn thuốc -> thấy thuốc hôm nay -> đặt nhắc ->
// đánh dấu đã uống -> tải lịch .ics (+ thuốc tự khai).
//   node scripts/ui-check.js --build --entries patient,index --users none --seed scripts/ui-flows/pathuoc-seed.js --flow scripts/ui-flows/pathuoc.js --out "$env:KIROCREW_SCRATCH\w3-TH\flow"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot }) => {
  const th = global.__th;
  if (!th) throw new Error('thiếu dữ liệu từ pathuoc-seed.js (chạy kèm --seed)');
  await PA.mobile(B);
  await step('đăng nhập app bằng tài khoản đã liên kết hồ sơ có đơn thuốc', async () => PA.login(B, base, th.phone));
  await step('tab Thuốc: có thuốc từ đơn, lời nhắc an toàn, chưa có liều hôm nay', async () => {
    await PA.open(B, base, 'meds');
    if (!(await B.waitFor("document.querySelectorAll('[data-screen=\"meds\"] .pa-item').length >= 2", 15000))) throw new Error('không thấy thuốc từ đơn: ' + (await B.text('[data-screen="meds"]')).slice(0, 300));
    const t = await B.text('[data-screen="meds"]');
    for (const name of th.drugs) if (!t.includes(name)) throw new Error('thiếu thuốc ' + name);
    if (!/Không tự ý đổi liều/.test(t)) throw new Error('thiếu lời nhắc an toàn');
    if (!/không bán thuốc kê đơn/i.test(t)) throw new Error('thiếu ghi chú không bán thuốc kê đơn');
    if (!/chưa có lời nhắc/i.test(t)) throw new Error('lẽ ra chưa có lời nhắc hôm nay: ' + t.slice(0, 200));
    await shot('thuoc-tab');
    return th.drugs.join(', ');
  });
  await step('mở chi tiết đơn thuốc', async () => {
    await B.click('[data-screen="meds"] a.pa-item');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"med_rx\"] .th-med')", 15000))) throw new Error('không mở được đơn: ' + (await B.text('main')).slice(0, 200));
    const t = await B.text('[data-screen="med_rx"]');
    if (!/Đường dùng/.test(t) || !/Số lần/.test(t) || !/Nhận thuốc/.test(t)) throw new Error('thiếu chi tiết thuốc');
    await shot('don-thuoc');
    return t.slice(0, 80);
  });
  await step('đặt nhắc cho thuốc đầu tiên (giờ gợi ý theo số lần/ngày)', async () => {
    await PA.clickText(B, 'Đặt nhắc uống thuốc', '[data-screen="med_rx"]');
    if (!(await B.waitFor("document.querySelector('.pa-sheet input[type=time]')", 10000))) throw new Error('không mở hộp đặt nhắc');
    const n = await B.ev("document.querySelectorAll('.pa-sheet input[type=time]').length");
    if (n < 2) throw new Error('giờ gợi ý chưa theo số lần/ngày: ' + n);
    await shot('dat-nhac');
    await PA.clickText(B, 'Lưu lời nhắc', '.pa-sheet');
    if (!(await B.waitFor("!document.querySelector('.pa-sheet') && /Sửa giờ nhắc/.test(document.querySelector('[data-screen=\"med_rx\"]').textContent)", 15000))) throw new Error('chưa lưu được lời nhắc: ' + (await B.text('body')).slice(0, 300));
    return `${n} giờ uống mỗi ngày`;
  });
  await step('đặt nhắc cho thuốc còn lại bằng nút trên đơn', async () => {
    await PA.clickText(B, 'Đặt nhắc uống thuốc', '[data-screen="med_rx"]');
    await B.waitFor("document.querySelector('.pa-sheet input[type=time]')", 10000);
    await PA.clickText(B, 'Lưu lời nhắc', '.pa-sheet');
    if (!(await B.waitFor("!document.querySelector('.pa-sheet') && !/Đặt nhắc uống thuốc/.test(document.querySelector('[data-screen=\"med_rx\"]').textContent)", 15000))) throw new Error('chưa lưu lời nhắc thứ hai');
    return 'ok';
  });
  await step('thuốc hôm nay hiện ở tab Thuốc, đánh dấu đã uống', async () => {
    await PA.open(B, base, 'meds');
    if (!(await B.waitFor("document.querySelectorAll('[data-screen=\"meds\"] .th-dose').length >= 4", 15000))) throw new Error('không thấy các liều hôm nay: ' + (await B.text('[data-screen="meds"]')).slice(0, 300));
    const before = await B.text('[data-screen="meds"] .pa-sec-head .pa-badge');
    await B.click('[data-screen="meds"] .th-dose');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"meds\"] .th-dose').getAttribute('aria-pressed') === 'true'", 10000))) throw new Error('liều chưa được đánh dấu');
    const after = await B.text('[data-screen="meds"] .pa-sec-head .pa-badge');
    await shot('da-uong');
    if (before === after) throw new Error('bộ đếm không đổi: ' + after);
    return `${before} -> ${after}`;
  });
  await step('đánh dấu được lưu: tải lại trang vẫn còn', async () => {
    await PA.reload(B);
    if (!(await B.waitFor("document.querySelector('[data-screen=\"meds\"] .th-dose')", 15000))) throw new Error('không thấy liều sau khi tải lại');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"meds\"] .th-dose').getAttribute('aria-pressed') === 'true'", 8000))) throw new Error('đánh dấu mất sau khi tải lại');
    return 'ok';
  });
  await step('trang chủ có thẻ "Thuốc hôm nay"', async () => {
    await PA.open(B, base, 'home');
    if (!(await B.waitFor("document.querySelector('[data-card=\"meds_today\"] .th-dose, [data-card=\"meds_today\"] .th-progress')", 15000))) throw new Error('không thấy thẻ thuốc hôm nay');
    const t = await B.text('[data-card="meds_today"]');
    await shot('trang-chu-the');
    return t.slice(0, 80);
  });
  await step('màn hình lời nhắc: tải lịch .ics (mặc định không ghi tên thuốc)', async () => {
    await PA.open(B, base, 'med_reminders');
    if (!(await B.waitFor("document.querySelectorAll('[data-reminder]').length >= 2", 15000))) throw new Error('không thấy 2 lời nhắc');
    await shot('loi-nhac');
    await PA.clickText(B, 'Tải lịch nhắc', '[data-screen="med_reminders"]');
    const r = await B.ev(`fetch('/api/patient/meds/reminders.ics', { credentials: 'same-origin', headers: { 'X-Requested-With': 'clinic' } }).then(async (x) => ({ status: x.status, type: x.headers.get('content-type'), text: await x.text() }))`);
    if (r.status !== 200 || !/^text\/calendar/.test(r.type)) throw new Error('.ics: ' + r.status + ' ' + r.type);
    if (!r.text.startsWith('BEGIN:VCALENDAR\r\n') || !r.text.endsWith('END:VCALENDAR\r\n')) throw new Error('.ics không đúng khung');
    if ((r.text.match(/BEGIN:VEVENT/g) || []).length < 5 || !/BEGIN:VALARM/.test(r.text) || !/RRULE:FREQ=DAILY;UNTIL=/.test(r.text)) throw new Error('.ics thiếu sự kiện/nhắc/lặp');
    for (const name of th.drugs) if (r.text.includes(name)) throw new Error('.ics lộ tên thuốc ' + name);
    if (await B.exists('.pa-error')) throw new Error('có lỗi trên màn hình lời nhắc');
    return `${(r.text.match(/BEGIN:VEVENT/g) || []).length} sự kiện`;
  });
  await step('thêm thuốc tự khai rồi thấy ở tab Thuốc', async () => {
    await PA.open(B, base, 'med_self');
    await B.type('[data-screen="med_self"] input[maxlength="120"]', 'Vitamin D3 tự mua');
    await B.click('[data-screen="med_self"] button[type=submit]');
    if (!(await B.waitFor("/Vitamin D3 tự mua/.test((document.querySelector('[data-screen=\"meds\"]')||{}).textContent||'')", 15000))) throw new Error('thuốc tự khai chưa hiện: ' + (await B.text('main')).slice(0, 200));
    await shot('tu-khai');
    return 'ok';
  });
};
