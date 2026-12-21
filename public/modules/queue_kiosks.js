// Tab Kiosk & màn hình TV (TD-13, TD-25): cấp mã cho máy kiosk, xem cảnh báo hết giấy, cấu hình bố cục màn hình TV.
App.view('queue_kiosks', async (el, App) => {
  const E = App.esc;
  const origin = location.origin, cl = App.clinic() ? '&clinic=' + encodeURIComponent(App.clinic()) : '';
  const PAPER = { ok: ['ok', 'Bình thường'], out: ['bad', 'Hết giấy'], error: ['warn', 'Lỗi máy in'] };
  let secret = null;   // mã kiosk vừa tạo: chỉ hiện một lần
  async function render() {
    const [kiosks, layouts, rooms] = await Promise.all([App.api('/api/reception/kiosks'), App.api('/api/reception/tv-layouts'), App.api('/api/reception/rooms')]);
    const alerts = kiosks.flatMap(k => k.open_alerts.map(a => ({ ...a, kiosk: k })));
    el.innerHTML = `${alerts.length ? `<div class="card" role="alert"><h3>${App.icon('alert-triangle')} Cảnh báo kiosk</h3><table><tr><th>Kiosk</th><th>Sự cố</th><th>Lúc</th><th></th></tr>${alerts.map(a => `<tr><td>${E(a.kiosk.name)}</td>
        <td><span class="tag bad">${a.kind === 'paper_out' ? 'Hết giấy in' : 'Lỗi máy in'}</span> ${E(a.note)}</td><td>${E(App.date(a.at))}</td><td><button data-resolve="${a.id}">${App.icon('check')} Đã xử lý</button></td></tr>`).join('')}</table></div>` : ''}
      ${secret ? `<div class="card"><h3>${App.icon('key')} Mã kiosk mới (chỉ hiện một lần)</h3><p><code>${E(secret.token)}</code></p><p>Mở trên máy kiosk: <a href="${E(secret.url)}" target="_blank" rel="noopener">${E(secret.url)}</a></p></div>` : ''}
      <div class="card"><h3>Kiosk tự lấy số</h3>${kiosks.length ? `<table><tr><th>Tên</th><th>Trạng thái</th><th>Máy in</th><th>Hoạt động lần cuối</th><th></th></tr>${kiosks.map(k => `<tr><td>${E(k.name)}</td><td>${k.active ? '<span class="tag ok">Bật</span>' : '<span class="tag bad">Tắt</span>'}</td>
        <td><span class="tag ${PAPER[k.paper_status]?.[0] || 'warn'}">${E(PAPER[k.paper_status]?.[1] || k.paper_status)}</span></td><td>${E(App.date(k.last_seen)) || '—'}</td>
        <td><button class="ghost" data-act="toggle" data-id="${k.id}" data-v="${k.active ? 0 : 1}">${k.active ? 'Tắt' : 'Bật'}</button> <button class="ghost" data-act="rotate" data-id="${k.id}">${App.icon('refresh')} Đổi mã</button></td></tr>`).join('')}</table>` : App.empty('Chưa có kiosk', 'layout-template')}
        <form id="kf" class="toolbar"><label>Tên kiosk<input name="name" required maxlength="60" placeholder="Kiosk sảnh"></label><button class="pri">${App.icon('plus')} Thêm kiosk</button></form></div>
      <div class="card"><h3>Màn hình TV theo khu vực</h3>${layouts.length ? `<table><tr><th>Mã</th><th>Tên</th><th>Phòng hiển thị</th><th>Hiển thị tên</th><th>Chữ chạy</th><th>Đường dẫn</th></tr>${layouts.map(l => `<tr><td>${E(l.code)}</td><td>${E(l.name)}</td><td>${E(l.rooms.join(', ') || 'Tất cả')}</td>
        <td>${l.privacy === 'initials' ? 'Tên viết tắt' : 'Chỉ số thứ tự'}</td><td>${E(l.marquee)}</td><td><a href="/modules/queue_tv.html?layout=${E(l.code)}${cl}" target="_blank" rel="noopener">Mở TV</a></td></tr>`).join('')}</table>` : `${App.empty('Chưa có bố cục. TV mặc định hiển thị tất cả phòng, chỉ số thứ tự.', 'layout-template')}<p><a href="/modules/queue_tv.html${cl ? '?' + cl.slice(1) : ''}" target="_blank" rel="noopener">Mở TV mặc định</a></p>`}
        <form id="lf" class="form-grid"><label>Mã bố cục<input name="code" required maxlength="20" placeholder="SANH"></label><label>Tên<input name="name" required maxlength="80" placeholder="Sảnh tầng 1"></label>
          <label>Phòng (giữ Ctrl để chọn nhiều)<select name="rooms" multiple size="4">${rooms.map(r => `<option value="${E(r.code)}">${E(r.code)}</option>`).join('')}</select></label>
          <label>Hiển thị<select name="privacy"><option value="number">Chỉ số thứ tự</option><option value="initials">Tên viết tắt (Nguyễn V. A.)</option></select></label>
          <label>Chữ chạy<input name="marquee" maxlength="300"></label><label>Video khi nhàn rỗi (đường dẫn trên máy chủ)<input name="video_url" placeholder="/media/gioi-thieu.mp4"></label>
          <div><button class="pri">${App.icon('save')} Lưu bố cục</button></div></form></div>`;
    el.querySelectorAll('button[data-resolve]').forEach(b => b.addEventListener('click', async () => { await App.api(`/api/reception/kiosk-alerts/${b.dataset.resolve}/resolve`, 'POST'); render(); }));
    el.querySelector('#kf').onsubmit = async (e) => {
      e.preventDefault(); const r = await App.api('/api/reception/kiosks', 'POST', App.form(e.target));
      secret = { token: r.token, url: `${origin}/modules/queue_kiosk.html?k=${encodeURIComponent(r.token)}${cl}` }; render();
    };
    el.querySelector('#lf').onsubmit = async (e) => {
      e.preventDefault(); const b = App.form(e.target); if (!b.video_url) delete b.video_url; await App.api('/api/reception/tv-layouts', 'POST', b); App.toast('Đã lưu bố cục'); render();
    };
    el.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
      if (b.dataset.act === 'toggle') await App.api('/api/reception/kiosks/' + b.dataset.id, 'PUT', { active: b.dataset.v === '1' });
      else { if (!confirm('Đổi mã sẽ làm kiosk hiện tại ngừng hoạt động cho đến khi nhập mã mới. Tiếp tục?')) return; const r = await App.api(`/api/reception/kiosks/${b.dataset.id}/rotate`, 'POST'); secret = { token: r.token, url: `${origin}/modules/queue_kiosk.html?k=${encodeURIComponent(r.token)}${cl}` }; }
      render();
    }));
  }
  await render();
});
