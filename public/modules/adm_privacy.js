App.view('adm_privacy', async (el, App) => {
  const e = App.esc, mgr = App.hasRole('manager');
  const TYPES = { view: 'Xem dữ liệu', export: 'Sao chép/xuất dữ liệu (JSON)', rectify: 'Chỉnh sửa', withdraw_consent: 'Rút đồng ý tiếp thị', delete: 'Xóa dữ liệu' };
  const ST = { new: ['Mới', 'warn'], done: ['Hoàn thành', 'ok'], partial: ['Xử lý một phần', 'warn'], rejected: ['Từ chối', 'bad'] };
  let tab = 'requests';
  const render = async () => {
    el.innerHTML = `<div class="tabs">${[['requests', 'Yêu cầu của chủ thể dữ liệu'], ['breaches', 'Sự cố vi phạm dữ liệu'], ['retention', 'Hồ sơ quá hạn lưu trữ'], ['compliance', 'DPIA, phụ trách, chuyển dữ liệu']].filter(t => mgr || t[0] === 'requests')
      .map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="body"></div>`;
    el.querySelector('.tabs').onclick = (ev) => { if (ev.target.dataset.t) { tab = ev.target.dataset.t; render(); } };
    const body = el.querySelector('#body');
    if (tab === 'requests') {
      const rows = await App.api('/api/adm/privacy/requests');
      body.innerHTML = `<div class="card"><h3>Ghi nhận yêu cầu</h3><form id="nf" class="form-grid"><label>ID bệnh nhân<input name="patient_id" type="number" required></label>
        <label>Loại<select name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${e(v)}</option>`).join('')}</select></label>
        <label>Nội dung<input name="detail"></label><label>Chỉnh sửa (JSON)<input name="changes" placeholder='{"phone":"..."}'></label><button class="pri">${App.icon('plus')} Ghi nhận</button></form>
        <p class="muted">Hạn xử lý mặc định 72 giờ. Hồ sơ bệnh án trong thời hạn lưu trữ luật định không thể xóa; hệ thống chỉ dừng xử lý tiếp thị.</p></div>
        <div class="card"><table><tr><th>Mã</th><th>Bệnh nhân</th><th>Loại</th><th>Hạn xử lý</th><th>Trạng thái</th><th>Kết quả / căn cứ</th><th></th></tr>
        ${rows.map(d => `<tr data-id="${d.id}"><td>${e(d.code)}</td><td>${e(d.patient_name)}</td><td>${e(TYPES[d.type])}</td><td>${App.date(d.due_at)} ${d.overdue ? '<span class="tag bad">Quá hạn</span>' : ''}</td>
          <td><span class="tag ${ST[d.status][1]}">${ST[d.status][0]}</span></td><td>${e(d.result)}<div class="muted">${e(d.legal_basis)}</div></td>
          <td>${d.status === 'new' && !d.identity_verified_at ? '<button data-a="verify">Xác minh danh tính</button>' : ''}${d.identity_verified_at ? '<span class="tag ok">Đã xác minh</span>' : ''}
          ${mgr && d.status === 'new' ? '<button data-a="run" class="pri">Thực hiện</button> <button data-a="reject">Từ chối</button>' : ''}
          ${mgr && ['export', 'view'].includes(d.type) && d.status !== 'rejected' && d.identity_verified_at ? `<a href="/api/adm/privacy/requests/${d.id}/export" download>Tải JSON (che CCCD)</a> <button data-a="export_full">Tải kèm CCCD đầy đủ</button>` : ''}</td></tr>`).join('')}</table></div>`;
      body.querySelector('#nf').onsubmit = async (ev) => {
        ev.preventDefault(); const o = App.form(ev.target);
        try { o.changes = o.changes ? JSON.parse(o.changes) : undefined; } catch { return App.toast('JSON chỉnh sửa không hợp lệ', true); }
        await App.api('/api/adm/privacy/requests', 'POST', o); App.toast('Đã ghi nhận'); render();
      };
      body.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', async (ev) => {
        const a = ev.target.dataset.a; if (!a) return;
        if (a === 'verify') {
          const method = prompt('Cách xác minh danh tính chủ thể (ví dụ: xuất trình CCCD trực tiếp):'); if (!method) return;
          await App.api(`/api/adm/privacy/requests/${tr.dataset.id}/verify-identity`, 'POST', { method }); App.toast('Đã ghi nhận xác minh'); return render();
        }
        if (a === 'export_full') {
          const reason = prompt('Lý do xuất CCCD đầy đủ (ghi nhật ký, tối thiểu 10 ký tự):'); if (!reason) return;
          location.href = `/api/adm/privacy/requests/${tr.dataset.id}/export?reason=${encodeURIComponent(reason)}`; return;
        }
        const b = a === 'reject' ? { action: 'reject', note: prompt('Lý do/căn cứ pháp lý từ chối:') } : { action: 'execute' };
        if (a === 'reject' && !b.note) return;
        if (a === 'run' && !confirm('Thực hiện yêu cầu này?')) return;
        const r = await App.api(`/api/adm/privacy/requests/${tr.dataset.id}/process`, 'POST', b); App.toast(r.result || 'Đã xử lý'); render();
      }));
    } else if (tab === 'breaches') {
      const rows = await App.api('/api/adm/privacy/breaches');
      body.innerHTML = `<div class="card"><h3>Ghi nhận sự cố</h3><form id="nf" class="form-grid"><label>Mô tả<input name="description" required style="min-width:280px"></label>
        <label>Số người bị ảnh hưởng<input name="affected_count" type="number"></label><label>Loại dữ liệu<input name="data_types"></label>
        <label>Mức độ<select name="severity"><option value="low">Thấp</option><option value="medium" selected>Trung bình</option><option value="high">Cao</option></select></label>
        <label>Biện pháp<input name="measures"></label><button class="pri">${App.icon('plus')} Ghi nhận</button></form>
        <p class="muted">Hạn thông báo cơ quan có thẩm quyền tính từ lúc phát hiện (tham số breach_notify_hours).</p></div>
        <div class="card"><table><tr><th>Mã</th><th>Phát hiện</th><th>Hạn thông báo</th><th>Mô tả</th><th>Ảnh hưởng</th><th>Đã báo cơ quan</th><th></th></tr>
        ${rows.map(b => `<tr data-id="${b.id}"><td>${e(b.code)}</td><td>${App.date(b.detected_at)}</td><td>${App.date(b.notify_due_at)} ${b.overdue ? '<span class="tag bad">Quá hạn</span>' : ''}</td><td>${e(b.description)}</td><td>${b.affected_count}</td>
          <td>${b.notified_authority_at ? App.date(b.notified_authority_at) : '<span class="tag warn">Chưa</span>'}</td>
          <td><a href="/api/adm/privacy/breaches/${b.id}/report" download>Xuất mẫu báo cáo</a> ${b.notified_authority_at ? '' : '<button data-a="auth">Đã báo cơ quan</button>'} ${b.notified_subjects_at ? '' : '<button data-a="subj">Đã báo chủ thể</button>'}</td></tr>`).join('')}</table></div>`;
      body.querySelector('#nf').onsubmit = async (ev) => { ev.preventDefault(); await App.api('/api/adm/privacy/breaches', 'POST', App.form(ev.target)); App.toast('Đã ghi nhận'); render(); };
      body.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', async (ev) => {
        const a = ev.target.dataset.a; if (!a) return;
        await App.api('/api/adm/privacy/breaches/' + tr.dataset.id, 'PUT', { [a === 'auth' ? 'notified_authority_at' : 'notified_subjects_at']: new Date().toISOString() }); render();
      }));
    } else if (tab === 'compliance') {
      const [dpo, dpia, tr] = await Promise.all([App.api('/api/adm/privacy/dpo'), App.api('/api/adm/privacy/dpia'), App.api('/api/adm/privacy/transfers')]);
      const admin = App.hasRole('admin'), cur = dpo.current;
      body.innerHTML = `<div class="card"><h3>Người phụ trách bảo vệ dữ liệu cá nhân</h3>
        <p>${cur ? `${e(cur.full_name)} ${e(cur.title)} - ${e(cur.email)} ${e(cur.phone)}` : '<span class="tag bad">Chưa chỉ định</span>'}</p>
        ${admin ? `<form id="dpo" class="form-grid"><label>Họ tên<input name="full_name" required></label><label>Chức danh<input name="title"></label><label>Email<input name="email"></label><label>Điện thoại<input name="phone"></label><button class="pri">${App.icon('plus')} Chỉ định</button></form>` : ''}</div>
        <div class="card"><h3>Hồ sơ đánh giá tác động (DPIA)</h3>
        <form id="dp" class="form-grid"><label>Tiêu đề<input name="title" required></label><label>Rủi ro<input name="risks"></label><label>Biện pháp<input name="measures"></label><button class="pri">${App.icon('plus')} Tạo hồ sơ</button></form>
        <table><tr><th>Mã</th><th>Tiêu đề</th><th>Trạng thái</th><th>Xem xét lại</th><th></th></tr>${dpia.map(x => `<tr data-id="${x.id}"><td>${e(x.code)}</td><td>${e(x.title)}</td><td>${e(x.status)}</td>
          <td>${x.next_review_at ? App.date(x.next_review_at) : ''} ${x.review_overdue ? '<span class="tag bad">Quá hạn</span>' : ''}</td><td>${x.status === 'draft' ? '<button data-a="done">Hoàn tất</button>' : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Chưa có</td></tr>'}</table></div>
        <div class="card"><h3>Lưu trữ / chuyển dữ liệu ra nước ngoài, đám mây</h3>
        <form id="tf" class="form-grid"><label>Nơi lưu/đích<input name="destination" required></label><label>Quốc gia<input name="country" required></label>
        <label>Loại<select name="storage_type"><option value="cloud">Đám mây</option><option value="transfer">Chuyển dữ liệu</option><option value="backup">Sao lưu</option></select></label>
        <label><input type="checkbox" name="encrypted_at_rest"> Mã hóa khi lưu</label><label><input type="checkbox" name="encrypted_in_transit"> Mã hóa khi truyền</label><label>ID DPIA<input name="dpia_id" type="number"></label><button class="pri">${App.icon('plus')} Ghi nhận</button></form>
        <table><tr><th>Đích</th><th>Quốc gia</th><th>Trạng thái</th><th>Cảnh báo</th><th></th></tr>${tr.map(x => `<tr data-id="${x.id}"><td>${e(x.destination)}</td><td>${e(x.country)} ${x.abroad ? '<span class="tag warn">Ngoài nước</span>' : ''}</td><td>${e(x.status)}</td>
          <td>${x.warnings.map(w => `<div class="muted">${e(w)}</div>`).join('')}</td><td>${admin && x.status === 'pending' ? '<button data-a="approved">Duyệt</button> <button data-a="rejected">Từ chối</button>' : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Chưa có</td></tr>'}</table></div>`;
      body.querySelector('#dpo')?.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api('/api/adm/privacy/dpo', 'PUT', App.form(ev.target)); App.toast('Đã chỉ định'); render(); });
      body.querySelector('#dp').addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api('/api/adm/privacy/dpia', 'POST', App.form(ev.target)); render(); });
      body.querySelector('#tf').addEventListener('submit', async (ev) => {
        ev.preventDefault(); const o = App.form(ev.target); o.encrypted_at_rest = !!o.encrypted_at_rest; o.encrypted_in_transit = !!o.encrypted_in_transit; o.dpia_id = o.dpia_id ? Number(o.dpia_id) : null;
        await App.api('/api/adm/privacy/transfers', 'POST', o); render();
      });
      body.querySelectorAll('tr[data-id]').forEach(trw => trw.addEventListener('click', async (ev) => {
        const a = ev.target.dataset.a; if (!a) return;
        if (a === 'done') await App.api(`/api/adm/privacy/dpia/${trw.dataset.id}`, 'PUT', { status: 'completed' });
        else { const note = prompt('Căn cứ quyết định:'); if (!note) return; await App.api(`/api/adm/privacy/transfers/${trw.dataset.id}/decision`, 'POST', { decision: a, note }); }
        render();
      }));
    } else {
      const r = await App.api('/api/adm/privacy/retention');
      body.innerHTML = `<div class="card"><p class="warn">${e(r.note)}</p><h3>Bệnh án ngoại trú quá ${r.outpatient_years} năm (lần khám cuối trước ${e(r.cutoff)})</h3>
        <table><tr><th>Mã</th><th>Họ tên</th><th>Lần khám cuối</th></tr>${r.medical_records.map(x => `<tr><td>${e(x.code)}</td><td>${e(x.full_name)}</td><td>${App.date(x.last_visit)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Không có</td></tr>'}</table>
        <h3>Đơn thuốc gây nghiện/hướng thần quá ${r.narcotic_years} năm</h3>
        <table><tr><th>Mã đơn</th><th>Loại</th><th>Ngày kê</th></tr>${r.narcotic_prescriptions.map(x => `<tr><td>${e(x.code)}</td><td>${e(x.rx_type)}</td><td>${App.date(x.issued_at)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Không có</td></tr>'}</table></div>`;
    }
  };
  await render();
});
