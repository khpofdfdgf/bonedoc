// Đợt 8 (ST): đăng nhập phần mềm nhân viên bằng EMAIL (máy tính) và app /m bằng SỐ ĐIỆN THOẠI; nhãn ô đăng nhập; đăng xuất.
// Dữ liệu mẫu: scripts/seed-platform-demo.js (chu_pk: chu_pk@bonedoc.vn / 0900000001; bacsi_kv1: bacsi_kv1@bonedoc.vn / 0900000002).
//   node scripts/ui-check.js --build --entries staff,index --users none --flow scripts/ui-flows/staffid.js --out "$env:KIROCREW_SCRATCH\staffid"
const ST = require('./_lib/staff');

module.exports = async ({ B, base, pw, step, shot }) => {
  const fill = async (o) => { for (const [sel, v] of Object.entries(o)) await B.type(sel, v); };

  await step('máy tính: nhãn ô đăng nhập ghi rõ tên, email hoặc số điện thoại', async () => {
    await B.viewport({ w: 1280, h: 860, mobile: false });
    await B.reset();
    await B.goto(base + '/quan-ly');
    if (!(await B.waitFor("document.querySelector('#lf #lf_u')"))) throw new Error('không thấy form đăng nhập');
    const label = await B.text('label[for=lf_u]');
    if (!/Tên đăng nhập, email hoặc số điện thoại/.test(label)) throw new Error('nhãn: ' + label);
    const ac = await B.ev("document.querySelector('#lf_u').getAttribute('autocomplete')");
    if (ac !== 'username') throw new Error('autocomplete: ' + ac);
    await shot('nhan-dang-nhap');
    return label;
  });
  await step('máy tính: đăng nhập bằng email của chủ (viết hoa khác) vào được khung', async () => {
    await fill({ '#lf_c': 'PK001', '#lf_u': 'CHU_PK@bonedoc.vn', '#lf_p': pw });
    await B.click('#lf button[type=submit]');
    const n = await B.waitFor("document.querySelectorAll('#nav button[data-k]').length");
    if (!n) throw new Error('không vào được khung: ' + (await B.text('#lf_err')));
    const me = await B.ev("fetch('/api/me', { headers: { 'X-Requested-With': 'clinic' } }).then(r => r.json()).then(d => d.user.username)");
    if (me !== 'chu_pk') throw new Error('sai tài khoản: ' + me);
    await shot('dang-nhap-email');
    return `${n} mục menu, tài khoản ${me}`;
  });
  await step('máy tính: nút "Email, số điện thoại đăng nhập" hiện email / SĐT của mình; sai mật khẩu thì không lưu', async () => {
    await B.click('#ct');
    if (!(await B.waitFor("document.querySelector('#cf #cf_e')"))) throw new Error('không mở màn email / SĐT');
    const v = await B.ev("[document.querySelector('#cf_e').value, document.querySelector('#cf_p').value].join('|')");
    if (v !== 'chu_pk@bonedoc.vn|0900000001') throw new Error('giá trị đang có: ' + v);
    await fill({ '#cf_pw': 'sai-mat-khau-1' });
    await B.click('#cf button[type=submit]');
    const t = await B.waitFor("(document.querySelector('#cf_err')||{}).textContent");
    if (!/Mật khẩu không đúng/.test(t || '')) throw new Error('lời báo: ' + t);
    await shot('email-sdt-dang-nhap');
    await B.click('#cf_cancel');
    if (!(await B.waitFor("!document.querySelector('#cf') && document.querySelector('#nav button[data-k]')"))) throw new Error('Hủy không đóng màn');
    return v;
  });
  await step('máy tính: đăng nhập sai mật khẩu bằng email báo lời chung', async () => {
    await B.click('#lo');
    if (!(await B.waitFor("document.querySelector('#lf')"))) throw new Error('không về form đăng nhập');
    await fill({ '#lf_c': 'PK001', '#lf_u': 'chu_pk@bonedoc.vn', '#lf_p': 'sai-mat-khau-1' });
    await B.click('#lf button[type=submit]');
    const t = await B.waitFor("(document.querySelector('#lf_err')||{}).textContent");
    if (!/Sai mã phòng khám, tên đăng nhập hoặc mật khẩu/.test(t || '')) throw new Error('lời báo: ' + t);
    return t;
  });
  await step('app /m: đăng nhập bằng số điện thoại của bác sĩ KV1 (+84), vào app Bác sĩ', async () => {
    await ST.mobile(B);
    await B.reset();
    await B.goto(base + '/m/');
    if (!(await B.waitFor("document.querySelector('#lf #lf_u')", 15000))) throw new Error('không thấy form đăng nhập ở /m');
    const label = await B.text('label[for=lf_u]');
    if (!/số điện thoại/.test(label)) throw new Error('nhãn: ' + label);
    await fill({ '#lf_c': 'PK001', '#lf_u': '+84 900 000 002', '#lf_p': pw });
    await shot('m-truoc-dang-nhap');
    await B.click('#lf button[type=submit]');
    if (!(await B.waitFor("document.querySelector('.st-app')", 15000))) throw new Error('không vào được app /m: ' + (await B.text('#lf_err')));
    const t = await B.text('.st-appbar');
    if (!/Bác sĩ/.test(t)) throw new Error('thanh app: ' + t);
    await shot('m-dang-nhap-sdt');
    return t;
  });
};
