// Kịch bản tên miền riêng: /platform > Phòng khám PK001 > khung "Tên miền riêng": thêm tên miền -> thấy bảng DNS (TXT có mã),
// Kiểm tra (DNS chưa có) báo lỗi rõ, gỡ tên miền.
//   node scripts/ui-check.js --build --entries index,platform,site --users none --flow scripts/ui-flows/cd10.js --out "$env:KIROCREW_SCRATCH\cd10"
module.exports = async ({ B, base, pw, step, shot }) => {
  await step('admin hệ thống mở chi tiết PK001: có khung "Tên miền riêng" với ô nhập', async () => {
    const r = await B.loginPlatform(base, pw);
    if (!r.ok) throw new Error('đăng nhập sysadmin: ' + r.error);
    await B.goto(base + '/platform#tenant/PK001');
    return !!(await B.waitFor("document.querySelector('[data-card=domains] [data-form=domain-add] input[name=domain]')", 15000));
  });

  await step('nhập sai báo ở ô; nhập phongkhamabc.vn: hiện dòng "Chờ xác minh" và bản ghi TXT _bonedoc có mã', async () => {
    await B.type('[data-form=domain-add] input[name=domain]', 'khong hop le');
    await B.click('[data-form=domain-add] button[type=submit]');
    const err = await B.waitFor("(() => { const i = document.querySelector('[data-form=domain-add] input[name=domain]'); const e = i && i.closest('label').querySelector('.field-err'); return e ? e.textContent : null; })()");
    if (!err) throw new Error('nhập sai không báo lỗi');
    await B.type('[data-form=domain-add] input[name=domain]', 'https://www.PhongKhamABC.vn/');
    await B.click('[data-form=domain-add] button[type=submit]');
    const row = await B.waitFor("document.querySelector('[data-card=domains] [data-domain=\"phongkhamabc.vn\"]')", 10000);
    if (!row) throw new Error('không thấy dòng tên miền');
    const t = await B.text('[data-card=domains] [data-domain="phongkhamabc.vn"]');
    if (!/Chờ xác minh/.test(t) || !/_bonedoc\.phongkhamabc\.vn/.test(t) || !/bonedoc-verify=[0-9a-f]{32}/.test(t)) throw new Error('bảng DNS: ' + t.slice(0, 300));
    await shot('ten-mien-them');
    return 'lỗi ô: ' + err;
  });

  await step('Kiểm tra khi DNS chưa có bản ghi: báo lỗi ở dòng tên miền, vẫn "Chờ xác minh"', async () => {
    await B.click('[data-domain="phongkhamabc.vn"] [data-a=verify]');
    const e = await B.waitFor("(document.querySelector('[data-domain=\"phongkhamabc.vn\"] [data-f=check-error]') || {}).textContent || null", 20000);
    if (!e) throw new Error('không báo lỗi kiểm DNS');
    return e;
  });

  await step('gỡ tên miền: hỏi xác nhận, dòng biến mất', async () => {
    await B.click('[data-domain="phongkhamabc.vn"] [data-a=remove]');
    if (!(await B.waitFor("[...document.querySelectorAll('.modal button, [role=dialog] button')].some((b) => /Gỡ tên miền/.test(b.textContent))"))) throw new Error('không hỏi xác nhận');
    await B.ev("[...document.querySelectorAll('.modal button, [role=dialog] button')].find((b) => /Gỡ tên miền/.test(b.textContent)).click()");
    const gone = await B.waitFor("!document.querySelector('[data-card=domains] [data-domain=\"phongkhamabc.vn\"]')", 10000);
    return gone ? 'đã gỡ' : false;
  });

  await step('khung Email gửi khách: cùng địa chỉ, đổi tên người gửi và email trả lời', async () => {
    if (!(await B.waitFor("document.querySelector('[data-card=email-sender] [data-form=email-sender]')", 10000))) throw new Error('không thấy khung Email gửi khách');
    await B.type('[data-card=email-sender] input[name=from_name]', 'Nha khoa PK001');
    await B.type('[data-card=email-sender] input[name=reply_to]', 'lienhe@pk001.vn');
    await B.click('[data-card=email-sender] button[type=submit]');
    const preview = await B.waitFor("(() => { const p = document.querySelector('[data-card=email-sender] [data-f=preview]'); return p && /Nha khoa PK001/.test(p.textContent) ? p.textContent : null; })()", 10000);
    if (!preview) throw new Error('không thấy tên mới ở phần xem trước');
    const reply = await B.ev("document.querySelector('[data-card=email-sender] input[name=reply_to]').value");
    if (reply !== 'lienhe@pk001.vn') throw new Error('không giữ email trả lời: ' + reply);
    await shot('email-nguoi-gui');
    return preview;
  });
};
