// Kịch bản Đợt 8 (NF5, 390 px): người bệnh tự ngừng nhận tin khuyến mãi trong app.
//   - Tin khuyến mãi trong Thông báo có nút "Không nhận tin khuyến mãi từ phòng khám này"; bấm thì hỏi lại; bấm "Không" thì giữ nguyên.
//     (Chỉ khi seed gửi được tin: trong khung giờ quảng cáo 7:00-22:00. Ngoài khung giờ bước này ghi "bỏ qua".)
//   - Tài khoản > Tin khuyến mãi: PK001 "Đang nhận" -> Ngừng nhận -> hỏi lại -> "Đã ngừng"; máy chủ trả consent = false.
//   node scripts/ui-check.js --build --entries patient,index --users none --seed scripts/ui-flows/pamk-seed.js --flow scripts/ui-flows/pamk.js --out "$env:KIROCREW_SCRATCH\pamk"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot }) => {
  const S = global.__mk;
  if (!S) throw new Error('Cần --seed scripts/ui-flows/pamk-seed.js');
  const need = (c, m) => { if (!c) throw new Error(m); };
  const consentOf = async () => (await PA.api(B, 'GET', '/api/patient/marketing')).data?.items?.find((x) => x.tenant_code === 'PK001')?.consent;
  await PA.mobile(B);

  await step('đăng nhập app bằng SĐT đã liên kết hồ sơ ở PK001', async () => PA.login(B, base, S.phone));

  await step('tin khuyến mãi có nút ngừng nhận; bấm "Không" thì vẫn nhận', async () => {
    const n = await PA.api(B, 'GET', '/api/patient/notifications');
    const promo = (n.data?.items || []).find((x) => x.kind === 'promo');
    if (!promo) return 'bỏ qua: chưa có tin khuyến mãi (ngoài khung giờ 7:00-22:00 tin được hẹn sang sáng hôm sau)';
    need(!/khám sức khỏe tổng quát/i.test(JSON.stringify(n.data.items.filter((x) => x.kind !== 'promo'))), 'nội dung khuyến mãi lẫn vào tin khác');
    need(await PA.open(B, base, 'notifications'), 'không mở được Thông báo');
    need(await B.waitFor("document.querySelector('[data-act=promo-optout]')", 10000), 'không thấy nút dưới tin khuyến mãi: ' + (await B.text('[data-screen="notifications"]')).slice(0, 300));
    await B.click('[data-act=promo-optout]');
    need(await B.waitFor("document.querySelector('.pa-sheet .pa-ask')", 8000), 'không hỏi lại trước khi ngừng');
    await shot('hoi-lai-ngung-khuyen-mai');
    await PA.clickText(B, 'Không', '.pa-sheet');
    need((await consentOf()) === true, 'bấm "Không" mà máy chủ đã ngừng');
    return 'ok';
  });

  await step('Tài khoản > Tin khuyến mãi: Ngừng nhận -> Đã ngừng', async () => {
    need(await PA.open(B, base, 'account'), 'không mở được Tài khoản');
    need(/Tin khuyến mãi/.test(await B.text('[data-screen="account"]')), 'Tài khoản thiếu mục "Tin khuyến mãi"');
    need(await PA.open(B, base, 'marketing'), 'không mở được màn Tin khuyến mãi');
    const t = await B.text('[data-screen="marketing"]');
    need(/Đang nhận tin khuyến mãi/.test(t), 'PK001 phải đang nhận: ' + t.slice(0, 300));
    await shot('tin-khuyen-mai');
    await PA.clickText(B, 'Ngừng nhận', '[data-screen="marketing"]');
    need(await B.waitFor("document.querySelector('.pa-sheet .pa-ask')", 8000), 'không hỏi lại trước khi ngừng');
    await PA.clickText(B, 'Ngừng nhận', '.pa-sheet');
    need(await B.waitFor("/Đã ngừng/.test(document.querySelector('[data-screen=marketing]')?.innerText || '')", 10000), 'chưa hiện "Đã ngừng"');
    need((await consentOf()) === false, 'máy chủ chưa ghi ngừng nhận');
    await shot('da-ngung');
    return 'ok';
  });
};
