// Kịch bản người giới thiệu (chỉ khách hàng), dữ liệu ở gioithieu-seed.js:
//  - Quản lý bật chương trình ở Chiến dịch > Người giới thiệu: thưởng tiền mặt 10%.
//  - Tiếp tân ghi "khách mới do Chị Giới Thiệu giới thiệu" (mã khách mới, SĐT người giới thiệu): dòng "Chờ khách mới thanh toán".
//  - Thu ngân thu đủ 1.000.000đ của khách mới -> thẻ "Thưởng giới thiệu chờ chi" ở Thu ngân hiện 100.000đ -> bấm Chi tiền (phiếu chi).
//  - Quản lý thấy dòng "Đã chi tiền", phiếu chi.
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/gioithieu-seed.js --flow scripts/ui-flows/gioithieu.js --out "$env:KIROCREW_SCRATCH\gioithieu"
const fs = require('node:fs');
const path = require('node:path');

module.exports = async ({ B, base, step, shot, login }) => {
  const i = process.argv.indexOf('--out');
  const S = JSON.parse(fs.readFileSync(path.join(path.resolve(process.argv[i + 1]), 'gioithieu.json'), 'utf8'));   // mã khách do gioithieu-seed.js tạo
  const tab = (txt) => B.ev(`(() => { const b = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.includes(${JSON.stringify(txt)})); if (!b) return false; b.click(); return true; })()`);
  const toastHas = (txt) => B.waitFor(`(() => { const x = (document.querySelector('#toast') || {}).textContent || ''; return x.includes(${JSON.stringify(txt)}) && x; })()`, 10000);
  const api = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} }).then(async (r) => ({ status: r.status, data: await r.json() }))`);
  const openTab = async () => {
    await B.goto(base + '/quan-ly#crm_campaigns');
    if (!(await B.waitFor("document.querySelector('[data-page=crm_campaigns] [role=tab]')", 15000))) throw new Error('không mở được trang Chiến dịch');
    if (!(await tab('Người giới thiệu'))) throw new Error('không thấy tab Người giới thiệu');
  };
  const rowText = () => B.waitFor(`(() => { const el = document.querySelector('[data-referee=${JSON.stringify(S.referee_code)}]'); return el ? el.closest('tr').innerText.replace(/\\s+/g, ' ') : ''; })()`, 10000);
  await B.viewport({ w: 1366, h: 900, mobile: false });

  await step('quản lý bật chương trình giới thiệu: tiền mặt 10%', async () => {
    await login('quanly_kv1');
    await openTab();
    if (!(await B.waitFor("document.querySelector('#ref-config [name=mode]') && document.querySelector('[data-ref=off]')", 10000))) throw new Error('chưa thấy cài đặt / thông báo đang tắt');
    await B.ev("(() => { const c = document.querySelector('#ref-config [name=enabled]'); if (!c.checked) c.click(); })()");
    await B.select('#ref-config [name=mode]', 'cash');
    await B.type('#ref-config [name=pct]', '10');
    await B.click('#ref-config button[type=submit]');
    if (!(await toastHas('Đã lưu cài đặt'))) throw new Error('không có thông báo đã lưu');
    if (!(await B.waitFor("document.querySelector('#ref-form [name=referrer]') && !document.querySelector('[data-ref=off]')", 10000))) throw new Error('bật rồi mà chưa hiện form ghi nhận');
    await shot('cai-dat');
    return 'đã bật, hiện form ghi nhận';
  });

  await step('tiếp tân ghi khách mới do khách cũ giới thiệu (mã khách mới, SĐT người giới thiệu)', async () => {
    await login('tieptan_kv1');
    await openTab();
    if (!(await B.waitFor("document.querySelector('#ref-form [name=referee]')", 10000))) throw new Error('tiếp tân không thấy form ghi nhận');
    if (await B.ev("!!document.querySelector('#ref-config')")) throw new Error('tiếp tân không được thấy cài đặt');
    await B.type('#ref-form [name=referee]', S.referee_code);
    await B.type('#ref-form [name=referrer]', '0913 579 246');
    await B.click('#ref-form button[type=submit]');
    if (!(await toastHas('Đã ghi'))) throw new Error('không có thông báo đã ghi');
    const row = await rowText();
    if (!/Chị Giới Thiệu/.test(row) || !/Chờ khách mới thanh toán/.test(row)) throw new Error('dòng chưa đúng: ' + row);
    await shot('ghi-nhan');
    return row.slice(0, 160);
  });

  await step('thu ngân thu đủ của khách mới -> thẻ thưởng chờ chi -> Chi tiền', async () => {
    await login('thungan_kv1');
    await B.goto(base + '/quan-ly#fin_billing');
    if (!(await B.waitFor("document.querySelector('[data-page=fin_billing]')", 15000))) throw new Error('không mở được Thu ngân');
    const sh = await api('POST', '/api/finance/shifts/open', { counter: 'Q1' });
    if (![200, 409].includes(sh.status)) throw new Error('mở ca: ' + JSON.stringify(sh));
    const v = await api('GET', '/api/finance/visits?date=all&q=LGTF01');
    const vid = v.data?.[0]?.id; if (!vid) throw new Error('không thấy lượt khám LGTF01: ' + JSON.stringify(v));
    const bill = await api('GET', `/api/finance/visits/${vid}/billing`);
    const due = bill.data?.totals?.patient_gross;
    const rc = await api('POST', '/api/finance/receipts', { visit_id: vid, payments: [{ method: 'cash', amount: due, tendered: due }] });
    if (rc.status !== 200) throw new Error('thu tiền: ' + JSON.stringify(rc));
    await B.goto(base + '/quan-ly?lai=1#fin_billing');   // tải lại trang để thẻ chờ chi đọc lại danh sách
    const card = await B.waitFor("(() => { const c = document.querySelector('#ref-payouts'); return c ? c.innerText.replace(/\\s+/g, ' ') : ''; })()", 15000);
    if (!card || !/Chị Giới Thiệu/.test(card) || !/100\.000/.test(card)) throw new Error('thẻ chờ chi chưa đúng: ' + card);
    await shot('cho-chi');
    await B.click('#ref-payouts [data-pay-ref]');
    if (!(await B.waitFor("document.querySelector('#ask-form')", 5000))) throw new Error('không hỏi xác nhận');
    await B.click('dialog button[form="ask-form"]');
    const t = await toastHas('Đã chi');
    if (!t) throw new Error('không có thông báo đã chi');
    if (!(await B.waitFor("!document.querySelector('#ref-payouts')", 10000))) throw new Error('thẻ chờ chi chưa ẩn sau khi chi');
    return `thu ${due}đ; ${t}`;
  });

  await step('quản lý thấy đã chi tiền, có số phiếu chi', async () => {
    await login('quanly_kv1');
    await openTab();
    const row = await rowText();
    if (!/Đã chi tiền/.test(row) || !/phiếu PC/.test(row) || !/100\.000/.test(row)) throw new Error('dòng chưa cập nhật: ' + row);
    await shot('da-chi');
    return row.slice(0, 160);
  });
};
