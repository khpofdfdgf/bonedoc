// Kịch bản kiểm tra nhóm CRM (React): khách hàng, chi tiết, thẻ + điểm, nhóm khách, voucher, chiến dịch, phản hồi/khiếu nại, phân quyền lễ tân.
//   node scripts/ui-check.js --build --entries index --pages crm_customers,crm_campaigns,crm_feedback --users none --flow scripts/ui-flows/crm.js --out "$env:KIROCREW_SCRATCH\react-crm\flow"
// Dữ liệu dựng bằng API thật: bệnh nhân (lễ tân) -> lượt khám -> bác sĩ chỉ định dịch vụ -> thu ngân lập phiếu thu và thu đủ (để cộng điểm).
module.exports = async ({ B, base, login, step, shot, sleep }) => {
  const call = (m, u, b) => B.ev(`fetch(${JSON.stringify(u)}, { method: ${JSON.stringify(m)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${b === undefined ? 'undefined' : JSON.stringify(JSON.stringify(b))} }).then(async r => ({ s: r.status, d: await r.json().catch(() => null) }))`);
  const stamp = String(Date.now()).slice(-6);
  const NAME = 'Trần Thị Kiểm ' + stamp;
  const ctx = {};

  // Bấm nút/hàng chứa chữ trong một vùng. Trả true nếu thấy.
  const clickText = async (root, text, tag = 'button') => {
    const ok = await B.ev(`(() => { const r = document.querySelector(${JSON.stringify(root)}); if (!r) return false;
      const el = [...r.querySelectorAll(${JSON.stringify(tag)})].find(x => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy "${text}" trong ${root}`);
    await B.settle(8000);
  };
  const submit = async (inputSel) => {
    const ok = await B.ev(`(() => { const el = document.querySelector(${JSON.stringify(inputSel)}); const b = el && el.closest('form') && el.closest('form').querySelector('button[type=submit]'); if (!b) return false; b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút gửi của ' + inputSel);
    await B.settle(8000);
  };
  const toastText = () => B.waitFor("(document.querySelector('#toast')||{}).textContent");
  const goPage = async (k) => { await B.click(`#nav button[data-k="${k}"]`); return B.waitFor(`document.querySelector('[data-page="${k}"]')`); };
  const askOk = async (text) => {
    if (!(await B.waitFor("document.querySelector('#ask-form')"))) throw new Error('Không thấy hộp hỏi');
    if (text != null) await B.type('#ask-form input, #ask-form textarea', text);
    await B.click('button[form="ask-form"]');
  };
  const has = (sel, text) => B.waitFor(`[...document.querySelectorAll(${JSON.stringify(sel)})].some(x => x.textContent.includes(${JSON.stringify(text)}))`);

  await step('dựng dữ liệu bằng API: bệnh nhân, lượt khám, phiếu thu đã thu đủ', async () => {
    await login('tieptan_kv1');
    const p = await call('POST', '/api/reception/patients', { full_name: NAME, dob: '1990-03-04', gender: 'female', phone: '09' + stamp + '12', consent: true });
    if (p.s !== 200) throw new Error('tạo bệnh nhân: ' + JSON.stringify(p));
    ctx.pid = p.d.id;
    const v = await call('POST', '/api/reception/visits', { patient_id: ctx.pid });
    if (v.s !== 200) throw new Error('tạo lượt khám: ' + JSON.stringify(v));
    ctx.vid = v.d.id;
    await login('bacsi_kv1');
    const o = await call('POST', `/api/clinical/visits/${ctx.vid}/open`, {});
    await call('POST', `/api/clinical/visits/${ctx.vid}/start`, {});
    const od = await call('POST', `/api/clinical/encounters/${o.d.encounter_id}/orders`, { service_id: 1 });
    if (od.s !== 200) throw new Error('chỉ định: ' + JSON.stringify(od));
    await login('thungan_kv1');
    await call('POST', '/api/finance/shifts/open', {});
    const rc = await call('POST', '/api/finance/receipts', { visit_id: ctx.vid, payments: [{ method: 'cash', amount: 150000, tendered: 150000 }] });
    if (rc.s !== 200) throw new Error('phiếu thu: ' + JSON.stringify(rc));
    ctx.rid = rc.d.id;
    return `bệnh nhân #${ctx.pid}, lượt khám #${ctx.vid}, phiếu thu #${ctx.rid}`;
  });

  await step('quản lý: mở Khách hàng, tìm thấy khách mới, bộ lọc tên', async () => {
    await login('quanly_kv1');
    if (!(await goPage('crm_customers'))) return false;
    await B.type('input[name=q]', NAME);
    await B.click('form.toolbar button[type=submit]');
    const ok = await has('tr.clickable', NAME);
    await shot('khach-hang-danh-sach');
    return !!ok;
  });

  await step('mở chi tiết khách hàng (hộp thoại)', async () => {
    await clickText('[data-page="crm_customers"]', NAME, 'tr.clickable');
    const ok = await B.waitFor("document.querySelector('[data-testid=crm-detail]') && document.querySelector('[data-testid=crm-detail]').textContent.includes('Cấp thẻ thành viên')");
    await shot('chi-tiet-truoc');
    return !!ok;
  });

  await step('cấp thẻ thành viên', async () => {
    await clickText('[data-testid=crm-detail]', 'Cấp thẻ thành viên');
    return !!(await B.waitFor("document.querySelector('[data-testid=crm-detail] h3 .tag.ok') && !document.querySelector('[data-testid=crm-detail]').textContent.includes('Cấp thẻ thành viên')"));
  });

  await step('ghi nhận đồng ý tiếp thị (hộp nhập ghi chú) + lịch sử đồng ý', async () => {
    await clickText('[data-testid=crm-detail]', 'Ghi nhận đồng ý tiếp thị');
    if (!(await B.waitFor("document.querySelector('[data-testid=crm-consent-form]')"))) throw new Error('Không thấy form nguồn + bằng chứng đồng ý');
    await B.type('[data-testid=crm-consent-form] input[name=evidence]', 'Phiếu số 0456');   // nguồn mặc định: phiếu giấy
    await submit('[data-testid=crm-consent-form] input[name=evidence]');
    const ok = await B.waitFor("document.querySelector('[data-testid=crm-detail]').textContent.includes('Rút đồng ý tiếp thị')");
    await clickText('[data-testid=crm-detail]', 'Lịch sử đồng ý');
    const h = await B.waitFor("[...document.querySelectorAll('[data-testid=crm-detail] p.muted')].some(p => /\\d{2}:\\d{2} đồng ý/.test(p.textContent))");
    return !!(ok && h);
  });

  await step('cộng điểm từ phiếu thu đã thu đủ ', async () => {
    await B.type('[data-testid=crm-detail] input[name=receipt_id]', String(ctx.rid));
    await submit('[data-testid=crm-detail] input[name=receipt_id]');
    const t = await toastText();
    const pts = await B.waitFor("Number(document.querySelector('[data-testid=crm-points]').textContent) > 0");
    await shot('chi-tiet-diem');
    return pts ? `toast: ${t}` : false;
  });

  await step('đổi điểm', async () => {
    await B.type('[data-testid=crm-detail] input[name=points]', '10');
    await submit('[data-testid=crm-detail] input[name=points]');
    return !!(await B.waitFor("[...document.querySelectorAll('[data-testid=crm-detail] td')].some(td => td.textContent.trim() === 'redeem')"));
  });

  await step('ghi tương tác + tạo nhiệm vụ, lọc dòng thời gian', async () => {
    await B.type('[data-testid=crm-detail] textarea[name=content]', 'Gọi nhắc lịch tái khám, khách hẹn tuần sau');
    await B.type('[data-testid=crm-detail] input[name=task_title]', 'Gọi lại xác nhận lịch');
    await submit('[data-testid=crm-detail] textarea[name=content]');
    const ok = await has('[data-testid=crm-detail] td', 'Gọi nhắc lịch tái khám');
    await shot('chi-tiet-tuong-tac');
    return !!ok;
  });

  await step('đóng chi tiết, tạo nhóm khách động, xem thành viên, xuất tệp', async () => {
    await B.click('dialog.modal .modal-head button');
    await B.waitFor("!document.querySelector('[data-testid=crm-detail]')");
    await clickText('[data-page="crm_customers"] .tabs', 'Nhóm khách');
    await B.type('input[name=name]', 'Nhóm nữ ' + stamp);
    await B.type('input[aria-label="Giá trị"]', '1');
    await B.select('select[aria-label="Trường"]', 'visits');
    await submit('input[name=name]');
    const made = await has('td', 'Nhóm nữ ' + stamp);
    await clickText('[data-page="crm_customers"] table', 'Xem');
    const mem = await B.waitFor("[...document.querySelectorAll('h3')].some(h => h.textContent.includes('khách trong nhóm'))");
    await shot('nhom-khach');
    await clickText('[data-page="crm_customers"] table', 'Xuất Excel');
    return !!(made && mem);
  });

  await step('điểm thành viên: danh sách điểm sắp hết hạn + xét lại hạng', async () => {
    await clickText('[data-page="crm_customers"] .tabs', 'Điểm thành viên');
    await B.waitFor("document.querySelector('[data-page=crm_customers]').textContent.includes('Điểm sắp hết hạn')");
    await clickText('[data-page="crm_customers"]', 'Xét lại hạng thẻ');
    return (await toastText()) || false;
  });

  await step('chuyển từ trang khác bằng tham số: #crm_customers?id=', async () => {
    await B.ev(`location.hash = '#crm_customers?id=${ctx.pid}'`);
    return !!(await B.waitFor("document.querySelector('[data-testid=crm-detail]')"));
  });

  await step('chiến dịch: tạo khuyến mãi, phát voucher, kiểm tra voucher', async () => {
    await B.click('dialog.modal .modal-head button');
    await goPage('crm_campaigns');
    await clickText('[data-page="crm_campaigns"] .tabs', 'Khuyến mãi và voucher');
    await B.type('input[name=name]', 'Giảm tái khám ' + stamp);
    await B.type('input[name=value]', '10');
    await submit('input[name=value]');
    if (!(await has('td', 'Giảm tái khám ' + stamp))) return false;
    await clickText('[data-page="crm_campaigns"] table', 'Phát voucher');
    await askOk('2');
    const issued = await toastText();
    const code = await B.waitFor("(document.querySelector('[data-page=crm_campaigns] table td code')||{}).textContent");
    await B.type('input[name=code]', code);
    await B.type('input[name=amount]', '200000');
    await submit('input[name=code]');
    const ok = await B.waitFor("[...document.querySelectorAll('.tag.ok')].some(t => t.textContent.includes('Còn phải thu'))");
    await shot('khuyen-mai-voucher');
    return ok ? `${issued}; kiểm tra mã ${code}: ${ok}` : false;
  });

  await step('chiến dịch: tạo chiến dịch, xem trước người nhận, chạy, hàng đợi', async () => {
    await clickText('[data-page="crm_campaigns"] .tabs', 'Chiến dịch');
    await B.type('input[name=name]', 'Nhắc tái khám ' + stamp);
    await B.select('select[name=kind]', 'recall');
    await B.type('input[name=template]', 'Chào {ten}, mời bạn tái khám tại {chi_nhanh}');
    if (!(await B.waitFor("document.querySelector('[data-testid=sms-care-note]')"))) throw new Error('Không thấy ghi chú SMS dùng mẫu cố định cho tin chăm sóc');
    await submit('input[name=template]');
    if (!(await has('b', 'Nhắc tái khám ' + stamp))) return false;
    await clickText('[data-page="crm_campaigns"]', 'Xem trước người nhận');
    const t = await toastText();
    await clickText('[data-page="crm_campaigns"]', 'Chạy chiến dịch');
    await shot('chien-dich');
    return t || false;
  });

  await step('chiến dịch: Zalo và hộp thư, báo cáo đồng ý nhận tin', async () => {
    await clickText('[data-page="crm_campaigns"] .tabs', 'Zalo và hộp thư');
    const z = await B.waitFor("document.querySelector('[data-page=crm_campaigns]').textContent.includes('Hộp thư khách nhắn về')");
    await clickText('[data-page="crm_campaigns"] .tabs', 'Đồng ý nhận tin');
    const c = await B.waitFor("document.querySelector('[data-page=crm_campaigns]').textContent.includes('Nghị định 13/2023')");
    await shot('dong-y-nhan-tin');
    return !!(z && c);
  });

  await step('phản hồi: nhập khảo sát điểm thấp (tạo nhiệm vụ), tiếp nhận + xử lý khiếu nại', async () => {
    await goPage('crm_feedback');
    await B.type('input[name=visit_id]', String(ctx.vid));
    await B.type('input[name=nps]', '4');
    await B.type('input[name=comment]', 'Chờ lâu');
    await submit('input[name=visit_id]');
    const alertT = await toastText();
    const task = await has('[data-page="crm_feedback"] td', 'Gọi');
    return alertT && task ? alertT : false;
  });

  await step('khiếu nại: tiếp nhận, chuyển Đang xử lý, Đã giải quyết (kèm biện pháp)', async () => {
    await B.ev(`(() => { const f = [...document.querySelectorAll('[data-page=crm_feedback] form')].find(f => f.querySelector('select[name=category]')); f.scrollIntoView(); })()`);
    await B.type('form:has(select[name=category]) input[name=comment]', 'Nhân viên thái độ chưa tốt');
    await B.type('form:has(select[name=category]) input[name=patient_id]', String(ctx.pid));
    await submit('form:has(select[name=category]) input[name=patient_id]');
    if (!(await has('td', 'Nhân viên thái độ chưa tốt'))) return false;
    await clickText('[data-page="crm_feedback"]', 'Đang xử lý');
    await B.waitFor("[...document.querySelectorAll('td')].some(td => td.textContent.includes('Đang xử lý'))");
    await clickText('[data-page="crm_feedback"]', 'Đã giải quyết');
    await askOk('Xin lỗi khách, nhắc nhở nhân viên');
    await askOk('5');
    const ok = await B.waitFor("[...document.querySelectorAll('td')].some(td => td.textContent.trim().startsWith('Đã giải quyết'))");
    await shot('phan-hoi-khieu-nai');
    return !!ok;
  });

  await step('lễ tân: có Khách hàng, không có nút cộng điểm/xác nhận quảng cáo/cập nhật nhóm', async () => {
    await login('tieptan_kv1');
    await goPage('crm_customers');
    await B.type('input[name=q]', NAME);
    await B.click('form.toolbar button[type=submit]');
    await clickText('[data-page="crm_customers"]', NAME, 'tr.clickable');
    await B.waitFor("document.querySelector('[data-testid=crm-detail]')");
    const noEarn = await B.ev("!document.querySelector('[data-testid=crm-detail] input[name=receipt_id]')");
    await B.click('dialog.modal .modal-head button');
    await clickText('[data-page="crm_customers"] .tabs', 'Nhóm khách');
    await B.waitFor("document.querySelector('[data-page=crm_customers]').textContent.includes('Nhóm đã lưu')");
    const noRefresh = await B.ev("![...document.querySelectorAll('[data-page=crm_customers] button')].some(b => b.textContent.includes('Cập nhật các nhóm động'))");
    await shot('le-tan-nhom-khach');
    await goPage('crm_campaigns');
    const noConfirm = await B.ev("!document.querySelector('[data-page=crm_campaigns]').textContent.includes('Gửi các tin đến hạn')");
    return noEarn && noRefresh && noConfirm ? 'đúng phân quyền' : false;
  });

  await step('thu ngân: chỉ có Khách hàng (có cộng điểm), không có menu chiến dịch/phản hồi', async () => {
    await login('thungan_kv1');
    await goPage('crm_customers');
    const hidden = await B.ev("!document.querySelector('#nav button[data-k=\"crm_campaigns\"]') && !document.querySelector('#nav button[data-k=\"crm_feedback\"]')");
    await B.waitFor("document.querySelector('[data-page=crm_customers] tr.clickable')");
    await clickText('[data-page="crm_customers"]', NAME, 'tr.clickable');
    const earn = await B.waitFor("document.querySelector('[data-testid=crm-detail] input[name=receipt_id]')");
    const noHist = await B.ev("![...document.querySelectorAll('[data-testid=crm-detail] button')].some(b => b.textContent.includes('Lịch sử đồng ý'))");
    return hidden && earn && noHist ? 'đúng phân quyền' : false;
  });

  await step('điện thoại 390 px: chi tiết khách hàng và chiến dịch', async () => {
    await login('quanly_kv1');
    await B.viewport({ w: 390, h: 844, mobile: true });
    await goPage('crm_customers');
    await B.waitFor("document.querySelector('[data-page=crm_customers] tr.clickable')");
    await clickText('[data-page="crm_customers"]', NAME, 'tr.clickable');
    await B.waitFor("document.querySelector('[data-testid=crm-detail]')");
    await shot('mobile-chi-tiet');
    await B.click('dialog.modal .modal-head button');
    await goPage('crm_campaigns');
    await sleep(500);
    await shot('mobile-chien-dich');
    const overflow = await B.ev('document.documentElement.scrollWidth > window.innerWidth + 2');
    await B.viewport({ w: 1366, h: 860, mobile: false });
    return !overflow ? 'không tràn ngang' : false;
  });
};
