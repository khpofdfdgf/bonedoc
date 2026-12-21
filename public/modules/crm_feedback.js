App.view('crm_feedback', async (el, App) => {
  const e = App.esc, I = App.icon, isMgr = App.hasRole('manager');
  const ST = { new: 'Mới', processing: 'Đang xử lý', resolved: 'Đã giải quyết', closed: 'Đóng' };
  const NEXT = { new: ['processing'], processing: ['resolved'], resolved: ['closed'], closed: [] };
  const CS = { doctor: 'bác sĩ', reception: 'lễ tân', wait: 'thời gian chờ', facility: 'cơ sở vật chất' };
  const render = async () => {
    const [cs, sum, tasks] = await Promise.all([App.api('/api/crm/complaints'), App.api('/api/crm/feedback/summary'), App.api('/api/crm/tasks')]);
    el.innerHTML = `<div class="stats"><div class="stat"><span class="label">NPS (${sum.overall.n} khảo sát)</span><span class="value">${sum.overall.nps ?? '—'}</span></div>
      ${Object.entries(sum.csat_avg).map(([k, v]) => `<div class="stat"><span class="label">CSAT ${e(CS[k] || k)}</span><span class="value">${v}</span></div>`).join('')}
      <div class="stat"><span class="label">Nhiệm vụ quá hạn</span><span class="value">${tasks.filter(t => t.overdue).length}</span></div></div>
      <div class="card"><h3>Nhập khảo sát</h3><form id="sf" class="form-grid"><label>ID lượt khám<input name="visit_id" type="number" required></label><label>NPS (0-10)<input name="nps" type="number" min="0" max="10" required></label>
        <label>Bác sĩ (1-5)<input name="doctor" type="number" min="1" max="5"></label><label>Chờ (1-5)<input name="wait" type="number" min="1" max="5"></label><label>Ý kiến<input name="comment"></label>
        <div style="align-self:end"><button class="pri">${I('save')} Lưu khảo sát</button></div></form>
        <p class="muted">Điểm ≤ 6 tự tạo nhiệm vụ gọi lại. Mỗi lượt khám một khảo sát.</p></div>
      <div class="card"><h3>Nhiệm vụ chăm sóc</h3>${tasks.length ? `<table><tr><th>Khách</th><th>Nhiệm vụ</th><th>Hạn</th><th></th></tr>${tasks.map(t => `<tr><td>${e(t.patient_name)}</td><td>${e(t.title)}</td><td>${App.date(t.due_at)} ${t.overdue ? '<span class="tag bad">Quá hạn</span>' : ''}</td>
        <td><button class="ghost" data-task="${t.id}">${I('check')} Xong</button></td></tr>`).join('')}</table>` : App.empty('Không có nhiệm vụ đang mở', 'clipboard-list')}</div>
      <div class="card"><h3>Tiếp nhận khiếu nại</h3><form id="cf" class="form-grid"><label>ID bệnh nhân<input name="patient_id" type="number" required></label>
        <label>Loại<select name="category"><option>chuyên môn</option><option>thái độ</option><option>chi phí</option><option>chờ đợi</option><option>khác</option></select></label>
        <label>Nội dung<input name="comment" required></label><div style="align-self:end"><button class="pri">${I('plus')} Tiếp nhận</button></div></form>
        <p class="muted">Phản hồi đầu trong 24 giờ, giải quyết trong 5 ngày; quá hạn sẽ được leo thang lên quản lý.</p></div>
      <div class="card"><div class="toolbar"><h3 class="grow">Khiếu nại</h3>${isMgr ? `<button id="esc" class="ghost">${I('alert-triangle')} Kiểm tra và leo thang quá hạn</button>` : ''}</div>
      ${cs.length ? `<table><tr><th>Mã</th><th>Khách</th><th>Loại</th><th>Nội dung</th><th>Hạn phản hồi</th><th>Hạn giải quyết</th><th>Trạng thái</th><th></th></tr>
      ${cs.map(c => `<tr data-id="${c.id}"><td>${e(c.code)}</td><td>${e(c.patient_name)}</td><td>${e(c.category)}</td><td>${e(c.comment)}</td>
        <td>${App.date(c.due_first_response_at)} ${c.overdue_response ? '<span class="tag bad">Quá hạn</span>' : ''}</td><td>${App.date(c.due_resolve_at)} ${c.overdue_resolve ? '<span class="tag bad">Quá hạn</span>' : ''}</td>
        <td>${ST[c.status]} ${c.escalated_level ? `<span class="tag bad">Leo thang cấp ${c.escalated_level}</span>` : ''}</td>
        <td>${NEXT[c.status].map(s => `<button class="ghost" data-s="${s}">${I('chevron-right')} ${ST[s]}</button>`).join(' ')}</td></tr>`).join('')}</table>` : App.empty('Chưa có khiếu nại', 'message')}</div>`;
    el.querySelector('#sf').onsubmit = async (ev) => { ev.preventDefault(); const o = App.form(ev.target);
      const csat = {}; for (const k of ['doctor', 'wait']) if (o[k] != null && o[k] !== '') csat[k] = Number(o[k]);
      const r = await App.api('/api/crm/feedback/survey', 'POST', { visit_id: Number(o.visit_id), nps: Number(o.nps), csat, comment: o.comment }); App.toast(r.alert ? 'Điểm thấp: đã tạo nhiệm vụ gọi lại' : 'Đã lưu'); render(); };
    el.querySelector('#cf').onsubmit = async (ev) => { ev.preventDefault(); const o = App.form(ev.target); o.patient_id = Number(o.patient_id); const r = await App.api('/api/crm/complaints', 'POST', o); App.toast('Mã khiếu nại ' + r.code); render(); };
    // Khảo sát: báo cáo NPS/CSAT theo chi nhánh, bác sĩ, tháng; gửi tự động; bộ câu hỏi tùy chỉnh.
    const [rep, form] = await Promise.all([App.api('/api/crm/surveys/report'), App.api('/api/crm/survey-forms')]);
    const grp = (title, rows) => `<h4>${title}</h4>${rows.length ? `<table><tr><th>Tên</th><th class="num">Số khảo sát</th><th class="num">NPS</th><th>CSAT</th></tr>${rows.map(x => `<tr><td>${e(x.name)}</td><td class="num">${x.n}</td><td class="num">${x.nps ?? '—'}</td><td>${Object.entries(x.csat).map(([k, v]) => `${e(CS[k] || k)}: ${v}`).join(', ')}</td></tr>`).join('')}</table>` : '<p class="muted">Chưa có dữ liệu</p>'}`;
    const qLines = form.active.questions.map(x => [x.id, x.type, x.topic || '', x.text].join('|')).join('\n');
    el.insertAdjacentHTML('beforeend', `<div class="card"><div class="toolbar"><h3 class="grow">Báo cáo khảo sát hài lòng</h3><button id="auto" class="ghost">${I('megaphone')} Gửi khảo sát cho lượt khám đã xong</button></div>
      <p class="muted">${e(rep.formula)}. Lời mời gửi: ${rep.invitations_sent}, tỷ lệ trả lời: ${rep.response_rate ?? '—'}%.</p>${grp('Theo chi nhánh', rep.by_branch)}${grp('Theo bác sĩ', rep.by_doctor)}${grp('Theo tháng', rep.by_month)}</div>
      ${isMgr ? `<div class="card"><h3>Bộ câu hỏi khảo sát</h3><form id="qf" class="form-grid"><label>Tiêu đề<input name="title" value="${e(form.active.title)}" required></label>
        <label style="grid-column:1/-1">Mỗi dòng một câu: mã|loại|chủ đề|nội dung (loại: nps, csat, text; chủ đề csat: doctor, reception, wait, facility, other). Cần đúng 1 câu nps.<textarea name="q" rows="7">${e(qLines)}</textarea></label>
        <div><button class="pri">${I('save')} Lưu bộ câu hỏi</button></div></form></div>` : ''}`);
    el.querySelector('#auto').onclick = async () => { const r = await App.api('/api/crm/surveys/auto', 'POST', {}); App.toast(`Đã xếp ${r.queued} tin khảo sát (${r.within_sla} trong 2 giờ)`); render(); };
    el.querySelector('#qf')?.addEventListener('submit', async (ev) => { ev.preventDefault(); const o = App.form(ev.target);
      const questions = o.q.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [id, type, topic, ...t] = l.split('|'); return { id: id.trim(), type: type.trim(), topic: topic.trim() || undefined, text: t.join('|').trim() }; });
      await App.api('/api/crm/survey-forms', 'PUT', { title: o.title, questions }); App.toast('Đã lưu bộ câu hỏi'); render(); });
    el.querySelector('#esc')?.addEventListener('click', async () => { const r = await App.api('/api/crm/complaints/escalate', 'POST'); App.toast(`Đã leo thang ${r.escalated}`); render(); });
    el.querySelectorAll('[data-task]').forEach(b => b.addEventListener('click', async () => { await App.api(`/api/crm/tasks/${b.dataset.task}/done`, 'POST'); render(); }));
    el.querySelectorAll('tr[data-id] button[data-s]').forEach(b => b.addEventListener('click', async () => {
      const body = { status: b.dataset.s };
      if (body.status === 'resolved') { body.resolution = prompt('Biện pháp khắc phục/kết quả:'); if (!body.resolution) return; const s = prompt('Mức hài lòng sau xử lý (1-5, bỏ trống nếu chưa có):'); if (s) body.satisfaction_after = Number(s); }
      await App.api('/api/crm/complaints/' + b.closest('tr').dataset.id, 'PUT', body); render();
    }));
  };
  await render();
});
