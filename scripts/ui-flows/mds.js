// Kịch bản app Dược sĩ trên điện thoại (/m, 390 px): hàng chờ -> chi tiết đơn -> kiểm bằng quét (đúng, sai thuốc, hết hạn, chưa gán mã) -> gán mã vạch ->
// phát thuốc (nhật ký quét kiểm) -> thuốc kiểm soát cần người thứ hai -> mất mạng báo "Cần có mạng" -> đóng gói đơn giao -> kiểm thuốc.
//   $env:WEB_STAFF_SCREENS='me,ds_queue,ds_scan,ds_ship,ds_rx,ds_drug'
//   node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mds-seed.js --flow scripts/ui-flows/mds.js --out "$env:KIROCREW_SCRATCH\w4-DS\flow"
// Máy quét: dùng ô gõ tay của Scanner (bộ đọc camera do nhóm QR làm). Cảnh báo 4xx trong kịch bản là cố ý: tra mã chưa gán (404).
const ST = require('./_lib/staff');

const SCAN = '.qr-scanner input, [data-screen] input[placeholder*="gõ mã"]';
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const ean13 = (body) => { let s = 0; for (let i = 0; i < 12; i++) s += Number(body[i]) * (i % 2 ? 3 : 1); return body + ((10 - (s % 10)) % 10); };
const yymmdd = (iso) => iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10);
const monthEnd = (n) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n + 1, 0); return d.toISOString().slice(0, 10); };

module.exports = async ({ B, base, step, shot, login }) => {
  const D = global.__ds;
  need(D, 'thiếu dữ liệu seed (mds-seed.js)');
  const scan = async (code) => { await B.type(SCAN, code); await B.press('Enter'); await B.settle(8000); };
  const waitText = async (sel, re, ms = 8000) => {
    const ok = await B.waitFor(`new RegExp(${JSON.stringify(re.source)}, ${JSON.stringify(re.flags)}).test((document.querySelector(${JSON.stringify(sel)}) || {}).innerText || '')`, ms);
    need(ok, `không thấy ${re} trong ${sel}: ` + (await B.text(sel)).slice(0, 300));
  };
  const gs1 = (gtinBody, expIso, lot) => `(01)${('0' + ean13(gtinBody))}(17)${yymmdd(expIso)}(10)${lot}`;
  const paraBody = '893100000001', amoxBody = '893100000002', dzBody = '893100000003';

  await ST.mobile(B);

  await step('dược sĩ vào app Dược sĩ, có 3 tab + Tôi', async () => {
    await ST.login(B, base, login, 'duocsi_kv1');
    const t = await B.text('.st-appbar');
    need(/Dược sĩ/.test(t), 'thanh app: ' + t);
    for (const k of ['ds_queue', 'ds_scan', 'ds_ship', 'me']) need(await B.exists(`.pa-tabs a[href="#${k}"]`), 'thiếu tab ' + k);
  });

  await step('đơn chờ phát: thấy 3 đơn, đơn gây nghiện có nhãn KSĐB', async () => {
    await ST.open(B, base, 'ds_queue');
    await waitText('[data-screen="ds_queue"]', /Nguyễn Thị Lan/);
    const t = await B.text('[data-screen="ds_queue"]');
    for (const n of Object.values(D.names)) need(t.includes(n), 'thiếu đơn ' + n);
    need(/KSĐB/.test(t), 'thiếu nhãn KSĐB');
    await shot('hang-cho');
    return '3 đơn';
  });

  await step('chi tiết đơn: họ tên + năm sinh + mã BN, lô FEFO gợi ý', async () => {
    await ST.open(B, base, 'ds_rx', { id: D.r1.rid });
    await waitText('[data-screen="ds_rx"]', /PA-LOT1/);
    const t = await B.text('[data-screen="ds_rx"]');
    need(/Nguyễn Thị Lan/.test(t) && /Năm sinh\s*1985/.test(t) && t.includes(D.r1.code), '2 yếu tố: ' + t.slice(0, 200));
    need((await B.ev("document.querySelectorAll('.ds-line').length")) === 2, 'số dòng thuốc');
    need(/\(FEFO\)/.test(t), 'thiếu nhãn FEFO');
    await shot('chi-tiet-don');
  });

  await step('quét sai: mã chưa gán -> báo đỏ "chưa gán"', async () => {
    await scan(ean13(amoxBody));
    await waitText('[data-screen="ds_rx"] [data-scan-result]', /chưa gán/);
    need(await B.exists('.ds-result.bad'), 'thiếu khung đỏ');
    await shot('quet-chua-gan');
  });

  await step('gán mã vạch cho Amoxicillin trên điện thoại', async () => {
    await ST.clickText(B, 'Gán mã này cho thuốc', '[data-screen="ds_rx"]');
    await B.waitFor('document.querySelector(\'[data-screen="ds_drug"] [data-code]\')', 8000);
    need((await B.text('[data-screen="ds_drug"]')).includes(('0' + ean13(amoxBody))), 'thiếu mã cần gán');
    await B.type('[data-screen="ds_drug"] input[aria-label="Tìm thuốc"]', 'Amoxicillin');
    await B.waitFor("document.querySelector('[data-screen=\"ds_drug\"] .pa-list a')", 8000);
    await shot('gan-ma-tim-thuoc');
    await ST.clickText(B, 'Amoxicillin', '[data-screen="ds_drug"]');
    await B.waitFor('document.querySelector(\'[data-screen="ds_drug"] [data-drug]\')', 8000);
    await ST.clickText(B, 'Gán mã này cho thuốc', '[data-screen="ds_drug"]');
    await ST.clickText(B, 'Gán mã', '.pa-sheet');
    await waitText('[data-screen="ds_drug"]', /Mã vạch đã gán \(1\)/i);
    const r = await ST.api(B, 'GET', '/api/m/ds/barcodes/' + ean13(amoxBody));
    need(r.status === 200 && r.data.drug.id === D.ids.amox, 'tra mã sau khi gán: ' + JSON.stringify(r));
    await shot('da-gan-ma');
  });

  // gán sẵn mã cho thuốc gây nghiện (qua API) để thử "sai thuốc" ở đơn 1
  await ST.api(B, 'POST', '/api/m/ds/barcodes', { code: ean13(dzBody), drug_id: D.ids.dz });

  await step('quét sai thuốc (thuốc không có trong đơn) -> báo đỏ', async () => {
    await ST.open(B, base, 'ds_rx', { id: D.r1.rid });
    await waitText('[data-screen="ds_rx"]', /PA-LOT1/);
    await scan(ean13(dzBody));
    await waitText('[data-scan-result]', /Sai thuốc/);
    need(!(await B.exists('.ds-line.ok')), 'dòng không được tích khi sai thuốc');
    await shot('quet-sai-thuoc');
  });

  await step('quét hộp hết hạn -> báo đỏ, không tích', async () => {
    await scan(gs1(amoxBody, monthEnd(-2), 'AM-OLD'));
    await waitText('[data-scan-result]', /hết hạn/);
    need(!(await B.exists('.ds-line.ok')), 'dòng không được tích khi hết hạn');
    await shot('quet-het-han');
  });

  await step('quét đúng 2 thuốc (GS1 có lô + hạn) -> tích đã kiểm 2/2', async () => {
    await scan(gs1(paraBody, monthEnd(14), 'PA-LOT1'));
    await waitText('[data-scan-result]', /Đúng thuốc/);
    await scan(gs1(amoxBody, monthEnd(20), 'AM-LOT1'));
    await waitText('[data-screen="ds_rx"] .ds-prog', /2\s*\/\s*2/);
    need((await B.ev("document.querySelectorAll('.ds-line.ok').length")) === 2, 'chưa tích đủ 2 dòng');
    await shot('da-quet-du');
  });

  await step('quét lô khác lô FEFO gợi ý (PA-LOT2) -> báo đỏ + nút đổi lô', async () => {
    await scan(gs1(paraBody, monthEnd(30), 'PA-LOT2'));
    await waitText('[data-scan-result]', /khác lô gợi ý/);
    need((await B.text('[data-screen="ds_rx"]')).includes('Phát theo lô trên hộp'), 'thiếu nút đổi lô');
    await shot('quet-lo-khac');
  });

  await step('phát thuốc theo FEFO (có hỏi lại), có nhật ký quét kiểm', async () => {
    await ST.clickText(B, 'Phát thuốc', '.pa-sticky-foot');
    await B.waitFor("document.querySelector('.pa-sheet')", 6000);
    need(/Nguyễn Thị Lan/.test(await B.text('.pa-sheet')) && /1985/.test(await B.text('.pa-sheet')), 'hộp hỏi lại phải có họ tên + năm sinh');
    await ST.clickText(B, 'Phát thuốc', '.pa-sheet');
    await waitText('[data-done]', /Đã phát đủ/);
    const t = await B.text('[data-done]');
    need(/PA-LOT1/.test(t) && /AM-LOT1/.test(t), 'lô phát: ' + t);
    await shot('da-phat');
    const r = await ST.api(B, 'GET', '/api/m/ds/scan-checks?prescription_id=' + D.r1.rid);
    need(r.status === 200 && r.data.length === 1 && r.data[0].lines_ok === 2 && r.data[0].lines_total === 2 && r.data[0].mismatches >= 3, 'nhật ký quét kiểm: ' + JSON.stringify(r.data));
    const q = await ST.api(B, 'GET', '/api/m/ds/queue');
    need(!q.data.some((x) => x.id === D.r1.rid), 'đơn đã phát vẫn trong hàng chờ');
  });

  await step('thuốc kiểm soát: có mục người nhận + người thứ hai; mất mạng báo "Cần có mạng"', async () => {
    await ST.open(B, base, 'ds_rx', { id: D.r2.rid });
    await waitText('[data-screen="ds_rx"]', /Thuốc kiểm soát đặc biệt/i);
    need(/người thứ hai/i.test(await B.text('[data-screen="ds_rx"]')), 'thiếu hướng dẫn người thứ hai');
    await shot('thuoc-kiem-soat');
    await B.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await ST.clickText(B, 'Phát thuốc', '.pa-sticky-foot');
      await B.waitFor("/Cần có mạng/.test(document.body.innerText)", 4000);
      need(/Cần có mạng/.test(await B.text('body')), 'mất mạng phải báo Cần có mạng');
      await shot('mat-mang');
    } finally { await B.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
  });

  await step('thuốc kiểm soát: thiếu người nhận/người thứ hai -> không phát', async () => {
    await B.ev('window.dispatchEvent(new Event("online"))');
    await ST.clickText(B, 'Phát thuốc', '.pa-sticky-foot');
    await B.waitFor("/Nhập đủ họ tên/.test(document.body.innerText)", 4000);
    need(/Nhập đủ họ tên/.test(await B.text('body')), 'phải báo thiếu người nhận');
    const r = await ST.api(B, 'GET', '/api/m/ds/rx/' + D.r2.rid);
    need(r.data.status === 'issued' && r.data.items[0].dispensed_qty === 0, 'đơn không được phát: ' + JSON.stringify(r.data.status));
  });

  await step('đóng gói đơn giao: hỏi lại, hiện mã niêm phong to', async () => {
    await ST.open(B, base, 'ds_ship');
    await waitText('[data-screen="ds_ship"]', /Lê Thị Giao Tận Nơi/);
    need(/1992/.test(await B.text('[data-screen="ds_ship"]')) && (await B.text('[data-screen="ds_ship"]')).includes(D.r3.code), 'thiếu năm sinh/mã BN ở đơn giao');
    await shot('cho-dong-goi');
    await ST.clickText(B, 'Đóng gói', '[data-pack]');
    await B.waitFor("document.querySelector('.pa-sheet')", 6000);
    await ST.clickText(B, 'Đóng gói', '.pa-sheet');
    await B.waitFor("document.querySelector('[data-seal-code]')", 8000);
    const seal = await B.text('[data-seal-code]');
    need(/^[0-9A-F]{8}$/.test(seal.trim()), 'mã niêm phong: ' + seal);
    await shot('niem-phong');
    return seal.trim();
  });

  await step('kiểm thuốc: quét hộp có lô/hạn -> thuốc, lô, tồn; mã lạ -> đề nghị gán', async () => {
    await ST.open(B, base, 'ds_scan');
    await scan(gs1(paraBody, monthEnd(14), 'PA-LOT1'));
    await waitText('[data-screen="ds_scan"]', /Paracetamol/);
    const t = await B.text('[data-screen="ds_scan"]');
    need(/PA-LOT1/.test(t) && /Tồn bán được/.test(t), 'kết quả quét: ' + t.slice(0, 300));
    await shot('kiem-thuoc');
    await scan('KHONG-CO-999');
    await waitText('[data-screen="ds_scan"] [data-scan-result]', /chưa gán/);
    need((await B.text('[data-screen="ds_scan"]')).includes('Gán mã này cho thuốc'), 'thiếu liên kết gán mã');
    await shot('kiem-thuoc-la');
  });
};
