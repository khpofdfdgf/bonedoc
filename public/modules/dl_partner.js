// Cổng đối tác vận chuyển (tài khoản đối tác, partner_type = logistics): chỉ thấy đơn giao cho đối tác của mình.
App.view('dl_partner', async (el, App) => {
  const load = (n) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = `/modules/${n}.js`; s.onload = ok; s.onerror = no; document.body.append(s); });
  if (App.user.partner_type && App.user.partner_type !== 'logistics') { el.innerHTML = `<div class="card">${App.empty('Cổng này chỉ dành cho đối tác vận chuyển', 'truck')}</div>`; return; }
  if (!window.DL) await load('dl_common');
  if (!window.DL.mobile) await load('dl_mobile');
  await window.DL.mobile(el, App, { listUrl: '/api/delivery/portal/orders' });
});