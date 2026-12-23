// Kịch bản lịch bận + chọn bác sĩ: bác sĩ Khu vực 1 xếp giờ bận cả ngày mai trên "Bảng lịch bác sĩ" (máy tính), bảng hiện giờ bận;
// phòng khám đã bật "Cho bệnh nhân chọn bác sĩ" (lichban-seed): app bệnh nhân (390 px) ngày mai thấy bác sĩ Khu vực 1 "Bận ngày này"
// (không bấm được), chọn bác sĩ khác, đặt được; cuối cùng bác sĩ xóa giờ bận trên bảng.
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/lichban-seed.js --flow scripts/ui-flows/lichban.js --out "$env:KIROCREW_SCRATCH\lichban"
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, shot, login }) => {
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return local(d); };
  const mondayOf = (s) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return local(d); };
  const tomorrow = dayPlus(1), otherWeek = mondayOf(tomorrow) !== mondayOf(dayPlus(0));
  const setInput = (sel, v) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)});
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const openBoard = async () => {
    await B.goto(base + '/quan-ly#doctor_busy');
    if (!(await B.waitFor("document.querySelector('[data-page=\"doctor_busy\"] #busy-add') && document.querySelector('#busy-board table')", 15000))) throw new Error('không mở được bảng lịch: ' + (await B.text('body')).slice(0, 300));
    if (otherWeek) { await B.click('#busy-next'); await B.waitFor(`document.querySelector('[data-day="${tomorrow}"]')`, 10000); }
  };
  let me = null, cell = '';

  await step('bác sĩ mở Bảng lịch bác sĩ: khung thêm giờ bận + bảng tuần', async () => {
    await B.viewport({ w: 1366, h: 900, mobile: false });
    await login('bacsi_kv1');
    await openBoard();
    me = await B.ev("fetch('/api/me', { headers: { 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' } }).then(r => r.json()).then(d => d.user.id)");
    cell = `[data-doctor="${me}"][data-day="${tomorrow}"]`;
    if (!(await B.exists(cell))) throw new Error('bảng không có ô của bác sĩ ngày mai');
    return 'bác sĩ #' + me;
  });

  await step('thêm giờ bận cả ngày mai: bảng hiện "Bận cả ngày" ở ô của mình, có nút xóa', async () => {
    await setInput('#busy-add input[name=date]', tomorrow);
    await B.click('#busy-add input[name=all_day]');
    await B.type('#busy-add input[name=note]', 'Hội thảo chuyên môn');
    await B.click('#busy-add button[type=submit]');
    const t = await B.waitFor(`(document.querySelector('${cell} [data-busy]') || {}).textContent`, 10000);
    if (!t || !/cả ngày/.test(t) || !/Hội thảo/.test(t)) throw new Error('bảng chưa có giờ bận: ' + (t || (await B.text('#busy-board')).slice(0, 400)));
    if (!(await B.exists(`${cell} [data-busy] button`))) throw new Error('không có nút xóa giờ bận của mình');
    await shot('bang-lich');
    return t.replace(/\s+/g, ' ');
  });

  await step('app bệnh nhân: ngày mai bác sĩ Khu vực 1 "Bận ngày này" (khóa), chọn bác sĩ khác -> giờ trống -> đặt được', async () => {
    await PA.mobile(B);
    await PA.login(B, base, '0909000377', { full_name: 'Nguyễn Văn Lịch Bận', dob: '1991-02-03', gender: 'male' });
    await PA.open(B, base, 'book_clinic', { code: 'PK001' });
    if (!(await B.waitFor("document.querySelectorAll('.dk-days .pa-chip').length > 1", 15000))) throw new Error('không hiện danh sách ngày: ' + (await B.text('[data-screen="book_clinic"]')).slice(0, 300));
    await B.ev("document.querySelectorAll('.dk-days .pa-chip')[1].click()");   // ngày mai
    const busyBtn = `.dk-doc[data-doctor="${me}"]`;
    const off = await B.waitFor(`(() => { const b = document.querySelector(${JSON.stringify(busyBtn)}); return b && b.disabled && /Bận ngày này/.test(b.textContent) ? b.querySelector('b').textContent : ''; })()`, 15000);
    if (!off) throw new Error('bác sĩ bận không bị khóa: ' + (await B.text('[data-screen="book_clinic"]')).slice(0, 500));
    if (!(await B.exists('.dk-doc[data-doctor="any"]'))) throw new Error('thiếu "Bác sĩ nào cũng được"');
    const other = await B.ev(`(() => { const b = [...document.querySelectorAll('.dk-doc[data-doctor]')].find((x) => x.dataset.doctor !== 'any' && x.dataset.doctor !== ${JSON.stringify(String(me))} && !x.disabled); if (!b) return ''; b.click(); return b.textContent; })()`);
    if (!other) throw new Error('không còn bác sĩ khác để chọn');
    if (!(await B.waitFor("document.querySelectorAll('.dk-slots .pa-chip').length > 0", 15000))) throw new Error('bác sĩ khác không có giờ trống: ' + (await B.text('[data-screen="book_clinic"]')).slice(-300));
    await shot('chon-bac-si-khac');
    await B.ev("document.querySelector('.dk-slots .pa-chip').click()");
    await B.ev("document.querySelector('.pa-check input[type=checkbox]').click()");
    await PA.clickText(B, 'Xác nhận đặt lịch');
    if (!(await B.waitFor("document.querySelector('.dk-ok .dk-code')", 15000))) throw new Error('chưa thấy màn hình thành công: ' + (await B.text('[data-screen="book_clinic"]')).slice(0, 300));
    const ok = await B.text('.dk-ok');
    if (ok.includes(off)) throw new Error('đặt nhầm bác sĩ đang bận (' + off + '): ' + ok.slice(0, 200));
    await shot('dat-duoc');
    return other.replace(/\s+/g, ' ');
  });

  await step('bác sĩ xóa giờ bận trên bảng (hỏi xác nhận) -> ô trở lại không còn giờ bận', async () => {
    await B.viewport({ w: 1366, h: 900, mobile: false });
    await login('bacsi_kv1');
    await openBoard();
    if (!(await B.waitFor(`document.querySelector('${cell} [data-busy] button')`, 10000))) throw new Error('không thấy giờ bận để xóa');
    await B.click(`${cell} [data-busy] button`);
    if (!(await B.waitFor("document.querySelector('button[form=ask-form]')", 10000))) throw new Error('không hỏi xác nhận');
    await B.click('button[form=ask-form]');
    if (!(await B.waitFor(`document.querySelector('${cell}') && !document.querySelector('${cell} [data-busy]')`, 10000))) throw new Error('giờ bận chưa bị xóa');
    return 'đã xóa';
  });
};
