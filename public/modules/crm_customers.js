App.view('crm_customers', async (el, App) => {
  const e = App.esc, I = App.icon, isMgr = App.hasRole('manager'), canSeg = isMgr || App.hasRole('receptionist');
  const TIER = { none: '—', standard: 'Thường', silver: 'Bạc', gold: 'Vàng', diamond: 'Kim cương' };
  const TYPE = { call: 'Cuộc gọi', sms: 'SMS', zalo: 'Zalo', email: 'Email', meeting: 'Gặp trực tiếp', visit_note: 'Ghi chú lượt khám', note: 'Ghi chú', message: 'Tin nhắn hệ thống', survey: 'Khảo sát', complaint: 'Khiếu nại', visit: 'Lượt khám', points: 'Điểm', task: 'Nhiệm vụ' };
  const COND = { age: 'Tuổi', gender: 'Giới tính (M/F)', area: 'Khu vực (địa chỉ chứa)', service: 'Dịch vụ đã dùng (tên/mã)', visits: 'Số lần khám', spend: 'Tổng chi tiêu (đ)', chronic: 'Bệnh mạn tính (tiền sử chứa)', last_visit_days: 'Số ngày từ lần khám gần nhất', tier: 'Hạng thẻ', marketing: 'Đồng ý tiếp thị (1/0)' };
  const CMP = { eq: '=', ne: '≠', gte: '≥', lte: '≤', gt: '>', lt: '<', contains: 'chứa', notcontains: 'không chứa' };
  let tab = 'customers';
  const tabs = [['customers', 'Khách hàng', 'users'], ['segments', 'Nhóm khách', 'filter'], ['points', 'Điểm thành viên', 'heart']];
  el.innerHTML = `<div class="tabs">${tabs.map(([k, l, ic]) => `<button data-t="${k}">${I(ic)} ${l}</button>`).join('')}</div><div id="body"></div>`;
  const body = el.querySelector('#body');
  const setTab = (k) => { tab = k; el.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === k)); ({ customers, segments, points })[k](); };
  el.querySelector('.tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); });
  const yn = (v) => v ? '<span class="tag ok">Đồng ý</span>' : '<span class="tag">Không</span>';

  // ---------- Khách hàng ----------
  async function customers() {
    body.innerHTML = `<form id="f" class="toolbar">
      <label>Tìm<input name="q" placeholder="tên, SĐT, mã"></label>
      <label>Giới tính<select name="gender"><option value="">Tất cả</option><option value="M">Nam</option><option value="F">Nữ</option></select></label>
      <label>Tuổi từ<input name="age_min" type="number" style="width:70px"></label><label>đến<input name="age_max" type="number" style="width:70px"></label>
      <label>Số lần khám ≥<input name="min_visits" type="number" style="width:70px"></label><label>Không khám quá (ngày)<input name="inactive_days" type="number" style="width:90px"></label>
      <label>Hạng<select name="tier"><option value="">Tất cả</option>${Object.entries(TIER).filter(([k]) => k !== 'none').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Nhận tin tiếp thị<select name="marketing"><option value="">Tất cả</option><option value="1">Có</option><option value="0">Không</option></select></label>
      <button class="pri">${I('search')} Lọc</button>${canSeg ? `<button type="button" class="ghost" id="save">${I('save')} Lưu thành nhóm</button>` : ''}</form>
      <div id="out"></div><div class="card" id="detail" style="display:none"></div>`;
    const filter = () => Object.fromEntries(Object.entries(App.form(body.querySelector('#f'))).filter(([, v]) => v !== '' && v != null));
    const run = async () => {
      const rows = await App.api('/api/crm/customers?' + new URLSearchParams(filter()));
      body.querySelector('#out').innerHTML = rows.length ? `<div class="card"><table><tr><th>Mã</th><th>Họ tên</th><th>SĐT</th><th>Nhóm</th><th>Hạng</th><th class="num">Điểm</th><th class="num">Lần khám</th><th>Khám gần nhất</th><th>Tin tiếp thị</th></tr>
        ${rows.map(c => `<tr data-id="${c.id}" style="cursor:pointer"><td>${e(c.code)}</td><td>${e(c.full_name)}</td><td>${e(c.phone)}</td><td>${e(c.group)}</td><td>${TIER[c.tier] ?? ''}</td><td class="num">${c.points}</td><td class="num">${c.visits}</td><td>${e(c.last_visit)}</td><td>${yn(c.marketing_consent)}</td></tr>`).join('')}</table></div>` : App.empty('Không có khách hàng phù hợp bộ lọc', 'users');
    };
    body.querySelector('#save')?.addEventListener('click', async () => { const name = prompt('Tên nhóm:'); if (!name) return; await App.api('/api/crm/segments', 'POST', { name, rule: filter() }); App.toast('Đã lưu nhóm'); });
    body.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); run(); };
    body.querySelector('#out').addEventListener('click', (ev) => { const tr = ev.target.closest('tr[data-id]'); if (tr) detail(tr.dataset.id); });
    await run();
    if (App.crmOpen) { const id = App.crmOpen; App.crmOpen = null; detail(id); }
  }
  async function detail(id, type = '') {
    const box = body.querySelector('#detail'); box.style.display = '';
    const [d, tl] = await Promise.all([App.api('/api/crm/customers/' + id), App.api(`/api/crm/customers/${id}/timeline${type ? '?type=' + type : ''}`)]);
    box.innerHTML = `<h3>${e(d.patient.full_name)} ${d.member ? `<span class="tag ok">${TIER[d.member.tier]} · ${e(d.member.card_no)}</span>` : ''}</h3>
      <div class="stats"><div class="stat"><span class="label">Điểm</span><span class="value">${d.points}</span></div>
        <div class="stat"><span class="label">Tin tiếp thị</span><span class="value" style="font-size:16px">${d.patient.marketing_consent ? 'Đồng ý' : 'Không'}</span></div>
        <div class="stat"><span class="label">Nhiệm vụ quá hạn</span><span class="value" style="${tl.overdue_tasks ? 'color:var(--bad,#b3261e)' : ''}">${tl.overdue_tasks}</span></div></div>
      <div class="toolbar">${d.member ? '' : `<button id="card" class="pri">${I('id-card')} Cấp thẻ thành viên</button>`}
        ${d.patient.marketing_consent ? `<button id="oo" class="danger">${I('x')} Rút đồng ý tiếp thị</button>` : `<button id="gr" class="ghost">${I('check')} Ghi nhận đồng ý tiếp thị</button>`}
        <button id="hist" class="ghost">${I('clock')} Lịch sử đồng ý</button></div>
      <h4>Ghi tương tác</h4><form id="if" class="form-grid">
        <label>Loại<select name="type">${['call', 'sms', 'zalo', 'email', 'meeting', 'note'].map(k => `<option value="${k}">${TYPE[k]}</option>`).join('')}</select></label>
        <label>Kênh<input name="channel" placeholder="điện thoại, Zalo..."></label>
        <label>Kết quả<input name="outcome"></label>
        <label style="grid-column:1/-1">Nội dung<textarea name="content" rows="2" required></textarea></label>
        <label>Tạo nhiệm vụ (tiêu đề)<input name="task_title" placeholder="để trống nếu không cần"></label>
        <label>Hạn nhiệm vụ<input name="task_due" type="datetime-local"></label>
        <div style="align-self:end"><button class="pri">${I('plus')} Lưu tương tác</button></div></form>
      <h4>Dòng thời gian</h4><div class="toolbar"><label>Lọc theo loại<select id="tf"><option value="">Tất cả</option>${tl.types.map(k => `<option value="${k}" ${k === type ? 'selected' : ''}>${TYPE[k] ?? k}</option>`).join('')}</select></label></div>
      ${tl.items.length ? `<table><tr><th>Thời gian</th><th>Loại</th><th>Kênh</th><th>Người thực hiện</th><th>Nội dung</th><th>Kết quả</th></tr>${tl.items.map(i => `<tr><td>${App.date(i.at)}</td><td>${e(TYPE[i.type] ?? i.type)}</td><td>${e(i.channel)}</td><td>${e(i.actor)}</td>
        <td>${e(i.text)} ${i.overdue ? '<span class="tag bad">Quá hạn</span>' : ''}</td><td>${e(i.outcome)}</td></tr>`).join('')}</table>` : App.empty('Chưa có tương tác', 'clipboard-list')}
      <h4>Sổ điểm</h4>${d.ledger.length ? `<table><tr><th>Thời gian</th><th>Loại</th><th class="num">Điểm</th><th>Ghi chú</th></tr>${d.ledger.map(l => `<tr><td>${App.date(l.created_at)}</td><td>${e(l.kind)}</td><td class="num">${l.delta}</td><td>${e(l.reason)}</td></tr>`).join('')}</table>` : App.empty('Chưa có giao dịch điểm', 'heart')}`;
    box.querySelector('#card')?.addEventListener('click', async () => { await App.api('/api/crm/members', 'POST', { patient_id: d.patient.id }); App.toast('Đã cấp thẻ'); detail(id); });
    box.querySelector('#oo')?.addEventListener('click', async () => { if (!confirm('Ghi nhận khách rút đồng ý nhận tin tiếp thị?')) return; await App.api('/api/crm/consent', 'POST', { patient_id: d.patient.id, action: 'withdraw' }); App.toast('Đã ghi nhận'); detail(id); });
    box.querySelector('#gr')?.addEventListener('click', async () => { await App.api('/api/crm/consent', 'POST', { patient_id: d.patient.id, action: 'grant', note: prompt('Ghi chú (ví dụ: ký phiếu đồng ý):') || undefined }); App.toast('Đã ghi nhận đồng ý'); detail(id); });
    box.querySelector('#hist').addEventListener('click', async () => {
      const h = await App.api(`/api/crm/consent/${id}/history`);
      App.toast(h.length ? h.map(x => `${App.date(x.at)} ${x.action === 'grant' ? 'đồng ý' : 'rút đồng ý'}`).join('; ') : 'Chưa có lịch sử đồng ý được ghi');
    });
    box.querySelector('#tf').addEventListener('change', (ev) => detail(id, ev.target.value));
    box.querySelector('#if').onsubmit = async (ev) => {
      ev.preventDefault(); const o = App.form(ev.target);
      const b = { patient_id: d.patient.id, type: o.type, channel: o.channel || undefined, outcome: o.outcome || undefined, content: o.content };
      if (o.task_title) b.task = { title: o.task_title, due_at: o.task_due || undefined };
      await App.api('/api/crm/interactions', 'POST', b); App.toast('Đã lưu tương tác'); detail(id);
    };
    box.scrollIntoView({ block: 'nearest' });
  }

  // ---------- Nhóm khách ----------
  async function segments() {
    const segs = await App.api('/api/crm/segments');
    body.innerHTML = `${canSeg ? `<div class="card"><h3>Tạo nhóm động</h3><form id="nf" class="form-grid">
        <label>Tên nhóm<input name="name" required></label><label>Kết hợp<select name="op"><option value="and">Tất cả điều kiện (AND)</option><option value="or">Một trong các điều kiện (OR)</option></select></label><div></div></form>
        <div id="conds"></div><div class="toolbar"><button type="button" class="ghost" id="addc">${I('plus')} Thêm điều kiện</button><button type="button" class="pri" id="mk">${I('save')} Tạo nhóm</button></div>
        <p class="muted">Nhóm động tự cập nhật hằng đêm (hoặc khi có người xem lần đầu trong ngày). Một khách có thể thuộc nhiều nhóm.</p></div>` : ''}
      <div class="card"><div class="toolbar"><h3 class="grow">Nhóm đã lưu</h3>${isMgr ? `<button id="rf" class="ghost">${I('refresh')} Cập nhật các nhóm động</button>` : ''}</div>
      ${segs.length ? `<table><tr><th>Tên</th><th>Loại</th><th class="num">Thành viên</th><th>Cập nhật</th><th></th></tr>${segs.map(s => `<tr data-id="${s.id}"><td>${e(s.name)}</td><td>${{ rule: 'Bộ lọc', dynamic: 'Động', static: 'Chọn tay' }[s.kind]}</td><td class="num">${s.members ?? '—'}</td><td>${App.date(s.refreshed_at)}</td>
        <td><button class="ghost" data-a="view">${I('eye')} Xem</button> <button class="ghost" data-a="exp">${I('download')} Xuất Excel</button></td></tr>`).join('')}</table>` : App.empty('Chưa có nhóm khách', 'filter')}</div><div id="mem"></div>`;
    const conds = body.querySelector('#conds');
    const addCond = () => { const d = document.createElement('div'); d.className = 'toolbar'; d.innerHTML = `<select name="field">${Object.entries(COND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <select name="cmp">${Object.entries(CMP).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input name="value" placeholder="giá trị"><button type="button" class="btn-icon" title="Bỏ điều kiện" aria-label="Bỏ điều kiện">${I('x')}</button>`;
      d.querySelector('button').onclick = () => d.remove(); conds?.appendChild(d); };
    if (conds) { addCond(); body.querySelector('#addc').onclick = addCond; }
    body.querySelector('#mk')?.addEventListener('click', async () => {
      const f = App.form(body.querySelector('#nf'));
      const cs = [...conds.children].map(d => ({ field: d.querySelector('[name=field]').value, cmp: d.querySelector('[name=cmp]').value, value: d.querySelector('[name=value]').value }));
      await App.api('/api/crm/segments', 'POST', { name: f.name, rule: { op: f.op, conds: cs } }); App.toast('Đã tạo nhóm'); segments();
    });
    body.querySelector('#rf')?.addEventListener('click', async () => { const r = await App.api('/api/crm/segments/refresh', 'POST'); App.toast(`Đã cập nhật ${r.refreshed} nhóm`); segments(); });
    body.querySelectorAll('button[data-a=exp]').forEach(b => b.addEventListener('click', () => { window.location.assign(`/api/crm/segments/${b.closest('tr').dataset.id}/export`); }));
    body.querySelectorAll('button[data-a=view]').forEach(b => b.addEventListener('click', async () => {
      const rows = await App.api(`/api/crm/segments/${b.closest('tr').dataset.id}/members`);
      body.querySelector('#mem').innerHTML = `<div class="card"><h3>${rows.length} khách trong nhóm</h3>${rows.length ? `<table><tr><th>Mã</th><th>Họ tên</th><th>SĐT</th></tr>${rows.map(c => `<tr><td>${e(c.code)}</td><td>${e(c.full_name)}</td><td>${e(c.phone)}</td></tr>`).join('')}</table>` : App.empty('Nhóm chưa có thành viên', 'users')}</div>`;
    }));
  }

  // ---------- Điểm thành viên ----------
  async function points() {
    const soon = await App.api('/api/crm/points/expiring');
    body.innerHTML = `${isMgr ? `<div class="toolbar"><button id="nt" class="ghost">${I('bell')} Gửi thông báo điểm sắp hết hạn</button><button id="ex" class="danger">${I('timer')} Trừ điểm đã hết hạn</button><button id="rv" class="ghost">${I('refresh')} Xét lại hạng thẻ</button></div>` : ''}
      <div class="card"><h3>Điểm sắp hết hạn trong 30 ngày</h3>${soon.length ? `<table><tr><th>Mã</th><th>Khách</th><th class="num">Điểm sắp hết hạn</th><th class="num">Số dư</th></tr>${soon.map(x => `<tr><td>${e(x.code)}</td><td>${e(x.full_name)}</td><td class="num">${x.points_expiring}</td><td class="num">${x.balance}</td></tr>`).join('')}</table>` : App.empty('Không có điểm sắp hết hạn', 'heart')}
      <p class="muted">Điểm hết hạn sau 12 tháng kể từ ngày tích; điểm cũ được trừ trước khi đổi (FIFO). Sổ điểm chỉ ghi thêm.</p></div>`;
    body.querySelector('#nt')?.addEventListener('click', async () => { const r = await App.api('/api/crm/points/expiry-notice', 'POST'); App.toast(`Đã xếp ${r.queued} thông báo`); });
    body.querySelector('#ex')?.addEventListener('click', async () => { if (!confirm('Trừ các điểm đã quá hạn khỏi sổ điểm?')) return; const r = await App.api('/api/crm/points/expire', 'POST'); App.toast(`Đã trừ ${r.points} điểm của ${r.patients} khách`); points(); });
    body.querySelector('#rv')?.addEventListener('click', async () => { const r = await App.api('/api/crm/members/review', 'POST'); App.toast(`Xét ${r.reviewed} thẻ, đổi hạng ${r.changed}`); });
  }
  setTab('customers');
});
