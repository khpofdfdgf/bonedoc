// Kịch bản FX-U: thẻ "Sắp hết thuốc" của trang Tái khám (KB-26) và ô "Đơn dài ngày" của trang Khám bệnh.
//   node scripts/ui-check.js --build --pages followups,followups_recall,clin_exam --users none --flow scripts/ui-flows/fxu1.js --out "$env:KIROCREW_SCRATCH\fxu-fxu1"
module.exports = async ({ B, base, step, login, shot }) => {
  const page = async (k) => { await B.goto(base + '/quan-ly#' + k); return !!(await B.waitFor(`document.querySelector('[data-page="${k}"]')`)); };
  const clickText = async (txt) => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim().includes(${JSON.stringify(txt)})); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + txt);
    await new Promise((r) => setTimeout(r, 500));
  };
  const bodyHas = (t) => B.waitFor(`document.body.innerText.includes(${JSON.stringify(t)})`);

  await login('quanly_kv1');
  await step('followups: thẻ Sắp hết thuốc hiện bảng / lời báo trống và phần cấu hình cho quản lý', async () => {
    if (!(await page('followups'))) throw new Error('không mở được trang Tái khám');
    await clickText('Sắp hết thuốc');
    if (!(await bodyHas('Nhắc trước khi hết thuốc'))) throw new Error('thiếu phần cấu hình: ' + (await B.text('body')).slice(0, 300));
    if (!(await bodyHas('Chưa có đơn nào sắp hết thuốc')) && !(await bodyHas('Ngày hết thuốc'))) throw new Error('không thấy bảng hay lời báo trống');
    await shot('sap-het-thuoc-quan-ly');
    await clickText('Lịch tái khám');
    if (!(await bodyHas('Kênh thông báo cho người bệnh'))) throw new Error('quay lại danh sách tái khám lỗi');
  });
  await step('followups: quản lý lưu cấu hình số ngày nhắc trước', async () => {
    await clickText('Sắp hết thuốc');
    await B.ev(`(() => { const el = document.querySelector('input[aria-label="Số ngày nhắc trước"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '6'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await clickText('Lưu cấu hình');
    if (!(await bodyHas('Đã lưu cấu hình nhắc thuốc'))) throw new Error('không thấy lời báo đã lưu');
  });
  await login('tieptan_kv1');
  await step('followups: lễ tân thấy danh sách nhưng không có phần cấu hình', async () => {
    if (!(await page('followups'))) throw new Error('không mở được trang Tái khám');
    await clickText('Sắp hết thuốc');
    if (!(await bodyHas('Chưa có đơn nào sắp hết thuốc')) && !(await bodyHas('Ngày hết thuốc'))) throw new Error('lễ tân không xem được danh sách');
    if (await B.ev(`document.body.innerText.includes('Lưu cấu hình')`)) throw new Error('lễ tân không được thấy nút cấu hình');
    await shot('sap-het-thuoc-le-tan');
  });
  await login('bacsi_kv1');
  await step('clin_exam: trang Khám bệnh mở được (ô Đơn dài ngày nằm trong phiếu khám)', async () => {
    if (!(await page('clin_exam'))) throw new Error('không mở được trang Khám bệnh');
    await shot('kham-benh');
  });
};
