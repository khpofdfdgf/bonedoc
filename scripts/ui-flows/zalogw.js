// Kịch bản "Gửi Zalo / SMS" với Zalo ZNS (không gửi SMS): admin hệ thống chọn Zalo ZNS ở khung Cấu hình, điền App ID, khóa bí mật,
// refresh token, mã mẫu ZNS (giá trị giả, không gọi Zalo thật, không bấm "Kiểm tra kết nối"), rồi thấy: trạng thái "gửi qua Zalo",
// khung Kết nối Zalo (chưa lấy token, mẫu chưa có mã), cột mã mẫu Zalo; khóa bí mật không hiện lại; trả về mô phỏng.
//   node scripts/ui-check.js --build --entries site,index,platform --users none --platform --flow scripts/ui-flows/zalogw.js --out "$env:KIROCREW_SCRATCH\zalogw"
module.exports = async ({ B, base, pw, step, shot }) => {
  const F = '[data-form=sms-config]';
  await B.viewport({ w: 1280, h: 900, mobile: false });
  await step('admin hệ thống mở mục Gửi Zalo / SMS', async () => {
    const ok = await B.loginPlatform(base, pw);
    if (!ok.ok) throw new Error('đăng nhập sysadmin: ' + ok.error);
    await B.goto(base + '/platform#sms');
    if (!(await B.waitFor(`document.querySelector('${F} select[name=SMS_PROVIDER]')`))) throw new Error('không thấy khung cấu hình');
    const nav = await B.text('#nav button[data-k="sms"]');
    if (!/Gửi Zalo \/ SMS/.test(nav)) throw new Error('nhãn menu: ' + nav);
    return 'ok';
  });
  await step('chọn Zalo ZNS: hiện ô Zalo, ẩn ô eSMS; lưu bằng mật khẩu admin', async () => {
    await B.select(`${F} select[name=SMS_PROVIDER]`, 'zalo');
    if (!(await B.waitFor(`document.querySelector('${F} [name=ZALO_ZNS_TEMPLATES]')`))) throw new Error('chọn Zalo không hiện ô mã mẫu');
    for (const k of ['ZALO_APP_ID', 'ZALO_APP_SECRET', 'ZALO_REFRESH_TOKEN']) if (!(await B.exists(`${F} [name=${k}]`))) throw new Error('thiếu ô ' + k);
    for (const k of ['SMS_ESMS_API_KEY', 'SMS_BRANDNAME', 'SMS_ADS_OPTOUT']) if (await B.exists(`${F} [name=${k}]`)) throw new Error(`ô ${k} (chỉ của SMS) không nên hiện khi chọn Zalo`);
    await B.type(`${F} [name=ZALO_APP_ID]`, '1234567890');
    await B.type(`${F} [name=ZALO_APP_SECRET]`, 'KhoaBiMatZalo#1');
    await B.type(`${F} [name=ZALO_REFRESH_TOKEN]`, 'RefreshTokenGia-' + 'x'.repeat(300));
    await B.type(`${F} [name=ZALO_ZNS_TEMPLATES]`, 'otp_login=231234, otp_elevate=231235');
    await B.type(`${F} [name=password]`, pw);
    await B.click(`${F} button[type=submit]`);
    if (!(await B.waitFor("document.querySelector('#sms-status [data-sms=channel]')", 10000))) throw new Error('trạng thái không đổi sang Zalo: ' + (await B.text('#sms-status')).slice(0, 300));
    const html = await B.ev(`document.querySelector('${F}').outerHTML + JSON.stringify([...document.querySelectorAll('${F} input')].map((i) => i.value))`);
    if (html.includes('KhoaBiMatZalo#1') || html.includes('RefreshTokenGia-')) throw new Error('khóa bí mật Zalo hiện lại trên trang');
    return 'ok';
  });
  await step('trạng thái gửi qua Zalo (không brandname), khung Kết nối Zalo, cột mã mẫu Zalo', async () => {
    const st = await B.text('#sms-status');
    if (!/Zalo ZNS/.test(st) || !/Không gửi SMS/.test(st) || /Brandname/.test(st) || !/Đang chạy thật/.test(st)) throw new Error('trạng thái: ' + st.slice(0, 300));
    if (!(await B.waitFor("document.querySelector('#zalo-status [data-zalo=token]')"))) throw new Error('thiếu khung Kết nối Zalo');
    const z = await B.text('#zalo-status');
    if (!/Chưa lấy/.test(z) || !/appt_remind/.test(z) || !(await B.exists('#zalo-check'))) throw new Error('khung Zalo: ' + z.slice(0, 300));
    const tpl = await B.text('#sms-templates');
    if (!/Mã mẫu Zalo/.test(tpl) || !(await B.exists('#sms-templates [data-zalo-id="otp_login"]'))) throw new Error('bảng mẫu: ' + tpl.slice(0, 300));
    await shot('zalo-trang-thai');
    return 'ok';
  });
  await step('trả về mô phỏng', async () => {
    await B.select(`${F} select[name=SMS_PROVIDER]`, 'mock');
    await B.type(`${F} [name=password]`, pw);
    await B.click(`${F} button[type=submit]`);
    if (!(await B.waitFor("/Mô phỏng/.test((document.querySelector('#sms-status [data-sms=mode]') || {}).textContent || '') && !document.querySelector('#zalo-status')", 10000))) throw new Error('không trả về mô phỏng');
    return 'ok';
  });
};
