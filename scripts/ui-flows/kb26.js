// Kịch bản app bệnh nhân, màn hình điện thoại 390 px (nhóm KB, Đợt 9b): KB-26 tin nhắc tái khám, lấy thuốc trong hộp thư (trung tính, không tên thuốc / bệnh)
// và AB-16 bật / tắt thông báo đẩy của từng lời nhắc uống thuốc.
//   node scripts/ui-check.js --build --entries patient,index --users none --seed scripts/ui-flows/kb26-seed.js --flow scripts/ui-flows/kb26.js --out "$env:KIROCREW_SCRATCH\kb-kb26"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot }) => {
  const kb = global.__kb;
  if (!kb) throw new Error('thiếu dữ liệu từ kb26-seed.js (chạy kèm --seed)');
  await PA.mobile(B);
  await step('đăng nhập app bằng tài khoản đã liên kết hồ sơ mạn tính', async () => PA.login(B, base, kb.phone));
  await step('hộp thư có tin "Nhắc tái khám, lấy thuốc", nội dung trung tính', async () => {
    await PA.open(B, base, 'notifications');
    if (!(await B.waitFor("/Nhắc tái khám, lấy thuốc/.test((document.querySelector('[data-screen=\"notifications\"]')||{}).textContent||'')", 15000))) throw new Error('không thấy tin nhắc: ' + (await B.text('main')).slice(0, 300));
    const t = await B.text('[data-screen="notifications"]');
    if (!/tái khám hoặc lấy thuốc/.test(t)) throw new Error('thiếu nội dung nhắc: ' + t.slice(0, 300));
    if (t.includes(kb.drug) || /huyết áp|I10|tăng huyết/i.test(t)) throw new Error('tin nhắc lộ tên thuốc / bệnh: ' + t.slice(0, 300));
    const w = await B.ev('document.documentElement.scrollWidth');
    if (w > 392) throw new Error('tràn ngang ở 390 px: ' + w);
    await shot('hop-thu');
    return t.slice(0, 80);
  });
  await step('đặt lời nhắc uống thuốc cho thuốc tự khai (qua API của app)', async () => {
    await PA.open(B, base, 'med_self');
    const m = await PA.api(B, 'POST', '/api/patient/meds/self', { name: 'Vitamin D3 tự mua' });
    if (m.status !== 200) throw new Error('thêm thuốc tự khai: ' + JSON.stringify(m));
    const d = new Date(), ymd = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const r = await PA.api(B, 'POST', '/api/patient/meds/reminders', { source: 'self', ref: String(m.data.id), times: ['08:00', '20:00'], start_date: ymd(d), end_date: ymd(new Date(d.getTime() + 20 * 864e5)) });
    if (r.status !== 200 || r.data.push !== true) throw new Error('đặt lời nhắc: ' + JSON.stringify(r));
    return 'ok';
  });
  await step('màn lời nhắc: đang có thông báo đẩy, tắt rồi bật lại từng lời nhắc', async () => {
    await PA.open(B, base, 'med_reminders');
    if (!(await B.waitFor("document.querySelector('[data-reminder] [data-push=\"on\"]')", 15000))) throw new Error('lời nhắc chưa ghi có đẩy: ' + (await B.text('[data-screen="med_reminders"]')).slice(0, 300));
    await shot('loi-nhac-dang-day');
    await B.click('[data-reminder] [data-act="push-toggle"]');
    if (!(await B.waitFor("document.querySelector('[data-reminder] [data-push=\"off\"]')", 10000))) throw new Error('chưa tắt được đẩy');
    const t = await B.text('[data-reminder]');
    if (!/Bật đẩy/.test(t) || !/Đã tắt thông báo đẩy/.test(t)) throw new Error('thiếu chữ sau khi tắt: ' + t);
    if (!/Đang nhắc/.test(t)) throw new Error('lời nhắc phải vẫn còn trong app: ' + t);
    const w = await B.ev('document.documentElement.scrollWidth');
    if (w > 392) throw new Error('tràn ngang ở 390 px: ' + w);
    await shot('loi-nhac-tat-day');
    await B.click('[data-reminder] [data-act="push-toggle"]');
    if (!(await B.waitFor("document.querySelector('[data-reminder] [data-push=\"on\"]')", 10000))) throw new Error('chưa bật lại được đẩy');
    return 'ok';
  });
  await step('trạng thái đẩy được lưu: tải lại vẫn đúng', async () => {
    await PA.api(B, 'PUT', '/api/patient/meds/reminders/' + (await PA.api(B, 'GET', '/api/patient/meds')).data.reminders[0].id, { push: false });
    await PA.reload(B);
    if (!(await B.waitFor("document.querySelector('[data-reminder] [data-push=\"off\"]')", 15000))) throw new Error('trạng thái tắt đẩy mất sau khi tải lại');
    return 'ok';
  });
};
