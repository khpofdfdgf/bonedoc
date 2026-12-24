// Kịch bản ví voucher điện tử (dữ liệu ở vivoucher-seed.js):
//  1. Bệnh nhân (app, 390 px) nhập mã trong "Ví voucher" -> thẻ voucher "Còn dùng"; đổi 200 điểm lấy voucher 200.000đ.
//  2. Bấm voucher -> màn hình "Hiện mã": QR + mã vạch Code 128 + mã chữ to (chụp màn hình).
//  3. Thu ngân (1366 px) ở trang Thu ngân, chưa mở hóa đơn: đầu đọc mã vạch giả lập (phím gõ rất nhanh + Enter, qua CDP) -> tự mở lượt khám
//     duy nhất chưa thu hôm nay và áp dụng voucher; mã quẹt khi con trỏ đang ở ô tìm cũng không làm hỏng ô đó.
//  4. Thu tiền -> ví của bệnh nhân hiện "Đã dùng".
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/vivoucher-seed.js --flow scripts/ui-flows/vivoucher.js --out "$env:KIROCREW_SCRATCH\vivoucher"
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot, login }) => {
  const i = process.argv.indexOf('--out');
  const S = JSON.parse(fs.readFileSync(path.join(path.resolve(process.argv[i + 1]), 'vivoucher.json'), 'utf8'));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toastHas = (txt) => B.waitFor(`(() => { const x = (document.querySelector('#toast') || {}).textContent || ''; return x.includes(${JSON.stringify(txt)}) && x; })()`, 10000);
  // Đầu đọc mã vạch giả bàn phím: mỗi ký tự một sự kiện phím thật (CDP), cách nhau vài ms, kết thúc bằng Enter.
  const scanBurst = async (text, gap = 4) => {
    for (const ch of text) {
      await B.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code: 'Key' + ch.toUpperCase(), text: ch, unmodifiedText: ch });
      await B.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code: 'Key' + ch.toUpperCase() });
      await sleep(gap);
    }
    await B.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await B.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  };

  await step('bệnh nhân nhập mã trong Ví voucher: thẻ "Còn dùng", mã gắn riêng cho bệnh nhân', async () => {
    await PA.mobile(B);
    await PA.login(B, base, S.phone, { full_name: 'Bệnh Nhân Ví Voucher', dob: '1991-04-04', gender: 'female' });
    await PA.open(B, base, 'vouchers');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"vouchers\"] form[data-form=claim]')", 15000))) throw new Error('không thấy ô nhập mã: ' + (await B.text('[data-screen="vouchers"]')).slice(0, 300));
    await B.type('form[data-form=claim] input', S.code.toLowerCase());
    await B.click('form[data-form=claim] button[type=submit]');
    if (!(await B.waitFor(`document.querySelector('[data-voucher="${S.code}"][data-state=active]')`, 10000))) throw new Error('chưa thấy thẻ voucher: ' + (await B.text('[data-screen="vouchers"]')).slice(0, 400));
    const card = await B.text(`[data-voucher="${S.code}"]`);
    if (!/Giảm 10%/.test(card) || !/Còn dùng/.test(card) || !/Dùng một lần/.test(card)) throw new Error('thẻ thiếu thông tin: ' + card);
    await shot('vi-voucher');
    return card.replace(/\s+/g, ' ').slice(0, 140);
  });

  await step('bệnh nhân đổi 200 điểm lấy voucher 200.000đ', async () => {
    await B.click('[data-convert=PK001]');
    if (!(await B.waitFor("document.querySelector('.pa-sheet select')", 8000))) throw new Error('không mở hộp đổi điểm');
    await B.select('.pa-sheet select', '200');
    await shot('doi-diem');
    await PA.clickText(B, 'Đổi 200', '.pa-sheet');
    if (!(await B.waitFor("[...document.querySelectorAll('[data-voucher]')].some((x) => /Đổi từ điểm/.test(x.textContent) && /200\\.000/.test(x.textContent))", 10000))) throw new Error('chưa thấy voucher đổi điểm: ' + (await B.text('[data-screen="vouchers"]')).slice(0, 500));
    return 'đã đổi 200 điểm';
  });

  await step('hiện mã: toàn màn hình có QR, mã vạch Code 128 và mã chữ to', async () => {
    await PA.open(B, base, 'voucher_show', { t: 'PK001', c: S.code });
    if (!(await B.waitFor("document.querySelector('.vc-show-qr svg') && document.querySelector('.vc-bars svg[data-barcode]') && document.querySelector('.vc-show-code')", 15000))) throw new Error('thiếu QR / mã vạch: ' + (await B.text('.vc-show')).slice(0, 300));
    const shown = await B.text('.vc-show-code');
    if (shown.trim() !== S.code) throw new Error('mã chữ không khớp: ' + shown);
    const bc = await B.ev("document.querySelector('.vc-bars svg').getAttribute('data-barcode')");
    if (bc !== S.code) throw new Error('mã vạch không mã hóa đúng mã: ' + bc);
    const bars = await B.ev("document.querySelector('.vc-bars svg path').getAttribute('d').split('M').length - 1");
    if (bars < 30) throw new Error('mã vạch quá ít vạch: ' + bars);
    await shot('hien-ma');
    return `mã ${shown.trim()}, ${bars} vạch`;
  });

  await step('thu ngân quẹt mã (giả lập đầu đọc) khi chưa mở hóa đơn: mở lượt khám và áp dụng voucher', async () => {
    await PA.mobile(B, false);
    await login('thungan_kv1');
    await B.goto(base + '/quan-ly#fin_billing');
    if (!(await B.waitFor("document.querySelector('[data-page=fin_billing] input[type=search]')", 15000))) throw new Error('không mở được Thu ngân');
    const sh = await PA.api(B, 'POST', '/api/finance/shifts/open', { counter: 'Q1' });
    if (![200, 409].includes(sh.status)) throw new Error('mở ca: ' + JSON.stringify(sh));
    await B.goto(base + '/quan-ly?lai=1#fin_billing');
    if (!(await B.waitFor("document.querySelector('[data-page=fin_billing] input[type=search]')", 15000))) throw new Error('không mở được Thu ngân (lần 2)');
    // con trỏ đang ở ô tìm (tự chọn khi mở trang): mã quẹt không được nằm lại trong ô tìm
    await B.ev("document.querySelector('[data-page=fin_billing] input[type=search]').focus()");
    await scanBurst(S.code);
    if (!(await B.waitFor("document.querySelector('[data-scan-target=voucher]')", 15000))) throw new Error('quẹt mã không mở hóa đơn: ' + (await B.text('[data-page=fin_billing]')).slice(0, 300));
    const ok = await B.waitFor(`(() => { const el = document.querySelector('[data-scan-target=voucher]'); return el && el.value === ${JSON.stringify(S.code)}; })()`, 10000);
    if (!ok) throw new Error('ô voucher chưa có mã quẹt');
    if (!(await B.waitFor("[...document.querySelectorAll('[data-page=fin_billing] .stat, [data-page=fin_billing] [class*=stat]')].some((x) => /Giảm giá/.test(x.innerText) && /100\\.000/.test(x.innerText))", 10000))) throw new Error('chưa thấy giảm 100.000đ: ' + (await B.text('[data-page=fin_billing]')).slice(0, 500));
    const search = await B.ev("document.querySelector('[data-page=fin_billing] input[type=search]').value");
    if (search) throw new Error('mã quẹt rơi vào ô tìm: ' + search);
    await shot('quet-ma');
    return 'đã áp dụng, ô tìm trống';
  });

  await step('quẹt mã sai: báo lỗi rõ ràng, không điền gì', async () => {
    await B.ev("document.activeElement && document.activeElement.blur()");
    await scanBurst('VCKHONGCOTHAT1');
    const t = await toastHas('Mã không đúng');
    if (!t) throw new Error('không có thông báo mã không đúng: ' + (await B.text('#toast')));
    const val = await B.ev("document.querySelector('[data-scan-target=voucher]').value");
    if (val) throw new Error('ô voucher còn giá trị sau mã sai: ' + val);
    return t;
  });

  await step('quẹt lại mã đúng rồi thu tiền: phiếu thu có giảm 100.000đ', async () => {
    await B.ev("document.activeElement && document.activeElement.blur()");
    await scanBurst(S.code);
    if (!(await B.waitFor("[...document.querySelectorAll('[data-page=fin_billing] .stat, [data-page=fin_billing] [class*=stat]')].some((x) => /Giảm giá/.test(x.innerText) && /100\\.000/.test(x.innerText))", 10000))) throw new Error('chưa áp dụng lại');
    if (!(await B.waitFor("[...document.querySelectorAll('[data-page=fin_billing] button')].some((b) => b.textContent.includes('Thu tiền và in phiếu') && !b.disabled)", 10000))) throw new Error('nút thu tiền chưa sẵn sàng');
    await B.ev("[...document.querySelectorAll('[data-page=fin_billing] button')].find((b) => b.textContent.includes('Thu tiền và in phiếu')).click()");
    let rc = null;
    for (let k = 0; k < 20 && !rc; k++) {   // thông báo có thể đã tắt khi hộp in đóng: kiểm theo dữ liệu
      const l = await PA.api(B, 'GET', '/api/finance/visits?date=all&q=LVV001');
      if (l.data?.[0]?.receipts > 0) rc = l.data[0]; else await sleep(500);
    }
    if (!rc) throw new Error('chưa có phiếu thu sau khi bấm thu tiền: ' + (await B.text('[data-page=fin_billing]')).slice(0, 300));
    const t = 'đã lập phiếu';
    const vid = rc.id;
    const bill = await PA.api(B, 'GET', `/api/finance/visits/${vid}/billing`);
    const r0 = bill.data?.receipts?.[0];
    if (!r0 || r0.patient_due !== 900000) throw new Error('phiếu thu chưa đúng 900.000đ: ' + JSON.stringify(r0));
    await shot('da-thu');
    return t;
  });

  await step('ví của bệnh nhân hiện voucher "Đã dùng"', async () => {
    await PA.mobile(B);
    // Đăng nhập staff xóa cookie trình duyệt: bệnh nhân đăng nhập lại (làm mới giới hạn gửi mã OTP trong CSDL tạm trước)
    const pdb = new DatabaseSync(path.join(path.resolve(process.argv[i + 1]), 'data', 'platform.db'));
    pdb.exec('PRAGMA busy_timeout = 5000');
    pdb.prepare('UPDATE pa_otps SET created_at = ?').run(new Date(Date.now() - 3 * 3600e3).toISOString());
    pdb.close();
    await PA.login(B, base, S.phone);
    await PA.open(B, base, 'vouchers');
    if (!(await B.waitFor(`document.querySelector('[data-voucher="${S.code}"][data-state=used]')`, 15000))) throw new Error('voucher chưa chuyển sang Đã dùng: ' + (await B.text('[data-screen="vouchers"]')).slice(0, 500));
    await shot('da-dung');
    return (await B.text(`[data-voucher="${S.code}"]`)).replace(/\s+/g, ' ').slice(0, 100);
  });
};
