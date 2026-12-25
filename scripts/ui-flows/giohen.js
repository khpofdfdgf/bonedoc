// Kịch bản giờ đặt lịch: quản lý đặt giờ mở/đóng cửa và nghỉ trưa trên Bảng lịch bác sĩ.
//   node scripts/ui-check.js --build --entries index --users none --flow scripts/ui-flows/giohen.js --out "$env:KIROCREW_SCRATCH\giohen"
module.exports = async ({ B, base, step, shot, login }) => {
  const setVal = (sel, v) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)});
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await step('quản lý đặt giờ mở cửa, đóng cửa và nghỉ trưa', async () => {
    await B.viewport({ w: 1366, h: 900, mobile: false });
    await login('quanly_kv1');
    await B.goto(base + '/quan-ly#doctor_busy');
    if (!(await B.waitFor("document.querySelector('[data-page=doctor_busy] #booking-hours')", 15000))) throw new Error('không thấy khung giờ đặt lịch');
    await setVal('#booking-hours input[name=open_time]', '08:00');
    await setVal('#booking-hours input[name=close_time]', '17:00');
    await setVal('#booking-hours input[name=lunch_start]', '11:30');
    await setVal('#booking-hours input[name=lunch_end]', '13:00');
    await B.click('#booking-hours button[type=submit]');
    const ok = await B.waitFor("(() => { const t = (document.querySelector('#toast') || {}).textContent || ''; return /Đã lưu giờ đặt lịch/.test(t); })()", 10000);
    if (!ok) throw new Error('không lưu được giờ đặt lịch');
    await B.goto(base + '/quan-ly#doctor_busy');
    const v = await B.waitFor("document.querySelector('#booking-hours input[name=open_time]') && document.querySelector('#booking-hours input[name=open_time]').value === '08:00'", 10000);
    if (!v) throw new Error('giờ mở cửa không được giữ sau khi tải lại');
    await shot('gio-dat-lich');
    return '08:00 - 17:00, nghỉ 11:30 - 13:00';
  });
};