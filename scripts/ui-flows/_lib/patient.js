// Tiện ích cho kịch bản giao diện app bệnh nhân (/app). Dùng trong scripts/ui-flows/<tên>.js:
//   const PA = require('./_lib/patient');
//   await PA.login(B, base, '0909000001', { full_name: 'Nguyễn Văn An', dob: '1990-05-01', gender: 'male' });
//   await PA.open(B, base, 'book');                       // mở màn hình #book, chờ [data-screen="book"]
//   const r = await PA.api(B, 'GET', '/api/patient/me');  // gọi API bằng phiên của trình duyệt -> { status, data }
// Mã OTP lấy từ mã thử máy chủ trả về (nhà cung cấp mô phỏng), hiện ở [data-dev-code].

// Đặt giá trị cho ô nhập kiểu React (ô ngày, ô chọn...) rồi phát sự kiện input/change.
async function setValue(B, sel, value) {
  const ok = await B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false;
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(String(value))});
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  if (!ok) throw new Error('Không thấy ô nhập: ' + sel);
}

async function api(B, method, url, body) {
  return B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' },
    body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
}

// Đăng xuất phiên app cũ (nếu có), đăng nhập bằng SĐT hoặc email (một ô) + mã thử, hoàn tất đăng ký nếu là tài khoản mới.
async function login(B, base, ident, person = { full_name: 'Bệnh Nhân Kịch Bản', dob: '1990-01-15', gender: 'female' }) {
  await B.goto(base + '/app');
  await api(B, 'POST', '/api/patient/auth/logout', {});
  await B.goto(base + '/app#home');
  await reload(B);   // B.goto cùng địa chỉ chỉ đổi #: tải lại để app thấy đã đăng xuất
  if (!(await B.waitFor("document.querySelector('.pa-login input[name=id]')", 15000))) throw new Error('Không thấy màn hình đăng nhập app');
  await B.type('.pa-login input[name=id]', ident);
  await B.click('.pa-login button[type=submit]');
  const code = await B.waitFor("document.querySelector('[data-dev-code]')?.dataset.devCode", 10000);
  if (!code) throw new Error('Không thấy mã thử (máy chủ phải ở chế độ OTP mô phỏng): ' + (await B.text('.pa-login')).slice(0, 200));
  await B.type('.pa-login .pa-otp', code);
  await B.settle(8000);
  const st = await B.waitFor("document.querySelector('.pa-tabs') ? 'home' : document.querySelector('.pa-terms') ? 'onboard' : (document.querySelector('.pa-login .pa-err')||{}).textContent", 15000);
  if (st === 'home') return 'home';
  if (st !== 'onboard') throw new Error('Đăng nhập không được: ' + st);
  if (await B.exists('.pa-form input[autocomplete=name]')) {
    await B.type('.pa-form input[autocomplete=name]', person.full_name);
    await setValue(B, '.pa-form input[type=date]', person.dob);
    await setValue(B, '.pa-form select', person.gender);
  }
  await B.click('.pa-check input[type=checkbox]');
  await B.click('.pa-form button[type=submit]');
  if (!(await B.waitFor("document.querySelector('.pa-tabs')", 15000))) throw new Error('Không vào được trang chủ sau khi hoàn tất đăng ký: ' + (await B.text('.pa-form')).slice(0, 300));
  return 'onboarded';
}

// Mở màn hình #key (tham số tùy chọn) và chờ nó hiện.
async function open(B, base, key, params) {
  const q = params ? '?' + new URLSearchParams(params).toString() : '';
  await B.goto(`${base}/app#${key}${q}`);
  await reload(B);
  return B.waitFor(`document.querySelector('[data-screen="${key}"] .pa-screen, [data-screen="${key}"] .pa-empty')`, 15000);
}

// Bấm nút/liên kết có chữ chứa text trong vùng root (mặc định cả trang).
async function clickText(B, text, root = 'body') {
  const ok = await B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(root + ' button, ' + root + ' a, ' + root + ' [role=option]')})]
    .find((x) => x.textContent.trim().includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
  if (!ok) throw new Error(`Không thấy nút "${text}"`);
  await B.settle(8000);
}

const mobile = (B, on = true) => B.viewport(on ? { w: 390, h: 844, mobile: true } : { w: 1366, h: 860, mobile: false });
// Tải lại trang (B.goto cùng địa chỉ chỉ đổi #, không tải lại dữ liệu /me).
async function reload(B) { await B.cdp('Page.reload'); await B.settle(8000); }

module.exports = { login, open, api, setValue, clickText, mobile, reload };
