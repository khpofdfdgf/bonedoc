App.view('adm_backup', async (el, App) => {
  const e = App.esc, I = App.icon;
  const stat = (label, value, small) => `<div class="stat"><span class="label">${label}</span><span class="value"${small ? ' style="font-size:16px"' : ''}>${value}</span></div>`;
  const render = async () => {
    const [rows, st, drills, alerts] = await Promise.all([App.api('/api/adm/backups'), App.api('/api/adm/backups/status'), App.api('/api/adm/backups/drills'), App.api('/api/adm/alerts?open=1')]);
    el.innerHTML = `<div class="stats">${stat('Bản sao lưu gần nhất', e(st.last_backup_at || 'chưa có'), true)}
      ${stat(`RPO (mục tiêu ${st.rpo_target_hours} giờ)`, st.rpo_ok ? '<span class="tag ok">Đạt</span>' : '<span class="tag bad">Chưa đạt</span>', true)}
      ${stat(`Diễn tập phục hồi ${e(st.quarter)} (RTO ${st.rto_target_hours} giờ)`, st.drill_done ? '<span class="tag ok">Đã làm</span>' : '<span class="tag warn">Chưa làm</span>', true)}
      ${stat('Cảnh báo chưa xử lý', st.open_alerts)}</div>
      ${alerts.length ? `<div class="card"><h3>Cảnh báo</h3><table><tr><th>Thời gian</th><th>Loại</th><th>Nội dung</th><th>Gửi tới (mô phỏng)</th><th></th></tr>${alerts.map(a => `<tr data-id="${a.id}"><td>${App.date(a.created_at)}</td><td><span class="tag bad">${e(a.kind)}</span></td><td>${e(a.message)}</td><td class="muted">${e(a.channels)}</td><td><button class="ghost" data-a="ack">${I('check')} Đã xử lý</button></td></tr>`).join('')}</table></div>` : ''}
      <div class="toolbar"><button class="pri" id="b">${I('database')} Sao lưu ngay</button><button class="ghost" id="chk">${I('refresh')} Kiểm tra RPO</button></div>
      <p class="muted">Bản sao lưu được mã hóa AES-256-GCM bằng khóa riêng trong biến môi trường CLINIC_BACKUP_KEY (64 ký tự hex, khác khóa dữ liệu, lưu tách khỏi máy chủ). Thiếu khóa thì hệ thống từ chối sao lưu và gửi cảnh báo. Tệp nằm trong thư mục backups/ cạnh CSDL; cần chép thêm ra ngoài site. Sao lưu hằng giờ cần lịch của hệ điều hành gọi API.</p>
      <p class="muted">Khôi phục (quản trị, dừng dịch vụ trước): <code>node scripts/restore-backup.js &lt;tệp.enc&gt; &lt;đầu-ra.db&gt; --sha256 &lt;mã băm&gt;</code>. Nút "Diễn tập" giải mã, mở thử và kiểm tra toàn vẹn rồi ghi vào báo cáo quý.</p>
      <div class="card"><h3>Bản sao lưu</h3>${rows.length ? `<table><tr><th>Tệp</th><th>Mã hóa</th><th class="num">KB</th><th>Thời điểm</th><th>SHA-256</th><th>Đã kiểm tra</th><th></th></tr>
      ${rows.map(r => `<tr><td>${e(r.filename)}</td><td>${r.encrypted ? '<span class="tag ok">AES-256-GCM</span>' : '<span class="tag bad">Không mã hóa</span>'}</td><td class="num">${Math.round(r.size_bytes / 1024)}</td><td>${App.date(r.modified_at)}</td>
        <td><code>${e((r.sha256 || '').slice(0, 16))}${r.sha256 ? '…' : ''}</code></td><td>${r.verified_at ? App.date(r.verified_at) : '<span class="tag warn">Chưa</span>'}</td>
        <td>${r.encrypted && r.id ? `<button class="ghost" data-v="${r.id}">${I('check')} Kiểm tra</button> <button class="ghost" data-d="${r.id}">${I('refresh')} Diễn tập phục hồi</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có bản sao lưu', 'database')}</div>
      <div class="card"><h3>Báo cáo diễn tập phục hồi</h3>${drills.length ? `<table><tr><th>Thời điểm</th><th>Quý</th><th>Bản sao</th><th>Kết quả</th><th class="num">Thời gian (ms)</th><th class="num">Bệnh nhân</th><th>Ghi chú</th></tr>
      ${drills.map(d => `<tr><td>${App.date(d.performed_at)}</td><td>${e(d.quarter)}</td><td>${e(d.filename)}</td><td>${d.ok ? '<span class="tag ok">Đạt</span>' : '<span class="tag bad">Lỗi</span>'}</td><td class="num">${d.elapsed_ms}</td><td class="num">${d.patients ?? ''}</td><td>${e(d.note)}</td></tr>`).join('')}</table>` : App.empty('Chưa có lần diễn tập nào', 'clipboard-list')}</div>`;
    el.querySelector('#b').addEventListener('click', async (ev) => { ev.target.disabled = true; try { await App.api('/api/adm/backups', 'POST'); App.toast('Đã sao lưu (mã hóa)'); } finally { render(); } });
    el.querySelector('#chk').addEventListener('click', async () => { const r = await App.api('/api/adm/backups/check', 'POST'); App.toast(r.rpo_ok ? 'RPO đạt' : 'RPO chưa đạt: đã tạo cảnh báo', !r.rpo_ok); render(); });
    el.querySelectorAll('button[data-v]').forEach(b => b.addEventListener('click', async () => {
      const r = await App.api(`/api/adm/backups/${b.dataset.v}/verify`, 'POST'); App.toast(r.ok ? 'Bản sao lưu hợp lệ, giải mã được' : 'Bản sao lưu LỖI (băm hoặc giải mã không đạt)', !r.ok); render();
    }));
    el.querySelectorAll('button[data-d]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true; const r = await App.api(`/api/adm/backups/${b.dataset.d}/drill`, 'POST'); App.toast(r.ok ? `Diễn tập đạt (${r.elapsed_ms} ms)` : 'Diễn tập THẤT BẠI: ' + (r.note || ''), !r.ok); render();
    }));
    el.querySelectorAll('button[data-a=ack]').forEach(b => b.addEventListener('click', async () => { await App.api(`/api/adm/alerts/${b.closest('tr').dataset.id}/ack`, 'POST'); render(); }));
  };
  await render();
});
