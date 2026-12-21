// KT-26: chuyển tuyến bệnh viện.
App.view('ph_referral', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16), isDoc = App.hasRole('doctor');
  const field = (l, i) => `<label>${l}${i}</label>`;
  async function render() {
    const [list, ps, stt] = await Promise.all([api('/api/ph/referrals'), api('/api/ph/partner-options?type=hospital'), api('/api/ph/referrals/stats').catch(() => null)]);
    const hosp = ps;
    el.innerHTML = `${stt ? `<div class="stats"><div class="stat"><div class="label">Ca chuyển tuyến</div><div class="value">${stt.total}</div></div>${stt.by_partner.slice(0, 3).map(x => `<div class="stat"><div class="label">${esc(x.partner_name)}</div><div class="value">${x.cases}</div></div>`).join('')}</div>` : ''}
      <form class="card" id="f"><h3>Lập phiếu chuyển tuyến</h3><div class="form-grid">${field('Mã bệnh nhân', '<input name="patient_id" type="number" required>')}${field('Mã lượt khám (không bắt buộc)', '<input name="visit_id" type="number">')}
        ${field('Bệnh viện/cơ sở nhận', `<select name="partner_id">${hosp.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`)}${field('Chẩn đoán', '<input name="diagnosis" required>')}${field('Lý do chuyển', '<input name="reason" required>')}${field('Tóm tắt bệnh án', '<textarea name="summary" rows="2"></textarea>')}</div>
      <label><input type="checkbox" name="consent"> Bệnh nhân đồng ý chia sẻ hồ sơ cho cơ sở nhận</label>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('route')} Tạo phiếu</button></div></form>
      <div class="card"><h3>Phiếu chuyển tuyến</h3>${list.length ? `<table><tr><th>Số</th><th>Bệnh nhân</th><th>Chuyển đến</th><th>Chẩn đoán</th><th>Ngày</th><th>Phản hồi</th><th></th></tr>
      ${list.map(x => `<tr><td>${esc(x.code)}</td><td>${esc(x.patient_name)}</td><td>${esc(x.partner_name)}</td><td>${esc(x.diagnosis)}</td><td>${esc(App.date(x.referred_at))}</td><td>${x.feedback ? esc(x.feedback) : '<span class="muted">Chưa có</span>'}</td>
      <td class="actions"><a href="/api/ph/referrals/${x.id}/print" download><button type="button" class="ghost" >${ic('printer')} Giấy chuyển tuyến</button></a>${x.status === 'active' ? `<button class="ghost" data-fb="${x.id}">Phản hồi</button>${isDoc ? `<button class="ghost danger" data-c="${x.id}">Hủy</button>` : ''}` : '<span class="tag bad">Đã hủy</span>'}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu chuyển tuyến', 'route')}</div>`;
    el.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target); f.patient_id = Number(f.patient_id); f.partner_id = Number(f.partner_id); if (f.visit_id == null) delete f.visit_id;
      const r = await api('/api/ph/referrals', 'POST', f); App.toast('Đã tạo ' + r.code); render();
    };
    el.querySelectorAll('[data-fb]').forEach(b => b.onclick = async () => { const t = prompt('Phản hồi từ bệnh viện (kết quả điều trị, giấy ra viện):'); if (t) { await api(`/api/ph/referrals/${b.dataset.fb}/feedback`, 'POST', { feedback: t }); render(); } });
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = async () => { const t = prompt('Lý do hủy:'); if (t) { await api(`/api/ph/referrals/${b.dataset.c}/cancel`, 'POST', { reason: t }); render(); } });
  }
  await render();
});
