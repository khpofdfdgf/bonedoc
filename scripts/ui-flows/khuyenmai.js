// Kịch bản khuyến mãi có điều kiện + hoa hồng KTV có ngưỡng:
//  - Quản lý tạo chương trình "chỉ nhóm Xét nghiệm, bậc 300k giảm 10% / 1 triệu giảm 20%, tự áp dụng" ở Chiến dịch > Khuyến mãi và voucher;
//    bảng hiện thẻ "Tự áp dụng" và cột Điều kiện.
//  - Kế toán thêm quy tắc hoa hồng "Người thực hiện, chỉ KTV, nhóm Xét nghiệm, 5%, ngưỡng 20 triệu" ở Lương > Thành phần & hoa hồng.
//   node scripts/ui-check.js --build --users none --flow scripts/ui-flows/khuyenmai.js --out "$env:KIROCREW_SCRATCH\khuyenmai"
module.exports = async ({ B, base, step, shot, login }) => {
  const sfx = String(Date.now()).slice(-5);
  const tab = (txt) => B.ev(`(() => { const b = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.includes(${JSON.stringify(txt)})); if (!b) return false; b.click(); return true; })()`);
  const check = (sel) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; if (!el.checked) el.click(); return true; })()`);
  await B.viewport({ w: 1366, h: 900, mobile: false });

  await step('quản lý tạo chương trình: nhóm Xét nghiệm, bậc giảm, tự áp dụng', async () => {
    await login('quanly_kv1');
    await B.goto(base + '/quan-ly#crm_campaigns');
    if (!(await B.waitFor("document.querySelector('[data-page=crm_campaigns] [role=tab]')", 15000))) throw new Error('không mở được trang Chiến dịch');
    if (!(await tab('Khuyến mãi và voucher'))) throw new Error('không thấy tab Khuyến mãi');
    if (!(await B.waitFor("document.querySelector('form[data-form=promo] input[name=tiers]')", 10000))) throw new Error('form chưa có ô bậc giảm: ' + (await B.text('[data-page=crm_campaigns]')).slice(0, 300));
    await B.type('form[data-form=promo] input[name=name]', 'XN bậc ' + sfx);
    await B.type('form[data-form=promo] input[name=tiers]', '300000:10, 1000000:20');
    if (!(await check('form[data-form=promo] input[name=cat_lab]')) || !(await check('form[data-form=promo] input[name=auto]'))) throw new Error('thiếu ô chọn nhóm / tự áp dụng');
    await B.click('form[data-form=promo] button[type=submit]');
    const row = await B.waitFor(`(() => { const tr = [...document.querySelectorAll('[data-page=crm_campaigns] table tbody tr')].find((x) => x.textContent.includes('XN bậc ${sfx}')); return tr ? tr.innerText : ''; })()`, 10000);
    if (!row) throw new Error('bảng chưa có chương trình mới');
    if (!/Tự áp dụng/.test(row) || !/Xét nghiệm/.test(row) || !/Bậc/.test(row)) throw new Error('dòng thiếu điều kiện: ' + row.replace(/\s+/g, ' '));
    await shot('khuyen-mai');
    return row.replace(/\s+/g, ' ').slice(0, 160);
  });

  await step('kế toán thêm quy tắc hoa hồng KTV có ngưỡng', async () => {
    await login('ketoan_kv1');
    await B.goto(base + '/quan-ly#hr_payroll?sec=config');
    if (!(await B.waitFor("document.querySelector('#rule-form select[name=role]')", 15000))) throw new Error('không thấy form quy tắc hoa hồng: ' + (await B.text('body')).slice(0, 300));
    await B.select('#rule-form select[name=role]', 'performer');
    await B.select('#rule-form select[name=staff_role]', 'technician');
    await B.select('#rule-form select[name=category]', 'lab');
    await B.type('#rule-form input[name=name]', 'KTV XN ' + sfx);
    await B.type('#rule-form input[name=value]', '0.05');
    await B.type('#rule-form input[name=min_total]', '20000000');
    await B.click('#rule-form button[type=submit]');
    const row = await B.waitFor(`(() => { const tr = [...document.querySelectorAll('table tbody tr')].find((x) => x.textContent.includes('KTV XN ${sfx}')); return tr ? tr.innerText : ''; })()`, 10000);
    if (!row) throw new Error('bảng chưa có quy tắc mới');
    if (!/Người thực hiện/.test(row) || !/Kỹ thuật viên/.test(row) || !/Xét nghiệm/.test(row) || !/20\.000\.000/.test(row)) throw new Error('dòng quy tắc thiếu thông tin: ' + row.replace(/\s+/g, ' '));
    await shot('hoa-hong-ktv');
    return row.replace(/\s+/g, ' ').slice(0, 160);
  });
};
