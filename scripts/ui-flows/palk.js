// Kịch bản nhóm LK (Đợt 3, 390 px): liên kết hồ sơ phòng khám với tài khoản app bệnh nhân.
//   A: tiếp tân in phiếu nhận hồ sơ (mã + QR) -> bệnh nhân nhận hồ sơ trên app (mã, ngày sinh, OTP) -> hiện ở "Phòng khám đã liên kết"
//   B: bệnh nhân mở "Mã của tôi" -> tiếp tân gửi yêu cầu (đã đối chiếu giấy tờ) -> bệnh nhân đồng ý -> hiện liên kết M1; tiếp tân thấy "Đã liên kết"
//   + các màn hình tài khoản: hồ sơ người nhà, thông báo, bảo mật, quyền riêng tư (xuất dữ liệu), điều khoản.
//   node scripts/ui-check.js --build --entries patient,index --pages patients,pa_links --users none --flow scripts/ui-flows/palk.js --out "$env:KIROCREW_SCRATCH\w3-LK\flow"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const PA = require('./_lib/patient');

module.exports = async ({ B, base, step, login, shot, sleep }) => {
  const stamp = String(Date.now()).slice(-6);
  const N1 = 'Nguyễn Văn Nhận' + stamp, N2 = 'Trần Thị Đồng' + stamp;
  const PH1 = '0909' + stamp.slice(0, 2) + '0101', PH2 = '0909' + stamp.slice(0, 2) + '0202';       // SĐT tài khoản app (khác SĐT phòng khám)
  const CLINIC_PH1 = '0912' + stamp.slice(0, 6), CLINIC_PH2 = '0913' + stamp.slice(0, 6);
  const DOB = '1990-05-01';
  const apiCall = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const clickText = async (txt, scope = 'body') => {
    const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button, ' + scope + ' a')})].find(x => x.textContent.trim().includes(${JSON.stringify(txt)}) && !x.disabled); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + txt);
    await B.settle(8000);
  };
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };
  const mkPatient = async (name, phone) => {
    const r = await apiCall('POST', '/api/reception/patients', { full_name: name, dob: DOB, gender: 'female', phone, consent: true });
    need(r.status === 200 && r.data.created, 'tạo bệnh nhân: ' + JSON.stringify(r));
    return r.data;
  };
  // Mở trang bệnh nhân của tiếp tân, tìm đúng tên (một kết quả thì tự mở chi tiết)
  const openPatient = async (name) => {
    await B.goto(base + '/quan-ly#patients');
    need(await B.waitFor("document.querySelector('[data-page=patients]')"), 'không mở được trang Bệnh nhân');
    await B.type('[data-page=patients] form.toolbar input', name);
    await B.press('Enter');
    need(await B.waitFor("document.body.innerText.includes('Liên kết tài khoản app bệnh nhân')", 15000), 'không thấy khung Liên kết tài khoản app');
  };

  // Đăng nhập staff xóa cookie của bệnh nhân (cùng trình duyệt), nên mỗi lần quay lại app phải đăng nhập OTP. Máy chủ giới hạn gửi lại OTP
  // cùng số 60 giây: chờ đủ rồi mới đăng nhập (không đổi cấu hình máy chủ).
  const lastOtp = {};
  const patientLogin = async (phone, person) => {
    const wait = (lastOtp[phone] || 0) + 62000 - Date.now();
    if (wait > 0) await sleep(wait);
    await B.goto(base + '/app');
    await PA.api(B, 'POST', '/api/patient/auth/logout', {});   // phiên cũ của bệnh nhân khác (cùng trình duyệt)
    await PA.reload(B);
    const r = await PA.login(B, base, phone, person);
    lastOtp[phone] = Date.now();
    return r;
  };
  await PA.mobile(B);

  // ---------- Cách A ----------
  let code1 = null;
  await login('tieptan_kv1');
  await step('A1: tiếp tân mở bệnh nhân, bấm "In phiếu nhận hồ sơ" -> phiếu có mã + QR', async () => {
    await mkPatient(N1, CLINIC_PH1);
    await openPatient(N1);
    need(await B.ev("!!document.querySelector('[data-applink=none]')"), 'khung phải báo Chưa liên kết');
    // chặn cửa sổ in: lấy HTML phiếu để kiểm tra
    await B.ev(`(() => { window.__slip = ''; window.open = () => ({ document: { write: (h) => { window.__slip += h; }, close() {} }, focus() {}, print() {} }); })()`);
    await clickText('In phiếu nhận hồ sơ');
    const html = await B.waitFor('window.__slip && window.__slip.length > 100 ? window.__slip : false', 10000);
    need(html, 'không thấy nội dung phiếu in');
    const m = /PK001-[A-HJ-NP-Z2-9]{12}/.exec(html);
    need(m, 'phiếu không có mã nhận hồ sơ');
    need(html.includes('<svg') && html.includes('PHIẾU NHẬN HỒ SƠ') && html.includes(N1), 'phiếu thiếu QR/tiêu đề/tên bệnh nhân');
    code1 = m[0];
    await shot('a1-tiep-tan-khung-lien-ket');
    return code1;
  });

  await step('A2: bệnh nhân đăng nhập app, nhập mã -> ngày sinh + OTP -> đã liên kết', async () => {
    await patientLogin(PH1, { full_name: N1, dob: DOB, gender: 'female' });
    await PA.open(B, base, 'link_claim', { c: code1 });
    need((await B.ev("document.querySelector('[data-screen=link_claim] input[aria-label=\"Mã nhận hồ sơ\"]').value")) === code1, 'mã trên QR chưa được điền sẵn');
    await shot('a2-nhap-ma');
    await clickText('Tiếp tục', '[data-screen=link_claim]');
    need(await B.waitFor("document.querySelector('[data-dev-code]')", 10000), 'không sang bước xác minh (thiếu mã thử): ' + (await B.text('[data-screen=link_claim]')).slice(0, 200));
    const t = await B.text('[data-screen=link_claim]');
    need(/\*/.test(t) && !t.includes(N1), 'tên phải được che bớt: ' + t.slice(0, 200));
    // sai ngày sinh trước: báo lỗi, còn lượt
    await B.type('[data-screen=link_claim] input[aria-label="Ngày sinh"]', '02/05/1990');
    const dev = await B.ev("document.querySelector('[data-dev-code]').dataset.devCode");
    await B.type('[data-screen=link_claim] .pa-otp', dev);
    await clickText('Liên kết hồ sơ', '[data-screen=link_claim]');
    need(await B.waitFor("document.querySelector('[data-screen=link_claim]').innerText.includes('còn 4 lần')", 8000), 'không báo sai ngày sinh: ' + (await B.text('[data-screen=link_claim]')).slice(0, 300));
    await shot('a2-sai-ngay-sinh');
    await B.type('[data-screen=link_claim] input[aria-label="Ngày sinh"]', '01/05/1990');
    await clickText('Liên kết hồ sơ', '[data-screen=link_claim]');
    need(await B.waitFor("document.body.innerText.includes('Đã liên kết hồ sơ với')", 10000), 'chưa liên kết: ' + (await B.text('[data-screen=link_claim]')).slice(0, 300));
    await shot('a2-da-lien-ket');
    return 'đã liên kết';
  });

  await step('A3: "Phòng khám đã liên kết" hiện liên kết (M0, tự nhận bằng mã)', async () => {
    await PA.open(B, base, 'links');
    need(await B.waitFor("document.querySelector('[data-screen=links]').innerText.includes('Tự nhận bằng mã')", 10000), 'không thấy liên kết: ' + (await B.text('[data-screen=links]')).slice(0, 300));
    const t = await B.text('[data-screen=links]');
    need(/Đã xác minh SĐT/.test(t), 'thiếu mức xác minh M0');
    await shot('a3-phong-kham-da-lien-ket');
    return 'ok';
  });

  // ---------- Cách B ----------
  let my = null;
  await step('B1: bệnh nhân mở "Mã của tôi" (mã 6 ký tự + QR + đếm ngược)', async () => {
    await patientLogin(PH2, { full_name: N2, dob: DOB, gender: 'female' });
    await PA.open(B, base, 'my_code');
    my = await B.waitFor("document.querySelector('[data-code]')?.dataset.code", 10000);
    need(/^[A-HJ-NP-Z2-9]{6}$/.test(my || ''), 'không thấy mã của tôi');
    need(await B.exists('[data-screen=my_code] .lk-qr svg'), 'thiếu QR');
    need(/Còn hiệu lực \d+:\d\d/.test(await B.text('[data-screen=my_code]')), 'thiếu đếm ngược');
    await shot('b1-ma-cua-toi');
    return my;
  });

  await login('tieptan_kv1');
  await step('A4: tiếp tân thấy hồ sơ "Đã liên kết (M0)", không còn nút in phiếu', async () => {
    await openPatient(N1);
    need(await B.waitFor("document.querySelector('[data-applink=linked]')", 8000), 'khung chưa báo Đã liên kết');
    const t = await B.text('[data-applink=linked]');
    need(/M0/.test(t), 'thiếu M0: ' + t);
    need(!(await B.ev("[...document.querySelectorAll('button')].some(b => b.textContent.includes('In phiếu nhận hồ sơ'))")), 'vẫn còn nút in phiếu');
    await shot('a4-tiep-tan-da-lien-ket');
    return t.slice(0, 100);
  });

  await step('B2: tiếp tân nhập mã của bệnh nhân, tích đã đối chiếu giấy tờ, gửi yêu cầu', async () => {
    await mkPatient(N2, CLINIC_PH2);
    await openPatient(N2);
    await clickText('Liên kết tài khoản app');
    need(await B.waitFor("document.querySelector('form[aria-label=\"Gửi yêu cầu liên kết\"]')", 8000), 'không mở form gửi yêu cầu');
    await B.type('form[aria-label="Gửi yêu cầu liên kết"] input[aria-label="Mã của tôi"]', my);
    await B.click('form[aria-label="Gửi yêu cầu liên kết"] input[type=checkbox]');
    await shot('b2-tiep-tan-gui-yeu-cau');
    await clickText('Gửi yêu cầu', 'form[aria-label="Gửi yêu cầu liên kết"]');
    need(await B.waitFor("document.body.innerText.includes('Đã gửi. Nhờ bệnh nhân')", 10000), 'chưa gửi được yêu cầu: ' + (await B.text('[data-page=patients]')).slice(-400));
    need(await B.waitFor("document.body.innerText.includes('Đang chờ bệnh nhân đồng ý')", 10000), 'không hiện trạng thái đang chờ');
    await shot('b2-da-gui');
    return 'đã gửi';
  });

  await step('B3: bệnh nhân thấy yêu cầu và bấm Đồng ý -> liên kết M1', async () => {
    await patientLogin(PH2, { full_name: N2, dob: DOB, gender: 'female' });
    await PA.open(B, base, 'link_requests');
    need(await B.waitFor("document.querySelector('[data-request]')", 10000), 'không thấy yêu cầu: ' + (await B.text('[data-screen=link_requests]')).slice(0, 200));
    const t = await B.text('[data-screen=link_requests]');
    need(/Đã đối chiếu giấy tờ/.test(t) && /Tiếp tân/.test(t) && !t.includes(N2), 'yêu cầu thiếu thông tin/hoặc lộ tên đầy đủ: ' + t.slice(0, 300));
    await shot('b3-yeu-cau');
    await clickText('Đồng ý', '[data-screen=link_requests]');
    need(await B.waitFor("document.querySelector('[data-screen=link_requests]').innerText.includes('Đã liên kết hồ sơ với')", 10000), 'chưa đồng ý được');
    await PA.open(B, base, 'links');
    need(await B.waitFor("document.querySelector('[data-screen=links]').innerText.includes('Đã đối chiếu giấy tờ')", 10000), 'không thấy liên kết M1: ' + (await B.text('[data-screen=links]')).slice(0, 300));
    await shot('b3-lien-ket-m1');
    return 'M1';
  });

  // ---------- Màn hình tài khoản ----------
  await step('Tài khoản: account, hồ sơ người nhà, thông báo, bảo mật, quyền riêng tư, điều khoản', async () => {
    await PA.open(B, base, 'account');
    let t = await B.text('[data-screen=account]');
    need(/Mã của tôi/.test(t) && /Bảo mật/.test(t) && /Điều khoản/.test(t) && /Đăng xuất/.test(t), 'account thiếu mục: ' + t.slice(0, 300));
    await shot('c1-tai-khoan');
    // thêm hồ sơ con
    await PA.open(B, base, 'profile_edit');
    const setSel = (idx, val) => B.ev(`(() => { const s = document.querySelectorAll('[data-screen=profile_edit] select')[${idx}]; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(val)}); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await setSel(0, 'child');
    await B.type('[data-screen=profile_edit] input[autocomplete=off]', 'Trần Bé Đồng');
    await PA.setValue(B, '[data-screen=profile_edit] input[type=date]', '2019-03-03');
    await setSel(1, 'male');
    await B.click('[data-screen=profile_edit] input[type=checkbox]');
    await shot('c2-them-ho-so');
    await clickText('Thêm hồ sơ', '[data-screen=profile_edit]');
    need(await B.waitFor("document.querySelector('[data-screen=profiles]')?.innerText.includes('Trần Bé Đồng')", 10000), 'chưa thêm được hồ sơ người nhà: ' + (await B.text('[data-screen=profile_edit]')).slice(0, 200));
    await shot('c3-ho-so');
    // thông báo
    await PA.open(B, base, 'notifications');
    t = await B.text('[data-screen=notifications]');
    need(/Đã liên kết hồ sơ với/.test(t) || /muốn liên kết/.test(t), 'hộp thư thiếu thông báo liên kết: ' + t.slice(0, 200));
    await shot('c4-thong-bao');
    await PA.open(B, base, 'security');
    need(/Thiết bị này/.test(await B.text('[data-screen=security]')), 'bảo mật thiếu thiết bị hiện tại');
    await shot('c5-bao-mat');
    await PA.open(B, base, 'privacy');
    need(/Xóa tài khoản/.test(await B.text('[data-screen=privacy]')), 'quyền riêng tư thiếu mục xóa');
    await shot('c6-quyen-rieng-tu');
    await PA.open(B, base, 'terms');
    need((await B.text('[data-screen=terms]')).length > 200, 'điều khoản trống');
    // thẻ trang chủ: chưa liên kết hồ sơ con -> gợi ý nhận hồ sơ
    await PA.open(B, base, 'home');
    await shot('c7-trang-chu');
    return 'ok';
  });

  await step('Xuất dữ liệu cần xác nhận lại bằng OTP (403 need_elevation)', async () => {
    const ex = await PA.api(B, 'POST', '/api/patient/account/export', {});
    need(ex.status === 403 && ex.data.need_elevation, 'xuất dữ liệu phải đòi xác nhận lại: ' + JSON.stringify(ex));
    const del = await PA.api(B, 'POST', '/api/patient/account/delete', { confirm: 'XOA' });
    need(del.status === 403 && del.data.need_elevation, 'xóa tài khoản phải đòi xác nhận lại: ' + JSON.stringify(del));
    return 'ok';
  });

  await login('tieptan_kv1');
  await step('B4: tiếp tân thấy "Đã liên kết (M1)"; trang "Liên kết app bệnh nhân" liệt kê yêu cầu + liên kết', async () => {
    await openPatient(N2);
    need(await B.waitFor("document.querySelector('[data-applink=linked]')", 8000), 'khung chưa báo Đã liên kết');
    need(/M1/.test(await B.text('[data-applink=linked]')), 'thiếu M1');
    await B.goto(base + '/quan-ly#pa_links');
    need(await B.waitFor("document.querySelector('[data-page=pa_links]')", 15000), 'không mở trang pa_links');
    need(await B.waitFor("document.querySelector('[data-page=pa_links]').innerText.includes('Đã đồng ý')", 10000), 'thiếu yêu cầu Đã đồng ý');
    const t = await B.text('[data-page=pa_links]');
    need(t.includes('M1') && t.includes('M0') && t.includes('Đang liên kết'), 'thiếu liên kết M0/M1: ' + t.slice(0, 400));
    await shot('b4-trang-pa-links');
    return 'ok';
  });


  await step('Bệnh nhân (A) hủy liên kết trên app: bấm hồ sơ phòng khám -> Hủy liên kết -> xác nhận', async () => {
    await patientLogin(PH1, { full_name: N1, dob: DOB, gender: 'female' });
    await PA.open(B, base, 'links');
    need(await B.waitFor("document.querySelector('[data-screen=links] .pa-item')", 10000), 'không thấy liên kết');
    await B.click('[data-screen=links] .pa-item');
    await B.waitFor("document.querySelector('.pa-sheet')", 5000);
    await PA.clickText(B, 'Hủy liên kết', '.pa-sheet');
    await B.waitFor("document.querySelectorAll('.pa-sheet').length > 1", 5000);
    await B.ev(`(() => { const s = [...document.querySelectorAll('.pa-sheet')].pop(); const b = [...s.querySelectorAll('button')].find((x) => x.textContent.includes('Hủy liên kết')); b.click(); return true; })()`);
    need(await B.waitFor("document.querySelector('[data-screen=links]').innerText.includes('Chưa liên kết phòng khám nào')", 10000), 'danh sách chưa trống sau khi hủy');
    await shot('c8-sau-khi-huy');
    const st = await PA.api(B, 'GET', '/api/patient/links');
    need(st.data.length === 0, 'liên kết còn: ' + JSON.stringify(st.data));
    return 'đã hủy';
  });
};
