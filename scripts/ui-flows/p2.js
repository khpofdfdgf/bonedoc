// Kịch bản nhóm P2: bán lẻ, trả thuốc, phát thuốc theo đơn, yêu cầu giao thuốc, đối tác, chuyển tuyến, bảo hiểm, xét nghiệm gửi ngoài, hoa hồng.
//   node scripts/ui-check.js --build --pages ph_retail,ph_dispense,ph_rxship,ph_insurance,ph_lab,ph_referral,ph_partners,ph_commission --users none --flow scripts/ui-flows/p2.js --out "$env:KIROCREW_SCRATCH\react-p2\flow"
// Dữ liệu (thuốc, lô tồn kho, nhà cung cấp, bệnh nhân, lượt khám, đơn thuốc, đối tác, hợp đồng) tạo bằng API ở bước đầu.
module.exports = async ({ B, base, step, shot, login }) => {
  const sfx = String(Date.now()).slice(-6);
  const D = {};   // dữ liệu dùng chung giữa các bước
  const J = JSON.stringify;
  const ymd = (m) => { const d = new Date(); d.setMonth(d.getMonth() + m); return d.toLocaleDateString('sv-SE'); };
  const today = new Date().toLocaleDateString('sv-SE');

  // Gọi API trong trang đang đăng nhập (cùng cookie)
  const call = (method, url, body) => B.ev(`fetch(${J(url)}, { method: ${J(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body === undefined ? 'undefined' : J(J(body))} }).then(async r => { const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: r.status, data: d }; })`);
  const must = async (method, url, body, label) => {
    const r = await call(method, url, body);
    if (r.status >= 300) throw new Error(`${label || method + ' ' + url} -> ${r.status} ${typeof r.data === 'object' ? (r.data.error || J(r.data)) : r.data}`);
    return r.data;
  };
  const open = async (key) => {
    await B.click(`#nav button[data-k="${key}"]`);
    if (!(await B.waitFor(`document.querySelector('[data-page="${key}"]')`))) throw new Error('Trang không hiện: ' + key);
    await B.settle(8000);
  };
  const clickText = async (text, scope = '[data-page]') => {
    const ok = await B.ev(`(() => { const root = document.querySelector(${J(scope)}) || document; const el = [...root.querySelectorAll('button')].find(b => b.textContent.trim() === ${J(text)} && !b.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + text);
    await B.settle(8000);
  };
  const toast = async (frag, ms = 8000) => {
    const t = await B.waitFor(`(() => { const t = document.getElementById('toast'); return t && t.textContent.includes(${J(frag)}) ? t.textContent : ''; })()`, ms);
    if (!t) throw new Error('Không thấy thông báo chứa "' + frag + '"; hiện: ' + (await B.text('#toast')));
    return t;
  };
  const has = (text, scope = '[data-page]') => B.waitFor(`(document.querySelector(${J(scope)}) || document.body).innerText.includes(${J(text)})`);
  const noErr = async () => { if (await B.exists('#toast.err')) throw new Error('Có thông báo lỗi: ' + (await B.text('#toast'))); };

  // ---------------------------------------------------------------- Dữ liệu
  await step('chuẩn bị: thuốc, nhà cung cấp, lô tồn kho (dược sĩ)', async () => {
    await login('duocsi_kv1');
    const mk = (extra) => must('POST', '/api/ph/drugs', { unit: 'viên', sale_price: 2000, strength: '500mg', route: 'uống', ...extra }, 'tạo thuốc').then((r) => r.id);
    D.otc = await mk({ name: 'Vitamin C P2-' + sfx, active_ingredient: 'ascorbic acid', rx_required: 0, sale_price: 1500 });
    D.rx = await mk({ name: 'Amoxicillin P2-' + sfx, active_ingredient: 'amoxicillin', rx_required: 1, control_class: 'antibiotic', sale_price: 3000 });
    D.rx2 = await mk({ name: 'Cefuroxim P2-' + sfx, active_ingredient: 'cefuroxime', rx_required: 1, control_class: 'antibiotic', sale_price: 4000 });
    const sup = await must('POST', '/api/ph/suppliers', { name: 'NCC P2 ' + sfx, tax_code: 'MST' + sfx, license_expiry: ymd(36), payment_days: 30 }, 'tạo nhà cung cấp');
    await must('POST', '/api/ph/receipts', {
      supplier_id: sup.id, invoice_no: 'HD-P2-' + sfx,
      items: [D.otc, D.rx, D.rx2].map((drug_id) => ({ drug_id, batch_no: 'L' + sfx + drug_id, expiry_date: ymd(24), qty: 200, unit_cost: 500 })),
    }, 'nhập kho');
    return `thuốc ${D.otc}/${D.rx}/${D.rx2}, nhà cung cấp ${sup.id}`;
  });

  await step('chuẩn bị: đối tác (bảo hiểm, xét nghiệm, bệnh viện) và hợp đồng (kế toán)', async () => {
    await login('ketoan_kv1');
    const p = (name, types) => must('POST', '/api/ph/partners', { name: name + ' ' + sfx, types, contact: 'Liên hệ', phone: '0900000001' }, 'tạo đối tác ' + name);
    D.ins = (await p('Bảo hiểm P2', ['insurance'])).id;
    D.lab = (await p('Phòng XN P2', ['lab'])).id;
    D.hos = (await p('Bệnh viện P2', ['hospital'])).id;
    D.contract = (await must('POST', '/api/ph/contracts', { partner_id: D.lab, contract_no: 'HD-LAB-' + sfx, start_date: ymd(-1), end_date: ymd(12), scope: 'Xét nghiệm gửi ngoài', commission_pct: 5 }, 'tạo hợp đồng')).id;
    await must('POST', '/api/ph/lab/tests', { partner_id: D.lab, code: 'XN' + sfx, name: 'Công thức máu ' + sfx, cost_price: 40000, sale_price: 70000, turnaround_hours: 24 }, 'tạo xét nghiệm');
    return `bảo hiểm ${D.ins}, xét nghiệm ${D.lab}, bệnh viện ${D.hos}`;
  });

  await step('chuẩn bị: hai bệnh nhân + lượt khám (tiếp tân)', async () => {
    await login('tieptan_kv1');
    const mkp = async (n) => {
      const pt = await must('POST', '/api/reception/patients', { full_name: `Nguyen Van P2${n} ${sfx}`, dob: '1985-05-05', gender: 'male', phone: '09' + sfx + n + '1', address: '12 Lê Lợi, Quận 1, TP.HCM', consent: true }, 'tạo bệnh nhân');
      const v = await must('POST', '/api/reception/visits', { patient_id: pt.id, reason: 'Ho, sốt' }, 'tạo lượt khám');
      return { patient: pt.id, visit: v.id ?? v.visit_id };
    };
    D.a = await mkp(1);
    D.b = await mkp(2);
    return `bệnh nhân ${D.a.patient} (lượt ${D.a.visit}), ${D.b.patient} (lượt ${D.b.visit})`;
  });

  await step('chuẩn bị: bác sĩ khám, kê đơn (A: phát tại quầy, B: giao tận nơi, đã ký)', async () => {
    await login('bacsi_kv1');
    const exam = async (x, items, delivery, sign) => {
      const st = await must('POST', `/api/clinical/visits/${x.visit}/start`, {}, 'bắt đầu khám');
      await must('PUT', `/api/clinical/encounters/${st.encounter_id}`, { dx_primary_icd: 'J00', reason: 'Ho, sốt', exam: 'Họng đỏ', conclusion: 'Viêm họng cấp', disposition: 'discharge' }, 'ghi bệnh án');
      const r = await must('POST', `/api/clinical/encounters/${st.encounter_id}/prescribe`, { items, ...(delivery ? { delivery } : {}) }, 'kê đơn');
      if (!r.ok) throw new Error('kê đơn cần xác nhận: ' + J(r));
      if (sign) {
        await must('POST', `/api/clinical/encounters/${st.encounter_id}/finish`, {}, 'hoàn tất khám');
        await must('POST', `/api/clinical/encounters/${st.encounter_id}/sign`, {}, 'ký bệnh án');
      }
      return r.prescriptions[0];
    };
    D.rxA = await exam(D.a, [{ drug_id: D.rx, days: 3, quantity: 6, dose: '1 viên', frequency: '2 lần/ngày', route: 'uống' }], null, false);
    D.rxB = await exam(D.b, [{ drug_id: D.rx2, days: 3, quantity: 6, dose: '1 viên', frequency: '2 lần/ngày', route: 'uống' }],
      { requested: true, recipient_name: 'Nguyễn Văn B', address: '45 Nguyễn Huệ, Quận 1, TP.HCM', phone: '0912345678' }, true);
    return `đơn A ${D.rxA.code}, đơn B ${D.rxB.code}`;
  });

  // ---------------------------------------------------------------- Dược sĩ
  await login('duocsi_kv1');

  await step('bán lẻ: chọn thuốc, thêm giỏ, thu tiền và xuất kho', async () => {
    await open('ph_retail');
    const sel = '[data-page="ph_retail"] select[aria-label="Chọn thuốc / vật tư"]';
    if (!(await B.waitFor(`document.querySelector(${J(sel)})`))) throw new Error('không thấy ô chọn thuốc');
    await B.select(sel, D.otc);
    await clickText('Thêm');
    await B.type('[data-page="ph_retail"] input[name="customer_name"]', 'Khách lẻ P2');
    await B.type('[data-page="ph_retail"] input[type="number"][aria-label="Số lượng"]', '3');
    if (!(await has('Tạm tính: 4.500'))) throw new Error('tạm tính không đúng: ' + (await B.text('[data-page="ph_retail"] form b')));
    await shot('retail-gio-hang');
    await clickText('Thu tiền và xuất kho');
    const t = await toast('Đã bán');
    await shot('retail-da-ban');
    return t;
  });

  await step('bán lẻ: thuốc kê đơn cần đơn đính kèm (máy chủ chặn khi thiếu đơn)', async () => {
    await open('ph_retail');
    const sel = '[data-page="ph_retail"] select[aria-label="Chọn thuốc / vật tư"]';
    await B.waitFor(`document.querySelector(${J(sel)})`);
    await B.select(sel, D.rx);
    await clickText('Thêm');
    await clickText('Thu tiền và xuất kho');
    const t = await B.waitFor("(() => { const t = document.getElementById('toast'); return t && t.classList.contains('err') ? t.textContent : ''; })()");
    // gỡ dòng để không ảnh hưởng bước sau
    await B.ev(`(document.querySelector('[data-page="ph_retail"] button[aria-label="Bỏ dòng"]') || {}).click?.()`);
    return t ? 'máy chủ báo: ' + t : false;
  });

  await step('trả thuốc về kho: lập phiếu trả một phần hóa đơn bán lẻ', async () => {
    await clickText('Trả thuốc về kho');
    if (!(await B.waitFor('document.querySelector(\'[data-page="ph_retail"] input[name^="q_"]\')'))) throw new Error('không có chứng từ để trả');
    await B.type('[data-page="ph_retail"] input[name^="q_"]', '1');
    await B.type('[data-page="ph_retail"] input[name="reason"]', 'Khách đổi ý');
    await clickText('Lập phiếu trả');
    const t = await toast('Đã lập');
    await shot('retail-tra-thuoc');
    return t;
  });

  await step('chờ hủy + doanh thu quầy hiển thị số liệu', async () => {
    await clickText('Chờ hủy');
    if (!(await has('Thuốc trả về chờ hủy'))) throw new Error('thẻ chờ hủy không hiện');
    await clickText('Doanh thu quầy');
    if (!(await has('Doanh thu thuần'))) throw new Error('không hiện doanh thu');
    await shot('retail-doanh-thu');
    await noErr();
    return await B.text('[data-page="ph_retail"] .stats');
  });

  await step('phát thuốc theo đơn (đơn A): FEFO, báo đã phát', async () => {
    await open('ph_dispense');
    if (!(await B.waitFor(`document.querySelector('[data-rx="${D.rxA.id}"]')`))) throw new Error('đơn A không có trong hàng chờ phát');
    await shot('dispense-hang-cho');
    await B.click(`[data-rx="${D.rxA.id}"] button[type="submit"]`);
    const t = await toast('Đã phát');
    await has('Phiếu đã phát gần đây');
    await shot('dispense-da-phat');
    return t;
  });

  await step('đơn giao tận nơi (đơn B đã ký): đóng gói và niêm phong, tạo yêu cầu giao', async () => {
    await open('ph_rxship');
    if (!(await B.waitFor(`document.querySelector('[data-rx="${D.rxB.id}"]')`))) throw new Error('đơn B không có trong danh sách giao: ' + (await B.text('[data-page="ph_rxship"]')).slice(0, 200));
    await shot('rxship-cho-dong-goi');
    await B.type(`[data-rx="${D.rxB.id}"] input[name="cod_amount"]`, '50000');
    await B.click(`[data-rx="${D.rxB.id}"] button[type="submit"]`);
    const t = await toast('mã niêm phong');
    await has('Đơn đã đóng gói');
    await shot('rxship-da-dong-goi');
    return t;
  });

  // ---------------------------------------------------------------- Kế toán
  await login('ketoan_kv1');

  await step('đối tác: thêm đối tác mới bằng giao diện', async () => {
    await open('ph_partners');
    await clickText('Thêm đối tác');
    await B.type('[data-page="ph_partners"] form.card input[name="name"]', 'Đối tác giao diện ' + sfx);
    await B.select('[data-page="ph_partners"] form.card select[name="types"]', 'other');
    await B.type('[data-page="ph_partners"] form.card input[name="contact"]', 'Chị Lan');
    await clickText('Lưu');
    if (!(await has('Đối tác giao diện ' + sfx))) throw new Error('không thấy đối tác mới trong bảng');
    await shot('partners-them');
    return 'đã thêm';
  });

  await step('đối tác: lọc theo loại + xem tổng hợp + lịch sử phiên bản hợp đồng', async () => {
    await B.select('[data-page="ph_partners"] select[name="type"]', 'lab');
    await clickText('Lọc');
    if (!(await has('Phòng XN P2 ' + sfx))) throw new Error('lọc loại xét nghiệm không ra phòng XN');
    await B.click('[data-page="ph_partners"] button[title="Xem tổng hợp"]');
    if (!(await has('hợp đồng', '[data-page="ph_partners"]'))) throw new Error('không hiện tổng hợp');
    await B.click('[data-page="ph_partners"] button[title="Lịch sử phiên bản"]');
    if (!(await has('Lịch sử phiên bản hợp đồng'))) throw new Error('không hiện lịch sử phiên bản');
    await shot('partners-chi-tiet');
    return 'ok';
  });

  await step('bảo hiểm: thêm gói bảo hiểm', async () => {
    await open('ph_insurance');
    await clickText('Gói bảo hiểm');
    await B.waitFor('document.querySelector(\'[data-page="ph_insurance"] input[name="insurer_pct"]\')');
    await B.select('[data-page="ph_insurance"] select[name="partner_id"]', D.ins);
    await B.type('[data-page="ph_insurance"] input[name="name"]', 'Gói vàng ' + sfx);
    await B.type('[data-page="ph_insurance"] input[name="insurer_pct"]', '80');
    await clickText('Thêm');
    await toast('Đã thêm gói');
    if (!(await has('Gói vàng ' + sfx))) throw new Error('gói không hiện trong bảng');
    await shot('insurance-goi');
    return 'ok';
  });

  await step('bảo hiểm: hồ sơ thanh toán lập theo kỳ + thẻ tính bảo hiểm', async () => {
    await clickText('Hồ sơ thanh toán');
    await B.waitFor('document.querySelector(\'[data-page="ph_insurance"] input[name="from"]\')');
    await B.select('[data-page="ph_insurance"] select[name="partner_id"]', D.ins);
    await B.ev(`(() => { const set = (n, v) => { const el = document.querySelector('[data-page="ph_insurance"] input[name="' + n + '"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; set('from', ${J(ymd(-1))}); set('to', ${J(today)}); })()`);
    await clickText('Lập hồ sơ');
    await B.waitFor("document.getElementById('toast')");
    const t = await B.text('#toast');
    await shot('insurance-ho-so');
    await clickText('Tính bảo hiểm');
    if (!(await has('Tách phần bảo hiểm chi trả'))) throw new Error('thẻ tính bảo hiểm không hiện');
    return t;   // không có dòng bảo hiểm nào trong kỳ: máy chủ có thể báo 409, đó là phản hồi hợp lệ
  });

  await step('hoa hồng: lập bảng đối soát + thêm quy tắc', async () => {
    await open('ph_commission');
    await B.select('[data-page="ph_commission"] form.card select[name="partner_id"]', D.lab);
    await B.ev(`(() => { const set = (n, v) => { const el = document.querySelector('[data-page="ph_commission"] input[name="' + n + '"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; set('from', ${J(ymd(-1))}); set('to', ${J(today)}); })()`);
    await clickText('Lập bảng');
    await B.waitFor("document.getElementById('toast')");
    const t1 = await B.text('#toast');
    await B.select('[data-page="ph_commission"] select[name="contract_id"]', D.contract);
    await B.select('[data-page="ph_commission"] select[name="kind"]', 'percent');
    await B.type('[data-page="ph_commission"] input[name="value"]', '7');
    await clickText('Thêm quy tắc');
    await toast('Đã thêm quy tắc');
    if (!(await has('HD-LAB-' + sfx))) throw new Error('quy tắc không hiện trong bảng');
    await shot('commission');
    return t1;
  });

  await step('xét nghiệm gửi ngoài (kế toán): danh mục + đối chiếu chi phí', async () => {
    await open('ph_lab');
    if (!(await has('Công thức máu ' + sfx))) throw new Error('danh mục không hiện xét nghiệm đã tạo');
    await clickText('Đối chiếu chi phí');
    await B.select('[data-page="ph_lab"] select[name="partner_id"]', D.lab);
    await clickText('Đối chiếu');
    if (!(await has('Số mẫu'))) throw new Error('không hiện kết quả đối chiếu');
    await shot('lab-doi-chieu');
    return 'ok';
  });

  // ---------------------------------------------------------------- Bác sĩ
  await login('bacsi_kv1');

  await step('chuyển tuyến: lập phiếu cho bệnh nhân A', async () => {
    await open('ph_referral');
    const f = '[data-page="ph_referral"] form.card';
    await B.waitFor(`document.querySelector(${J(f + ' input[name="patient_id"]')})`);
    await B.type(f + ' input[name="patient_id"]', String(D.a.patient));
    await B.select(f + ' select[name="partner_id"]', D.hos);
    await B.type(f + ' input[name="diagnosis"]', 'Viêm phổi nghi ngờ');
    await B.type(f + ' input[name="reason"]', 'Cần chụp CT, vượt khả năng phòng khám');
    await B.click(f + ' input[name="consent"]');
    await B.click(f + ' button[type="submit"]');
    const t = await toast('Đã tạo');
    if (!(await has('Viêm phổi nghi ngờ'))) throw new Error('phiếu không hiện trong bảng');
    await shot('referral-da-tao');
    return t;
  });

  await step('chuyển tuyến: ghi phản hồi từ bệnh viện', async () => {
    await clickText('Phản hồi');
    await B.waitFor('document.querySelector("dialog[open] textarea")');
    await B.type('dialog[open] textarea', 'Bệnh nhân đã nhập viện điều trị');
    await clickText('Đồng ý', 'dialog[open]');
    if (!(await has('Bệnh nhân đã nhập viện điều trị'))) throw new Error('phản hồi không hiện');
    return 'ok';
  });

  await step('xét nghiệm gửi ngoài (bác sĩ): lấy mẫu mới, gửi mẫu, nhập kết quả', async () => {
    await open('ph_lab');
    await clickText('Lấy mẫu mới');
    const f = '[data-page="ph_lab"] form.card';
    await B.waitFor(`document.querySelector(${J(f + ' input[name="patient_id"]')})`);
    await B.type(f + ' input[name="patient_id"]', String(D.b.patient));
    await B.select(f + ' select[name="partner_id"]', D.lab);
    await B.ev(`(() => { const s = document.querySelector(${J(f + ' select[name="test_ids"]')}); if (s && s.options.length) { s.options[0].selected = true; s.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
    await B.click(f + ' input[name="consent"]');
    await B.click(f + ' button[type="submit"]');
    const t = await toast('Mã mẫu');
    if (!(await has('Phiếu gửi mẫu'))) throw new Error('không chuyển về thẻ phiếu gửi mẫu');
    await clickText('Gửi mẫu');
    if (!(await has('Đã gửi'))) throw new Error('trạng thái không đổi sang Đã gửi');
    await clickText('Nhập kết quả');
    await B.waitFor('document.querySelector("dialog[open] textarea")');
    await B.type('dialog[open] textarea', 'HGB 13.5 g/dL, bình thường');
    await clickText('Đồng ý', 'dialog[open]');
    if (!(await has('HGB 13.5'))) throw new Error('kết quả không hiện');
    await shot('lab-phieu');
    return t;
  });

  // ---------------------------------------------------------------- Tiếp tân (lỗi cũ: "Không có quyền" khi mở chuyển tuyến)
  await login('tieptan_kv1');
  await step('tiếp tân mở chuyển tuyến: không báo "Không có quyền", có ghi chú về thống kê', async () => {
    await open('ph_referral');
    if (!(await has('Lập phiếu chuyển tuyến'))) throw new Error('form không hiện');
    if (!(await has('Thống kê chuyển tuyến chỉ dành cho bác sĩ và quản lý'))) throw new Error('thiếu ghi chú về thống kê');
    await noErr();
    await shot('referral-tiep-tan');
    return 'không có thông báo lỗi';
  });

  // ---------------------------------------------------------------- Điện thoại
  await step('điện thoại 390 px: trang bán lẻ và đối tác không tràn ngang', async () => {
    await login('duocsi_kv1');
    await B.viewport({ w: 390, h: 844, mobile: true });
    await open('ph_retail');
    await shot('mobile-retail');
    const over = await B.ev('document.documentElement.scrollWidth > window.innerWidth + 2');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return over ? false : 'không tràn ngang';
  });
};

