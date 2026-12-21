// Kịch bản TT (Đợt 4): app Tiếp tân trên điện thoại 390 px.
//   $env:WEB_STAFF_SCREENS='me,tt_checkin,tt_queue,tt_appts,tt_patient,tt_register,tt_appt'
//   node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mtt-seed.js --flow scripts/ui-flows/mtt.js --out "$env:KIROCREW_SCRATCH\w4-TT\flow"
// Máy quét: dùng ô gõ tay của Scanner (nhóm QR làm camera). Bước thất bại: ném lỗi.
const ST = require('./_lib/staff');

const SC = '[data-screen="tt_checkin"]';
const CCCD = '079190005678||Võ Thị Quét Căn Cước|15031990|Nữ|12 Lê Lợi, Quận 1, TP Hồ Chí Minh|01012021';

module.exports = async ({ B, base, step, shot, login }) => {
  const S = global.__mtt;
  if (!S) throw new Error('thiếu dữ liệu seed (mtt-seed.js)');
  await ST.mobile(B);

  const noOverflow = async (what) => {
    const w = await B.ev('document.documentElement.scrollWidth');
    if (w > 392) throw new Error(`${what}: tràn ngang ${w}px`);
  };
  const waitText = async (sel, re, what, ms = 12000) => {
    if (!(await B.waitFor(`new RegExp(${JSON.stringify(re.source)}).test((document.querySelector(${JSON.stringify(sel)}) || {}).innerText || '')`, ms))) {
      throw new Error(`${what}: không thấy ${re} trong ${sel}: ` + (await B.text(sel)).slice(0, 300));
    }
  };
  // Gõ mã vào ô của Scanner rồi gửi (ô gõ tay luôn có).
  const scanType = async (root, text) => {
    await ST.setValue(B, `${root} .qr-scanner input`, text);
    if (await B.exists(`${root} .qr-scanner button[type=submit]`)) await B.click(`${root} .qr-scanner button[type=submit]`);
    else await B.press('Enter');
  };
  // Bấm nút có đúng chữ trong bảng trượt trên cùng (hộp hỏi lại của ask nằm ngoài màn hình)
  const clickSheet = async (text) => {
    const ok = await B.ev(`(() => { const sh = [...document.querySelectorAll('.pa-sheet')].pop(); if (!sh) return false;
      const b = [...sh.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy nút "${text}" trong bảng trượt`);
    await B.settle(8000);
  };
  // Chọn một chip (role=option) theo chữ
  const clickOpt = async (root, text) => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(root + ' [role=option]')})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (!b) return false; b.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy lựa chọn "${text}"`);
    await B.settle(8000);
  };
  const apptOf = async (code) => {
    const r = await ST.api(B, 'GET', `/api/reception/appointments?date=${S.day}`);
    return (r.data || []).find((a) => a.code === code);
  };

  await step('tiếp tân mở /m: vào app Tiếp tân, 4 tab, màn Check-in có ô quét', async () => {
    await ST.login(B, base, login, 'tieptan_kv1');
    const t = await B.text('.st-appbar');
    if (!/Tiếp tân/.test(t)) throw new Error('thanh app: ' + t);
    for (const k of ['tt_checkin', 'tt_queue', 'tt_appts', 'me']) if (!(await B.exists(`.pa-tabs a[href="#${k}"]`))) throw new Error('thiếu tab ' + k);
    await ST.open(B, base, 'tt_checkin');
    if (!(await B.exists(`${SC} .qr-scanner input`))) throw new Error('thiếu ô quét/gõ mã');
    await noOverflow('check-in');
    await shot('01-checkin');
    return t;
  });

  await step('gõ mã lịch hẹn (app) -> thẻ lịch hẹn -> tích đối chiếu giấy tờ -> Check-in có id_checked -> thấy số thứ tự', async () => {
    await B.ev("window.__ci = []; const f = window.fetch; window.fetch = function (u, o) { try { if (/checkin/.test(String(u))) window.__ci.push(String((o && o.body) || '')); } catch (e) { /* bỏ qua */ } return f.apply(this, arguments); }; 1");
    await scanType(SC, 'APPT:' + S.codes.app);
    if (!(await B.waitFor("document.querySelector('[data-result=\"appointment\"]')", 12000))) throw new Error('không ra thẻ lịch hẹn: ' + (await B.text(SC)).slice(0, 300));
    await waitText('[data-result="appointment"]', /Nguyễn Thị Lịch App/, 'thẻ lịch hẹn');
    await shot('02-the-lich-hen');
    await B.click('[data-result="appointment"] .tt-check input[type=checkbox]');
    await ST.clickText(B, 'Check-in', '[data-checkin]');
    if (!(await B.waitFor("document.querySelector('[data-ticket]')", 12000))) throw new Error('không thấy số thứ tự: ' + (await B.text(SC)).slice(0, 300));
    const no = await B.ev("document.querySelector('[data-ticket]').getAttribute('data-ticket')");
    if (!/^[A-Z]*\d{3}$/.test(no || '')) throw new Error('số thứ tự lạ: ' + no);
    const body = await B.ev('window.__ci.join("|")');
    if (!/"id_checked":true/.test(body)) throw new Error('check-in không gửi id_checked: ' + body);
    const a = await apptOf(S.codes.app);
    if (a?.status !== 'arrived') throw new Error('lịch hẹn chưa ở trạng thái đã đến: ' + a?.status);
    await noOverflow('số thứ tự');
    await shot('03-so-thu-tu');
    return 'số ' + no;
  });

  await step('mã lạ: báo lỗi rõ, không vỡ màn hình', async () => {
    await scanType(SC, 'khong-phai-ma');
    await waitText(SC, /Không nhận ra|Không thấy/, 'mã lạ');
    return (await B.text(SC)).slice(0, 80);
  });

  await step('lịch hẹn hôm nay: danh sách, lọc "Chờ xác nhận", lịch tự đặt online', async () => {
    await ST.open(B, base, 'tt_appts');
    if (!(await B.waitFor("document.querySelector('[data-appts]')", 12000))) throw new Error('không thấy danh sách: ' + (await B.text('[data-screen="tt_appts"]')).slice(0, 200));
    const n = await B.ev("document.querySelector('[data-appts]').getAttribute('data-appts')");
    if (+n < 3) throw new Error('thiếu lịch hẹn: ' + n);
    if (!(await B.exists('[data-wait-self]'))) throw new Error('thiếu nhắc lịch tự đặt chờ xác nhận');
    await clickOpt('[data-screen="tt_appts"]', 'Chờ xác nhận');
    const t = await B.text('[data-screen="tt_appts"]');
    if (!/Phạm Thị Đặt Online/.test(t) || /Nguyễn Thị Lịch App/.test(t)) throw new Error('lọc sai: ' + t.slice(0, 300));
    await noOverflow('lịch hẹn');
    await shot('04-lich-hen');
    return t.slice(0, 100);
  });

  await step('chi tiết lịch online: xác nhận lịch', async () => {
    await B.ev("document.querySelector('[data-appts] .pa-item').click()");
    if (!(await B.waitFor("document.querySelector('[data-appt]')", 12000))) throw new Error('không mở chi tiết');
    await waitText('[data-screen="tt_appt"]', /Chờ xác nhận/, 'trạng thái');
    await ST.clickText(B, 'Xác nhận lịch hẹn', '[data-screen="tt_appt"]');
    await waitText('[data-screen="tt_appt"]', /Đã xác nhận/, 'sau xác nhận');
    const a = await apptOf(S.codes.online);
    if (a?.status !== 'confirmed') throw new Error('máy chủ chưa ghi xác nhận: ' + a?.status);
    await shot('05-lich-online-xac-nhan');
    return 'đã xác nhận';
  });

  await step('check-in lịch online chưa có hồ sơ: chọn hồ sơ bằng tìm kiếm rồi check-in', async () => {
    if (!(await B.exists('[data-picker]'))) throw new Error('thiếu ô chọn hồ sơ cho lịch online');
    await B.type('[data-picker] input', 'Trần Văn');
    if (!(await B.waitFor("document.querySelector('[data-picker] .pa-item')", 12000))) throw new Error('không tìm thấy bệnh nhân');
    await B.ev("document.querySelector('[data-picker] .pa-item').click()");
    await waitText('[data-checkin]', /Gắn với hồ sơ/, 'đã chọn hồ sơ');
    await B.click('[data-checkin] .tt-check input[type=checkbox]');
    await ST.clickText(B, 'Check-in', '[data-checkin]');
    if (!(await B.waitFor("document.querySelector('[data-ticket]')", 12000))) throw new Error('không cấp được số: ' + (await B.text('[data-screen="tt_appt"]')).slice(0, 300));
    const a = await apptOf(S.codes.online);
    if (a?.status !== 'arrived' || !a.patient_id) throw new Error('lịch online chưa gắn hồ sơ/đã đến: ' + JSON.stringify(a));
    await shot('06-online-so-thu-tu');
    return 'ok';
  });

  await step('hàng chờ: chọn phòng, gọi số tiếp, gọi lại, bỏ về có lý do', async () => {
    await ST.open(B, base, 'tt_queue');
    if (!(await B.waitFor("document.querySelector('[data-queue]')", 12000))) throw new Error('không thấy hàng chờ: ' + (await B.text('[data-screen="tt_queue"]')).slice(0, 200));
    const n = await B.ev("+document.querySelector('[data-queue]').getAttribute('data-queue')");
    if (n < 4) throw new Error('hàng chờ thiếu người: ' + n);
    await clickOpt('[data-screen="tt_queue"]', S.room);
    await ST.clickText(B, 'Gọi số tiếp', '[data-screen="tt_queue"]');
    if (!(await B.waitFor("document.querySelector('[data-called]')", 12000))) throw new Error('không thấy số vừa gọi');
    const called = await B.ev("document.querySelector('[data-called]').getAttribute('data-called')");
    await noOverflow('hàng chờ');
    await shot('07-hang-cho-goi-so');
    // mở dòng "Đã gọi" -> Gọi lại
    await B.ev("[...document.querySelectorAll('[data-queue] .pa-item')].find((x) => /Đã gọi/.test(x.textContent)).click()");
    await ST.clickText(B, 'Gọi lại', '[data-queue-actions]');
    const calls = (await ST.api(B, 'GET', '/api/reception/queue/calls')).data || [];
    if (!calls.some((c) => c.kind === 'recall')) throw new Error('chưa có lần gọi lại: ' + JSON.stringify(calls).slice(0, 200));
    // bỏ về một người đang chờ
    await B.ev("[...document.querySelectorAll('[data-queue] .pa-item')].find((x) => /Chờ khám/.test(x.textContent)).click()");
    await ST.clickText(B, 'Bỏ về', '[data-queue-actions]');
    await ST.setValue(B, '[data-queue-actions] textarea', 'Bệnh nhân có việc gấp phải về');
    await shot('08-bo-ve');
    await ST.clickText(B, 'Xác nhận bỏ về', '[data-queue-actions]');
    await clickSheet('Bỏ về');
    await waitText('[data-screen="tt_queue"]', /Đã xong \/ bỏ về/, 'mục bỏ về');
    return `đã gọi ${called}`;
  });

  await step('quét CCCD (gõ tay) -> Đăng ký mới điền sẵn -> đồng ý -> hồ sơ -> Đăng ký khám -> số thứ tự', async () => {
    await ST.open(B, base, 'tt_checkin');
    await scanType(SC, CCCD);
    if (!(await B.waitFor("document.querySelector('[data-result=\"cccd\"]')", 12000))) throw new Error('không ra thẻ CCCD: ' + (await B.text(SC)).slice(0, 300));
    const card = await B.text('[data-result="cccd"]');
    if (/không hợp lệ|Không đọc được|không nhận ra/i.test(card) || !/Võ Thị Quét Căn Cước/.test(card)) throw new Error('CCCD không đọc được: ' + card.slice(0, 300));
    await shot('09-cccd');
    await ST.clickText(B, 'Đăng ký mới', '[data-result="cccd"]');
    if (!(await B.waitFor("document.querySelector('[data-screen=\"tt_register\"] input[aria-label=\"Họ và tên\"]')", 12000))) throw new Error('không mở màn đăng ký');
    const name = await B.ev("document.querySelector('[aria-label=\"Họ và tên\"]').value");
    const dob = await B.ev("document.querySelector('[aria-label=\"Ngày sinh\"]').value");
    if (name !== 'Võ Thị Quét Căn Cước' || dob !== '1990-03-15') throw new Error(`không điền sẵn từ CCCD: ${name} / ${dob}`);
    await ST.setValue(B, '[aria-label="Số điện thoại"]', '0912000499');
    await shot('10-dang-ky');
    await B.click('[data-screen="tt_register"] .tt-check input[type=checkbox]');
    await ST.clickText(B, 'Đăng ký', '[data-screen="tt_register"] form');
    if (!(await B.waitFor("document.querySelector('[data-visit-form]')", 15000))) throw new Error('không sang bước đăng ký khám: ' + (await B.text('[data-screen]')).slice(0, 300));
    await ST.setValue(B, '[data-visit-form] select', S.room);
    await ST.clickText(B, 'Đăng ký', '.pa-sheet-foot');
    if (!(await B.waitFor("document.querySelector('.pa-sheet [data-ticket]')", 15000))) throw new Error('không cấp được số: ' + (await B.text('.pa-sheet')).slice(0, 300));
    await shot('11-dang-ky-kham');
    return 'ok';
  });

  await step('hồ sơ bệnh nhân: thông tin cơ bản, dị ứng chỉ là cảnh báo (không lộ chi tiết), mục liên kết app', async () => {
    await ST.open(B, base, 'tt_patient', { id: S.patients.search.id });
    await waitText('[data-screen="tt_patient"]', /Trần Văn Tìm Kiếm/, 'hồ sơ');
    const t = await B.text('[data-screen="tt_patient"]');
    if (/Penicillin/.test(t)) throw new Error('lộ chi tiết dị ứng cho tiếp tân');
    if (!/dị ứng/i.test(t)) throw new Error('thiếu cảnh báo có khai dị ứng');
    await noOverflow('hồ sơ');
    await shot('12-ho-so');
    return (await B.exists('[data-applink]')) ? 'có mục liên kết app' : 'không có mục liên kết app (chế độ một phòng khám)';
  });

  await step('liên kết app: mở bảng, gõ mã "Mã của tôi" vào ô quét, gửi yêu cầu (nếu có nền tảng)', async () => {
    if (!(await B.exists('[data-applink]'))) return 'bỏ qua: không có nền tảng app bệnh nhân';
    await ST.clickText(B, 'Liên kết tài khoản app', '[data-screen="tt_patient"] [data-applink]');
    if (!(await B.waitFor("document.querySelector('.pa-sheet .qr-scanner input')", 8000))) throw new Error('thiếu ô quét trong bảng liên kết');
    await scanType('.pa-sheet', 'PALINK:ZZZZZZ');
    await B.click('.pa-sheet .tt-check input[type=checkbox]');
    await shot('13-lien-ket-app');
    const val = await B.ev("document.querySelector('.pa-sheet [aria-label=\"Mã của tôi\"]').value");
    if (val !== 'ZZZZZZ') throw new Error('mã không được cắt tiền tố PALINK: ' + val);
    await clickSheet('Gửi yêu cầu theo mã');
    await B.waitFor("document.querySelector('.pa-sheet .tt-err, .pa-sheet [role=status]')", 8000);
    return (await B.text('.pa-sheet')).slice(0, 160);
  });
};
