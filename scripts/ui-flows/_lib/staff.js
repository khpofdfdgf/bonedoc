// Tiện ích cho kịch bản giao diện app nhân viên trên điện thoại (/m). Dùng trong scripts/ui-flows/<tên>.js:
//   const ST = require('./_lib/staff');
//   await ST.mobile(B);
//   await ST.login(B, base, login, 'bacsi_kv1');          // đăng nhập (hàm login của ui-check) rồi mở /m/
//   await ST.open(B, base, 'bs_queue');                    // mở màn hình #bs_queue, chờ [data-screen="bs_queue"]
//   const r = await ST.api(B, 'GET', '/api/clinical/queue');   // gọi API bằng phiên trình duyệt -> { status, data }
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const PA = require('./patient');

async function login(B, base, loginFn, user, code = 'PK001') {
  await loginFn(user, code);
  await B.goto(base + '/m/');
  await PA.reload(B);
  if (!(await B.waitFor("document.querySelector('.st-app')", 15000))) throw new Error('Không vào được app nhân viên /m: ' + (await B.text('body')).slice(0, 200));
}
async function open(B, base, key, params) {
  const q = params ? '?' + new URLSearchParams(params).toString() : '';
  await B.goto(`${base}/m/#${key}${q}`);
  await PA.reload(B);
  return B.waitFor(`document.querySelector('[data-screen="${key}"] .pa-screen, [data-screen="${key}"] .pa-empty')`, 15000);
}
// API nhân viên: cần X-Clinic (mã phòng khám đang dùng, giao diện lưu ở localStorage 'clinic').
async function api(B, method, url, body) {
  return B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': localStorage.getItem('clinic') || 'PK001' },
    body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
}

module.exports = { login, open, api, mobile: PA.mobile, reload: PA.reload, clickText: PA.clickText, setValue: PA.setValue };
