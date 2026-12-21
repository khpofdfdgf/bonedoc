// Màn hình người giao hàng (vai trò shipper), tối ưu điện thoại 390 px. Phần giao diện dùng chung ở dl_mobile.js.
App.view('dl_ship', async (el, App) => {
  const load = (n) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = `/modules/${n}.js`; s.onload = ok; s.onerror = no; document.body.append(s); });
  if (!window.DL) await load('dl_common');
  if (!window.DL.mobile) await load('dl_mobile');
  await window.DL.mobile(el, App, { listUrl: '/api/delivery/mine' });
});