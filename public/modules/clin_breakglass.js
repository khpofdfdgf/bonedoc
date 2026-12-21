// Tab "Truy cập khẩn cấp": quản lý xem lại các lượt "phá kính" vào hồ sơ bệnh án.
App.view('clin_breakglass', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const f = { pending: false };
  async function load() {
    const rows = await App.api(`${A}/break-glass${f.pending ? '?pending=1' : ''}`);
    const open = rows.filter(g => !g.reviewed_at).length;
    el.innerHTML = `<div class="stats"><div class="stat"><span class="label">Lượt truy cập khẩn cấp</span><span class="value">${rows.length}</span></div>
      <div class="stat"><span class="label">Chờ xem xét</span><span class="value" ${open ? 'style="color:var(--bad)"' : ''}>${open}</span></div></div>
      <div class="toolbar"><label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="pd" ${f.pending ? 'checked' : ''}> Chỉ hiện lượt chưa xem xét</label>
        <button class="ghost" id="rf">${App.icon('refresh')} Làm mới</button></div>
      <div class="card">${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Lúc</th><th>Người truy cập</th><th>Bệnh nhân</th><th>Lý do</th><th>Hết hạn</th><th>Xem xét</th></tr></thead><tbody>${rows.map(g => `<tr>
        <td>${E(String(g.granted_at).replace('T', ' ').slice(0, 16))}</td><td>${E(g.user_name)}</td><td>${E(g.patient_name)} <span class="muted">${E(g.patient_code)}</span></td>
        <td>${E(g.reason)}</td><td>${E(String(g.expires_at).replace('T', ' ').slice(0, 16))}</td>
        <td>${g.reviewed_at ? `<span class="tag ${g.review_outcome === 'violation' ? 'bad' : 'ok'}">${E(g.review_outcome === 'violation' ? 'Vi phạm' : 'Hợp lý')}</span> ${E(g.review_note)}`
          : `<form data-id="${E(g.id)}" class="toolbar" style="margin:0"><select name="outcome" aria-label="Kết quả xem xét"><option value="justified">Hợp lý</option><option value="violation">Vi phạm</option></select>
             <input name="note" placeholder="Nhận xét" required><button>${App.icon('check', 14)} Lưu</button></form>`}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có lượt truy cập khẩn cấp', 'shield')}</div>`;
    el.querySelector('#pd').addEventListener('change', (e) => { f.pending = e.target.checked; load(); });
    el.querySelector('#rf').addEventListener('click', load);
    el.querySelectorAll('form[data-id]').forEach(fm => fm.addEventListener('submit', async (ev) => {
      ev.preventDefault(); await App.api(`${A}/break-glass/${fm.dataset.id}/review`, 'POST', App.form(fm)); App.toast('Đã ghi nhận'); load();
    }));
  }
  await load();
});
