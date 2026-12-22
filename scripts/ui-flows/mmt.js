// Kịch bản app Mua thuốc trên điện thoại (/m, 390 px, tài khoản doitac_nhathuoc): tìm thuốc -> thêm giỏ -> sửa số lượng -> đặt hàng (hỏi lại) -> thấy đơn ->
// hủy một đơn chờ duyệt -> mất mạng báo "Cần có mạng" -> phòng khám duyệt, đóng gói, giao hàng (trạng thái đổi trên điện thoại) -> phiếu xuất theo lô -> công nợ + hóa đơn.
//   $env:WEB_STAFF_SCREENS='me,mt_shop,mt_cart,mt_orders,mt_order,mt_debt'
//   node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mmt-seed.js --flow scripts/ui-flows/mmt.js --out "$env:KIROCREW_SCRATCH\w5-MT\flow"
// Phía phòng khám (duyệt, đóng gói, thanh toán) gọi bằng API node của seed (global.__mt.mgr/ph); giao hàng đổi bằng SQL như tests/pharmacy.test.js.
const ST = require('./_lib/staff');

const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const digits = (s) => Number(String(s).replace(/\D/g, ''));

module.exports = async ({ B, base, step, shot, login }) => {
  const M = global.__mt;
  need(M, 'thiếu dữ liệu seed (mmt-seed.js)');
  const { para, amox, cold } = M.drugs;
  const waitText = async (sel, re, ms = 8000) => {
    const ok = await B.waitFor(`new RegExp(${JSON.stringify(re.source)}, ${JSON.stringify(re.flags)}).test((document.querySelector(${JSON.stringify(sel)}) || {}).innerText || '')`, ms);
    need(ok, `không thấy ${re} trong ${sel}: ` + (await B.text(sel)).slice(0, 300));
  };
  const cards = () => B.ev("document.querySelectorAll('[data-screen=\"mt_shop\"] [data-drug]').length");
  const card = (id) => `[data-screen="mt_shop"] [data-drug="${id}"]`;
  const status = () => B.ev("(document.querySelector('[data-role=\"mt-order\"]') || {}).dataset?.status || ''");
  const openOrder = async (id) => { await ST.open(B, base, 'mt_order', { id }); await B.waitFor("document.querySelector('[data-role=\"mt-order\"]')", 10000); };
  const offline = (on) => B.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const nowIso = () => new Date().toISOString();
  let o1, o2;

  await ST.mobile(B);

  await step('đối tác mua thuốc vào app Mua thuốc: 3 tab + Tôi', async () => {
    await ST.login(B, base, login, 'doitac_nhathuoc');
    const t = await B.text('.st-appbar');
    need(/Mua thuốc/.test(t), 'thanh app: ' + t);
    for (const k of ['mt_shop', 'mt_orders', 'mt_debt', 'me']) need(await B.exists(`.pa-tabs a[href="#${k}"]`), 'thiếu tab ' + k);
  });

  await step('Đặt hàng: hạn mức, danh mục 3 thuốc, thuốc lạnh có nhãn, chiết khấu số lượng', async () => {
    await ST.open(B, base, 'mt_shop');
    need(await B.waitFor("document.querySelectorAll('[data-screen=\"mt_shop\"] [data-drug]').length >= 3", 10000), 'không thấy danh mục: ' + (await B.text('[data-screen="mt_shop"]')).slice(0, 300));
    const t = await B.text('[data-screen="mt_shop"]');
    need(/Hạn mức còn lại/.test(t) && /5\.000\.000/.test(t), 'thiếu hạn mức: ' + t.slice(0, 200));
    need(/Bảo quản lạnh/.test(await B.text(card(cold))), 'thuốc lạnh thiếu nhãn');
    need(/Chiết khấu: từ 50/.test(await B.text(card(para))), 'thiếu chiết khấu số lượng');
    need(/900/.test(await B.text(card(para))), 'giá nhóm 900/viên: ' + (await B.text(card(para))).slice(0, 200));
    await shot('danh-muc');
  });

  await step('tìm thuốc: gõ "amoxi" chỉ còn thuốc chứa Amoxicillin, mất Paracetamol; xóa từ khóa thì quay lại danh mục', async () => {
    await B.type('input[aria-label="Tìm thuốc"]', 'amoxi');
    need(await B.waitFor("document.querySelectorAll('[data-screen=\"mt_shop\"] [data-drug]').length > 0 && document.querySelectorAll('[data-screen=\"mt_shop\"] [data-drug]').length < 3", 8000), 'số thẻ sau tìm: ' + (await cards()));
    need((await B.exists(card(amox))) && !(await B.exists(card(para))), 'kết quả tìm không đúng');
    await shot('tim-thuoc');
    await B.type('input[aria-label="Tìm thuốc"]', '');
    need(await B.waitFor("document.querySelectorAll('[data-screen=\"mt_shop\"] [data-drug]').length >= 3", 8000), 'danh mục không quay lại');
  });

  await step('thêm giỏ: Amoxicillin 5; vượt tồn bị chặn gọn; Paracetamol 60; nút giỏ có số', async () => {
    await ST.setValue(B, card(amox) + ' input', '5');
    await B.click(card(amox) + ' [data-add]');
    await waitText('[data-cart-open]', /Giỏ hàng \(1\)/);
    await ST.setValue(B, card(para) + ' input', '600');
    await B.click(card(para) + ' [data-add]');
    await B.waitFor("/Tồn khả dụng chỉ còn/.test(document.body.innerText)", 4000);
    need(/Tồn khả dụng chỉ còn/.test(await B.text('body')), 'vượt tồn phải có thông báo');
    await ST.setValue(B, card(para) + ' input', '60');
    await B.click(card(para) + ' [data-add]');
    await waitText('[data-cart-open]', /Giỏ hàng \(2\)/);
    await shot('them-gio');
  });

  await step('giỏ hàng: 2 dòng, giá chiết khấu 855; sửa Paracetamol còn 50; tổng khớp máy chủ', async () => {
    await B.click('[data-cart-open]');
    need(await B.waitFor("document.querySelector('[data-role=\"mt-cart\"]')", 10000), 'không mở giỏ');
    need((await B.ev("document.querySelectorAll('[data-line]').length")) === 2, 'số dòng giỏ');
    need(/855/.test(await B.text(`[data-line="${para}"]`)), 'giá chiết khấu: ' + (await B.text(`[data-line="${para}"]`)));
    await B.type(`[data-line="${para}"] input`, '50');
    await B.press('Enter');
    const expect = 2700 * 5 + 855 * 50;
    need(await B.waitFor(`/${expect.toLocaleString('vi-VN').replace(/\./g, '\\.')}/.test((document.querySelector('[data-total]') || {}).innerText || '')`, 8000),
      'tổng sau sửa: ' + (await B.text('[data-total]')) + ' mong ' + expect);
    const c = await ST.api(B, 'GET', '/api/ph/portal/cart');
    need(c.data.total === expect && c.data.items.find((i) => i.drug_id === para).qty === 50, 'máy chủ: ' + JSON.stringify(c.data.total));
    await B.type('[data-screen="mt_cart"] textarea', 'Giao giờ hành chính');
    await shot('gio-hang');
  });

  await step('đặt hàng: hỏi lại -> đơn chờ duyệt, giỏ trống', async () => {
    await B.click('[data-order]');
    need(await B.waitFor("document.querySelector('.pa-sheet')", 6000), 'thiếu hộp hỏi lại');
    need(/Đơn chờ phòng khám duyệt/.test(await B.text('.pa-sheet')), 'nội dung hỏi lại: ' + (await B.text('.pa-sheet')));
    await shot('hoi-lai-dat-hang');
    await ST.clickText(B, 'Đặt hàng', '.pa-sheet');
    need(await B.waitFor("document.querySelector('[data-role=\"mt-order\"]')", 10000), 'không sang chi tiết đơn: ' + (await B.text('body')).slice(0, 200));
    need((await status()) === 'pending', 'trạng thái: ' + (await status()));
    const t = await B.text('[data-role="mt-order"]');
    need(/Chờ duyệt/.test(t) && /56\.250/.test(t) && /Ghi công nợ/.test(t), 'chi tiết đơn: ' + t.slice(0, 300));
    o1 = Number((await B.ev('location.hash')).match(/id=(\d+)/)[1]);
    need((await ST.api(B, 'GET', '/api/ph/portal/cart')).data.items.length === 0, 'giỏ phải trống sau khi đặt');
    await shot('don-cho-duyet');
    return 'đơn ' + o1;
  });

  await step('Đơn hàng: thấy đơn vừa đặt, lọc theo trạng thái', async () => {
    await ST.open(B, base, 'mt_orders');
    need(await B.waitFor("document.querySelector('[data-role=\"mt-orders\"] a[href*=\"mt_order\"]')", 10000), 'không thấy đơn');
    need(/Chờ duyệt/.test(await B.text('[data-role="mt-orders"]')), 'thiếu trạng thái');
    await ST.clickText(B, 'Đã xuất kho', '[data-role="mt-orders"] .pa-chips');
    need(/Không có đơn ở trạng thái này/.test(await B.text('[data-screen="mt_orders"]')), 'lọc Đã xuất kho phải trống');
    await ST.clickText(B, 'Tất cả', '[data-role="mt-orders"] .pa-chips');
    await shot('don-hang');
  });

  await step('hủy đơn chờ duyệt: hỏi lại -> Đã hủy', async () => {
    await ST.api(B, 'PUT', '/api/ph/portal/cart', { drug_id: amox, qty: 1 });
    const r = await ST.api(B, 'POST', '/api/ph/portal/orders', { payment_method: 'cod' });
    need(r.status === 200, 'đặt đơn 2: ' + JSON.stringify(r));
    o2 = r.data.id;
    await openOrder(o2);
    need(/Thu hộ khi nhận/.test(await B.text('[data-role="mt-order"]')), 'thiếu hình thức thanh toán');
    await B.click('[data-cancel]');
    need(await B.waitFor("document.querySelector('.pa-sheet')", 6000), 'thiếu hộp hỏi lại hủy');
    await shot('hoi-lai-huy');
    await ST.clickText(B, 'Hủy đơn', '.pa-sheet');
    need(await B.waitFor("document.querySelector('[data-role=\"mt-order\"][data-status=\"cancelled\"]')", 8000), 'trạng thái sau hủy: ' + (await status()));
    need(!(await B.exists('[data-cancel]')), 'đơn đã hủy không còn nút hủy');
    await shot('da-huy');
  });

  await step('mất mạng: Đặt hàng báo "Cần có mạng", không tạo đơn', async () => {
    await ST.api(B, 'PUT', '/api/ph/portal/cart', { drug_id: amox, qty: 1 });
    await ST.open(B, base, 'mt_cart');
    need(await B.waitFor("document.querySelector('[data-role=\"mt-cart\"]')", 10000), 'không mở giỏ');
    try {
      await offline(true);
      await B.click('[data-order]');
      await B.waitFor("/Cần có mạng/.test(document.body.innerText)", 4000);
      need(/Cần có mạng/.test(await B.text('body')), 'mất mạng phải báo Cần có mạng');
      need(!(await B.exists('.pa-sheet')), 'không được hỏi xác nhận khi mất mạng');
      await shot('mat-mang');
    } finally { await offline(false); }
    await B.settle(4000);
    const l = await ST.api(B, 'GET', '/api/ph/portal/orders');
    need(l.data.length === 2, 'số đơn phải vẫn là 2: ' + l.data.length);
    await ST.api(B, 'PUT', '/api/ph/portal/cart', { drug_id: amox, qty: 0 });
  });

  await step('phòng khám duyệt: đơn đổi sang Đã duyệt trên điện thoại, hết nút hủy', async () => {
    const r = await M.mgr.post(`/api/ph/b2b/orders/${o1}/approve`);
    need(r.status === 200, 'duyệt: ' + JSON.stringify(r.data));
    await openOrder(o1);
    need((await status()) === 'approved', 'trạng thái: ' + (await status()));
    need(!(await B.exists('[data-cancel]')), 'đơn đã duyệt không còn nút hủy');
    need(/Phòng khám duyệt/.test(await B.text('[data-timeline]')), 'dòng thời gian');
    await shot('da-duyet');
  });

  await step('đóng gói + giao: Đã xuất kho -> phiếu xuất theo lô -> Đang giao -> Đã giao', async () => {
    const r = await M.ph.post(`/api/ph/b2b/orders/${o1}/pack`);
    need(r.status === 200, 'đóng gói: ' + JSON.stringify(r.data));
    await openOrder(o1);
    need((await status()) === 'packed', 'trạng thái: ' + (await status()));
    await waitText('[data-role="mt-order"]', /Đã đóng gói/);
    await B.click('[data-note]');
    need(await B.waitFor("document.querySelector('[data-delivery-note]')", 8000), 'không mở phiếu xuất');
    const n = await B.text('[data-delivery-note]');
    need(/Lô MT-L/.test(n) && /Niêm phong/.test(n), 'phiếu xuất theo lô: ' + n.slice(0, 200));
    await shot('phieu-xuat');
    await B.press('Escape');
    M.sql(({ run }) => run("UPDATE deliveries SET status = 'in_transit', picked_at = ? WHERE id = (SELECT delivery_id FROM ph_b2b_orders WHERE id = ?)", nowIso(), o1));
    await openOrder(o1);
    need(/Đang giao/.test(await B.text('[data-delivery]')), 'giao hàng: ' + (await B.text('[data-role="mt-order"]')).slice(0, 300));
    M.sql(({ run }) => run("UPDATE deliveries SET status = 'delivered', delivered_at = ? WHERE id = (SELECT delivery_id FROM ph_b2b_orders WHERE id = ?)", nowIso(), o1));
    await openOrder(o1);
    need(/Đã giao/.test(await B.text('[data-delivery]')), 'giao xong: ' + (await B.text('[data-role="mt-order"]')).slice(0, 300));
    await shot('da-giao');
  });

  await step('công nợ: số dư khớp máy chủ, thanh toán một phần, hóa đơn', async () => {
    const pay = await M.mgr.post('/api/ph/b2b/payments', { partner_id: M.partnerId, amount: 10000, method: 'transfer' });
    need(pay.status === 200, 'thanh toán: ' + JSON.stringify(pay.data));
    await ST.open(B, base, 'mt_debt');
    need(await B.waitFor("document.querySelector('[data-role=\"mt-debt\"]')", 10000), 'không thấy công nợ');
    const d = (await ST.api(B, 'GET', '/api/ph/portal/debt')).data;
    need(d.outstanding === 56250 - 10000, 'công nợ máy chủ: ' + d.outstanding);
    const t = await B.text('[data-role="mt-debt"]');
    need(new RegExp(String(d.outstanding).replace(/\B(?=(\d{3})+$)/g, '\\.')).test(t), 'công nợ trên màn hình: ' + t.slice(0, 200));
    need(/Hạn mức/.test(t) && /15 ngày/.test(t) && /Trong hạn/.test(t) && /TT/.test(t), 'nội dung công nợ: ' + t.slice(0, 400));
    await waitText('[data-screen="mt_debt"]', /Hóa đơn \(1\)/i);
    need(/Chờ xuất hóa đơn/.test(await B.text('[data-invoices]')), 'hóa đơn');
    await shot('cong-no');
    return `nợ ${digits(d.outstanding)}`;
  });

  await step('hóa đơn đã xuất: nút "Tải hóa đơn (XML)", tải được tệp của chính mình, mã lạ báo 404', async () => {
    const code = M.sql(({ one }) => one('SELECT code FROM ph_b2b_orders WHERE id = ?', o1).code);
    M.sql(({ run }) => run("INSERT INTO fin_invoices(symbol, number, kind, state, total, source, source_id, xml, buyer_name) VALUES ('C26MMT', 9100, 'original', 'issued', 56250, 'partner_order', ?, '<HDon>mmt</HDon>', 'x')", o1));
    await ST.open(B, base, 'mt_debt');
    need(await B.waitFor(`document.querySelector('[data-invoice-file="${code}"]')`, 10000), 'thiếu nút tải hóa đơn');
    const href = await B.ev(`document.querySelector('[data-invoice-file="${code}"]').getAttribute('href')`);
    const got = await B.ev(`fetch(${JSON.stringify(href)}).then(async (r) => ({ status: r.status, type: r.headers.get('content-type'), body: await r.text() }))`);
    need(got.status === 200 && /xml/.test(got.type) && got.body === '<HDon>mmt</HDon>', 'tải hóa đơn: ' + JSON.stringify(got));
    const miss = await B.ev("fetch('/api/ph/portal/invoices/KHONGCO/file').then((r) => r.status)");
    need(miss === 404, 'mã lạ phải 404, được ' + miss);
    await shot('tai-hoa-don');
  });
};
