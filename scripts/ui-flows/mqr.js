// Kịch bản QR: màn hình "Kiểm tra camera, quét mã" (#scan) trên điện thoại 390 px với camera giả (video Y4M do mqr-seed.js tạo).
//   $env:WEB_STAFF_SCREENS='me,scan'; node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mqr-seed.js --flow scripts/ui-flows/mqr.js --out "$env:KIROCREW_SCRATCH\w4-QR\flow"
// Chrome Windows không có BarcodeDetector nên đây là phép thử của bộ giải mã JS trong Web Worker. Bước thất bại: ném lỗi.
const ST = require('./_lib/staff');
const { QR_TEXT, CODE128_TEXT } = require('./mqr-data');

// Chờ kết quả định dạng `format` hiện trong thẻ kết quả đầu tiên; trả { ms, text }.
async function readWithin(B, format, limitMs, t0 = Date.now()) {
  const got = await B.waitFor(`document.querySelector('[data-qr-result="${format}"] [data-qr-text]')?.textContent || false`, limitMs);
  const ms = Date.now() - t0;
  if (!got) {
    const st = await B.ev("document.querySelector('[data-scanner]')?.getAttribute('data-state') + ' / ' + (document.querySelector('.qr-err')?.textContent || '')");
    const body = await B.ev("(document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 900)");
    throw new Error(`không đọc được ${format} trong ${limitMs} ms (trạng thái ${st}) | ${body}`);
  }
  return { ms, text: got };
}
const chip = (B, label) => B.ev(`(() => { const b = [...document.querySelectorAll('[data-screen="scan"] .pa-chip')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
// Ghi lại mọi luồng camera trang mở để kiểm tra đã tắt chưa (track.readyState === 'ended')
const spy = (B) => B.ev(`(() => { if (window.__camSpy) return; window.__camSpy = []; const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => { const s = await g(c); window.__camSpy.push(s); return s; }; })()`);
const openStreams = (B) => B.ev(`(window.__camSpy || []).filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length`);
// Bấm nút bật camera (bằng JS, không chờ trang yên) và trả mốc thời gian bắt đầu
const startCamera = async (B) => {
  if (!(await B.waitFor("document.querySelector('[data-qr-start]')", 8000))) throw new Error('không thấy nút bật camera');
  const t0 = Date.now();
  await B.ev("document.querySelector('[data-qr-start]').click()");
  return t0;
};

module.exports = async ({ B, base, step, shot, login }) => {
  await ST.mobile(B);

  await step('Tôi -> "Kiểm tra camera, quét mã" mở màn hình scan, có ô gõ tay', async () => {
    await ST.login(B, base, login, 'ktv_kv1');
    await ST.open(B, base, 'me');
    const ok = await B.ev(`(() => { const a = document.querySelector('[data-screen="me"] a[href="#scan"]'); if (!a) return false; a.click(); return true; })()`);
    if (!ok) throw new Error('màn hình Tôi thiếu mục Kiểm tra camera, quét mã');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"scan\"] [data-qr-manual]')", 15000))) throw new Error('không thấy màn hình scan: ' + (await B.text('main')).slice(0, 200));
    const t = await B.text('[data-screen="scan"]');
    if (!/Kiểm tra camera/.test(t) || !/HTTPS/.test(t)) throw new Error('nội dung: ' + t.slice(0, 200));
    await shot('scan-mo');
    return 'ok';
  });

  await step('QR: bấm quét -> đọc đúng nội dung bằng bộ giải mã JS trong ≤ 5 giây', async () => {
    if (!(await chip(B, 'Mã QR'))) throw new Error('không thấy lựa chọn Mã QR');
    await spy(B);
    const t0 = await startCamera(B);
    const r = await readWithin(B, 'qr_code', 5000, t0);
    if (r.text !== QR_TEXT) throw new Error(`đọc sai: "${r.text}" thay vì "${QR_TEXT}"`);
    const engine = await B.ev("document.querySelector('[data-scanner]')?.getAttribute('data-engine') || ''");
    const state = await B.ev("document.querySelector('[data-scanner]')?.getAttribute('data-state')");
    if (state !== 'idle') throw new Error('once: camera phải tắt sau khi đọc được, trạng thái: ' + state);
    if (await openStreams(B)) throw new Error('camera vẫn mở sau khi đọc xong');
    await shot('scan-qr');
    return `${r.ms} ms, bộ đọc: ${engine}`;
  });

  await step('Code 128: bật lại camera -> đọc nhãn mẫu xét nghiệm', async () => {
    if (!(await chip(B, 'Mã vạch'))) throw new Error('không thấy lựa chọn Mã vạch');
    const t0 = await startCamera(B);
    const r = await readWithin(B, 'code_128', 9000, t0);
    if (r.text !== CODE128_TEXT) throw new Error(`đọc sai: "${r.text}" thay vì "${CODE128_TEXT}"`);
    await shot('scan-code128');
    return `${r.ms} ms`;
  });

  await step('gõ tay vẫn chạy (format manual) và hiện nội dung GS1 cho mã hộp thuốc', async () => {
    await ST.setValue(B, '[data-qr-manual]', '010893456789012317261231');   // GTIN sai kiểm tra: vẫn hiện nội dung đã gõ
    await ST.clickText(B, 'Dùng mã', '[data-screen="scan"]');
    let r = await readWithin(B, 'manual', 3000);
    if (r.text !== '010893456789012317261231') throw new Error('gõ tay: ' + r.text);
    await ST.setValue(B, '[data-qr-manual]', '(01)04006381333931(17)261231(10)LO7');
    await ST.clickText(B, 'Dùng mã', '[data-screen="scan"]');
    await B.waitFor("document.querySelector('[data-qr-gs1]')", 3000);
    const g = await B.text('[data-qr-gs1]');
    if (!/04006381333931/.test(g) || !/2026-12-31/.test(g) || !/LO7/.test(g)) throw new Error('GS1: ' + g);
    await shot('scan-tay');
    return g.replace(/\s+/g, ' ');
  });

  await step('rời màn hình: camera tắt', async () => {
    await startCamera(B);
    await B.waitFor("document.querySelector('[data-scanner]')?.getAttribute('data-state') === 'scanning'", 6000);
    if (!(await openStreams(B))) throw new Error('camera phải đang mở khi quét');
    await B.ev("location.hash = '#me'");
    if (!(await B.waitFor("document.querySelector('[data-screen=\"me\"] .pa-screen')", 8000))) throw new Error('không về được màn hình Tôi');
    if (await openStreams(B)) throw new Error('camera còn mở sau khi rời màn hình');
    return 'ok';
  });
};
