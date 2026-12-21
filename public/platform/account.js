// Tài khoản admin hệ thống: đổi mật khẩu, bật 2FA bằng QR.
P.view('account', async (el, P) => {
  el.innerHTML = `<div class="stats"><div class="stat"><div class="label">Tài khoản</div><div class="value">${P.esc(P.admin.username)}</div></div>
    <div class="stat"><div class="label">Xác thực 2 lớp</div><div class="value">${P.admin.totp_enabled ? 'Đang bật' : 'Chưa bật'}</div></div></div>
    <div class="grid"><div id="pw"></div><div id="tw"></div></div>`;
  P.renderPassword(el.querySelector('#pw'), false);
  await P.render2fa(el.querySelector('#tw'), false);
});
