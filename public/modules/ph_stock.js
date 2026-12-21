App.view('ph_stock', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16);
  let tab = 'stock';
  const canWh = App.hasRole('pharmacist') || App.hasRole('manager'), canApprove = App.hasRole('manager');
  const TABS = { stock: 'Tồn theo lô', receipt: 'Nhập kho', alerts: 'Cảnh báo', transfer: 'Chuyển kho', stocktake: 'Kiểm kê', adjust: 'Duyệt điều chỉnh', destroy: 'Hủy thuốc', ctrl: 'Sổ thuốc KSĐB', report: 'Báo cáo & thẻ kho' };
  const STATE = { ok: ['ok', 'Còn hạn'], expired: ['bad', 'Hết hạn - khóa'], locked: ['warn', 'Biệt trữ'] };
  const drugs = canWh ? await api('/api/ph/drugs?active=1') : [];
  const opts = (rows, f) => rows.map(f).join('');
  const field = (label, inner) => `<label>${label}${inner}</label>`;
  const csvLink = (href, label) => `<a href="${href}" download><button type="button">${ic('download')} ${label}</button></a>`;
  const daysLeft = (d) => Math.round((Date.parse(d) - Date.parse(App.today())) / 864e5);
  const tagExpiry = (x, tiers) => {
    if (x.state === 'expired') return '<span class="tag bad">Hết hạn - khóa</span>';
    if (x.state === 'locked') return '<span class="tag warn">Biệt trữ</span>';
    const dl = daysLeft(x.expiry_date), tier = tiers.find(t => dl <= t);
    return tier ? `<span class="tag ${dl <= 30 ? 'bad' : 'warn'}">Cận date: còn ${dl} ngày</span>` : '<span class="tag ok">Còn hạn</span>';
  };

  async function render() {
    if (!canWh) { delete TABS.adjust; delete TABS.transfer; delete TABS.stocktake; delete TABS.destroy; delete TABS.ctrl; delete TABS.receipt; }
    if (!TABS[tab]) tab = 'stock';
    el.innerHTML = `<div class="tabs">${Object.entries(TABS).map(([k, v]) => `<button data-k="${k}" class="${k === tab ? 'on' : ''}">${v}</button>`).join('')}</div><div id="body"></div>`;
    el.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.k; render(); });
    await ({ stock, receipt, alerts, transfer, stocktake, adjust, destroy, ctrl, report }[tab])(el.querySelector('#body'));
  }

  // ---------- Tồn theo lô
  async function stock(b) {
    const [s, al, levels] = await Promise.all([api('/api/ph/stock'), api('/api/ph/alerts'), canWh ? api('/api/ph/levels') : []]);
    const lvl = new Map(levels.map(l => [l.drug_id, l]));
    const tiers = [...al.near_expiry_days].sort((a, c) => a - c), lowIds = new Set(al.low_stock.map(x => x.drug_id));
    const value = s.batches.reduce((a, x) => a + x.value, 0);
    b.innerHTML = `<div class="stats">
        <div class="stat"><div class="label">Mặt hàng có tồn</div><div class="value">${s.totals.length}</div></div>
        <div class="stat"><div class="label">Giá trị tồn</div><div class="value">${App.money(value)}</div></div>
        <div class="stat"><div class="label">Sắp hết hàng</div><div class="value">${al.low_stock.length}</div></div>
        <div class="stat"><div class="label">Lô cận date</div><div class="value">${al.near_expiry.length}</div></div>
        <div class="stat"><div class="label">Lô hết hạn</div><div class="value">${al.expired.length}</div></div></div>
      <div class="toolbar"><input id="flt" class="grow" placeholder="Lọc theo tên thuốc hoặc số lô">${csvLink('/api/ph/stock/export', 'Xuất CSV')}</div>
      <div class="card"><h3>Tồn theo lô (chi nhánh ${s.branch_id})</h3>
      ${s.batches.length ? `<table id="bt"><tr><th>Thuốc</th><th>Lô</th><th>Hạn dùng</th><th class="num">Tồn</th><th>Cảnh báo</th><th class="num">Giá vốn</th><th class="num">Giá trị</th><th></th></tr>
      ${s.batches.map(x => `<tr data-s="${esc((x.drug_name + ' ' + x.batch_no).toLowerCase())}"><td>${esc(x.drug_name)}</td><td>${esc(x.batch_no)}</td><td>${esc(x.expiry_date)}</td><td class="num">${x.qty_on_hand} ${esc(x.unit)}</td>
      <td>${tagExpiry(x, tiers)}</td><td class="num">${App.money(x.unit_cost)}</td><td class="num">${App.money(x.value)}</td>
      <td>${x.state === 'locked' || !canWh ? '' : `<button class="ghost btn-icon" title="Khóa lô" aria-label="Khóa lô" data-lock="${x.id}">${ic('lock')}</button>`}${x.state === 'locked' && canApprove ? `<button class="ghost" data-unlock="${x.id}">Mở khóa</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Kho chưa có tồn. Lập phiếu nhập kho để bắt đầu.', 'package')}</div>
      <div class="card"><h3>Tổng theo thuốc</h3>
      ${s.totals.length ? `<table><tr><th>Thuốc</th><th class="num">Tồn</th><th class="num">Bán được</th><th class="num">Đã giữ cho đơn</th><th class="num">Khả dụng</th><th class="num">Tối thiểu</th><th></th></tr>
      ${s.totals.map(x => `<tr><td>${esc(x.drug_name)}</td><td class="num">${x.on_hand}</td><td class="num">${x.sellable}</td><td class="num">${x.reserved}</td><td class="num">${x.available}</td>
      <td class="num">${lvl.get(x.drug_id)?.min_qty ?? '—'}</td><td>${lowIds.has(x.drug_id) ? '<span class="tag bad">Sắp hết</span>' : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có dữ liệu', 'package')}</div>`;
    b.querySelector('#flt').oninput = (e) => { const v = e.target.value.toLowerCase(); b.querySelectorAll('#bt tr[data-s]').forEach(r => r.style.display = r.dataset.s.includes(v) ? '' : 'none'); };
    b.querySelectorAll('[data-lock]').forEach(x => x.onclick = async () => { const reason = prompt('Lý do khóa lô:'); if (reason) { await api(`/api/ph/batches/${x.dataset.lock}/lock`, 'POST', { reason }); render(); } });
    b.querySelectorAll('[data-unlock]').forEach(x => x.onclick = async () => { const reason = prompt('Lý do mở khóa:'); if (reason) { await api(`/api/ph/batches/${x.dataset.unlock}/unlock`, 'POST', { reason }); render(); } });
  }

  // ---------- Nhập kho (nhiều dòng, chọn đơn vị quy đổi)
  async function receipt(b) {
    const [sup, list, pos] = await Promise.all([api('/api/ph/suppliers'), api('/api/ph/receipts'), api('/api/ph/po')]);
    const unitsOf = {}; let lines = [{}];
    const openPo = pos.filter(p => ['sent', 'partial'].includes(p.status));
    b.innerHTML = `<form class="card" id="f"><h3>Phiếu nhập kho</h3><div class="form-grid">
      ${field('Nhà cung cấp', `<select name="supplier_id">${opts(sup.filter(s => s.active), s => `<option value="${s.id}">${esc(s.name)}</option>`)}</select>`)}
      ${field('Số hóa đơn', '<input name="invoice_no">')}${field('Ngày nhập', `<input name="received_at" type="date" value="${App.today()}">`)}
      ${field('Theo đơn đặt hàng', `<select name="po_id"><option value="">Không</option>${opts(openPo, p => `<option value="${p.id}">${esc(p.code)} - ${esc(p.supplier_name)}</option>`)}</select>`)}</div>
      <div id="lines" style="overflow-x:auto;margin-top:10px"></div>
      <div class="toolbar" style="margin-top:8px"><button type="button" id="addl">${ic('plus')} Thêm dòng</button><button class="pri">${ic('save')} Nhập kho</button></div>
      <p class="muted">Bắt buộc số lô và hạn dùng. Lô hạn dùng còn dưới ngưỡng cấu hình chỉ quản lý được nhập (ngoại lệ). Phiếu đã ghi sổ không sửa, chỉ điều chỉnh bằng phiếu có lý do.</p></form>
      <div class="card"><h3>Phiếu nhập gần đây</h3>${list.length ? `<table><tr><th>Số phiếu</th><th>Ngày</th><th>NCC</th><th>Hóa đơn</th><th>Hạn thanh toán</th><th class="num">Tổng</th></tr>
      ${list.map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.received_at)}</td><td>${esc(r.supplier_name)}</td><td>${esc(r.invoice_no)}</td><td>${esc(r.due_date)}</td><td class="num">${App.money(r.total)}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu nhập', 'receipt')}</div>`;
    const draw = () => {
      b.querySelector('#lines').innerHTML = `<table style="min-width:980px"><tr><th>Thuốc / vật tư</th><th>Đơn vị</th><th>Số lô</th><th>NSX</th><th>Hạn dùng</th><th class="num">Số lượng</th><th class="num">Đơn giá</th><th class="num">Chiết khấu</th><th></th></tr>
      ${lines.map((l, i) => `<tr data-i="${i}"><td><select data-k="drug_id"><option value="">Chọn</option>${opts(drugs, d => `<option value="${d.id}" ${Number(l.drug_id) === d.id ? 'selected' : ''}>${esc(d.name)}</option>`)}</select></td>
        <td><select data-k="unit">${(unitsOf[l.drug_id] || []).map(u => `<option value="${esc(u.unit)}" ${u.unit === l.unit ? 'selected' : ''}>${esc(u.unit)}${u.base ? '' : ' (×' + u.factor + ')'}</option>`).join('')}</select></td>
        <td><input data-k="batch_no" value="${esc(l.batch_no)}" size="8"></td><td><input data-k="mfg_date" type="date" value="${esc(l.mfg_date)}"></td><td><input data-k="expiry_date" type="date" value="${esc(l.expiry_date)}"></td>
        <td class="num"><input data-k="qty" type="number" step="any" min="0" value="${l.qty ?? ''}" size="6"></td><td class="num"><input data-k="unit_cost" type="number" min="0" step="any" value="${l.unit_cost ?? ''}" size="8"></td>
        <td class="num"><input data-k="discount" type="number" min="0" value="${l.discount ?? ''}" size="6"></td>
        <td><button type="button" class="ghost btn-icon" title="Xóa dòng" aria-label="Xóa dòng" data-rm="${i}">${ic('trash')}</button></td></tr>`).join('')}</table>`;
      b.querySelectorAll('#lines [data-k]').forEach(inp => inp.onchange = async () => {
        const i = Number(inp.closest('tr').dataset.i), k = inp.dataset.k; lines[i][k] = inp.type === 'number' ? (inp.value === '' ? null : Number(inp.value)) : inp.value;
        if (k === 'drug_id') { lines[i].unit = undefined; if (inp.value && !unitsOf[inp.value]) unitsOf[inp.value] = await api(`/api/ph/drugs/${inp.value}/units`); lines[i].unit = unitsOf[inp.value]?.[0]?.unit; draw(); }
      });
      b.querySelectorAll('[data-rm]').forEach(x => x.onclick = () => { lines.splice(Number(x.dataset.rm), 1); if (!lines.length) lines.push({}); draw(); });
    };
    draw();
    b.querySelector('#addl').onclick = () => { lines.push({}); draw(); };
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      const items = lines.filter(l => l.drug_id).map(l => { const o = { ...l, drug_id: Number(l.drug_id) }; for (const k in o) if (o[k] === '' || o[k] === null || o[k] === undefined) delete o[k]; return o; });
      if (!items.length) return App.toast('Chưa có dòng thuốc nào', true);
      const body = { supplier_id: Number(f.supplier_id), invoice_no: f.invoice_no || undefined, received_at: f.received_at || undefined, items, allow_short_dated: canApprove };
      if (f.po_id) body.po_id = Number(f.po_id);
      await api('/api/ph/receipts', 'POST', body); App.toast('Đã nhập kho'); render();
    };
  }

  // ---------- Cảnh báo
  async function alerts(b) {
    const a = await api('/api/ph/alerts');
    const tbl = (h, rows, f, empty) => rows.length ? `<table><tr>${h.map(x => `<th${/^(SL|Giá|Khả|Tối|TB|Đề|Còn)/.test(x) ? ' class="num"' : ''}>${x}</th>`).join('')}</tr>${rows.map(f).join('')}</table>` : App.empty(empty, 'check');
    b.innerHTML = `<div class="toolbar"><span class="grow muted">Cảnh báo tính trực tiếp từ tồn khả dụng, tự tắt khi tồn phục hồi.</span>
      ${canWh ? `<button id="ntf">${ic('bell')} Gửi thông báo cho người phụ trách</button><button class="pri" id="mkpo">${ic('plus')} Tạo đơn đặt hàng nháp từ cảnh báo</button>` : ''}</div>
      <div class="card"><h3>Tồn thấp (theo tồn khả dụng)</h3>${tbl(['Thuốc', 'Khả dụng', 'Tối thiểu', 'TB/ngày (30 ngày)', 'Đề xuất đặt', 'Công thức'], a.low_stock,
        x => `<tr><td>${esc(x.name)} <span class="tag bad">Sắp hết</span></td><td class="num">${x.available}</td><td class="num">${x.min_qty}</td><td class="num">${x.avg_daily_30d}</td><td class="num"><b>${x.suggested_order}</b> ${esc(x.unit)}</td><td class="muted">${esc(x.formula)}</td></tr>`, 'Không có thuốc dưới mức tối thiểu')}</div>
      <div class="card"><h3>Cận date (mốc chung ${a.near_expiry_days.join('/')} ngày, có thể cấu hình riêng theo nhóm thuốc)</h3>${tbl(['Thuốc', 'Nhóm', 'Lô', 'Hạn', 'Còn (ngày)', 'Mốc', 'SL', 'Giá trị', 'Đề xuất'], a.near_expiry,
        x => `<tr><td>${esc(x.drug_name)}</td><td>${esc(x.group)}</td><td>${esc(x.batch_no)}</td><td>${esc(x.expiry_date)}</td><td class="num">${x.days_left}</td><td><span class="tag ${x.tier <= 30 ? 'bad' : 'warn'}">≤ ${x.tier} ngày</span></td><td class="num">${x.qty}</td><td class="num">${App.money(x.value)}</td><td class="muted">${esc(x.advice)}</td></tr>`, 'Không có lô cận date')}</div>
      <div class="card"><h3>Đã hết hạn (khóa, không xuất được)</h3>${tbl(['Thuốc', 'Lô', 'Hạn', 'SL', 'Giá trị'], a.expired,
        x => `<tr><td>${esc(x.drug_name)} <span class="tag bad">Hết hạn - khóa</span></td><td>${esc(x.batch_no)}</td><td>${esc(x.expiry_date)}</td><td class="num">${x.qty}</td><td class="num">${App.money(x.value)}</td></tr>`, 'Không có lô hết hạn')}</div>
      <div class="card"><h3>Nhắc việc khác</h3>
        <p>${icLine('truck', a.supplier_license.map(x => `${esc(x.name)} (giấy phép đến ${esc(x.license_expiry)})`).join('; ') || 'Giấy phép nhà cung cấp còn hạn')}</p>
        <p>${icLine('receipt', a.po_overdue.map(x => `${esc(x.code)} (dự kiến ${esc(x.expected_at)})`).join('; ') || 'Không có đơn quá hạn giao')}</p>
        <p>${icLine('handshake', a.contracts_expiring.map(x => `${esc(x.contract_no)} - ${esc(x.partner)} (còn ${x.days_left} ngày)`).join('; ') || 'Không có hợp đồng sắp hết hạn')}</p></div>`;
    function icLine(n, t) { return `<span style="vertical-align:middle">${ic(n)}</span> ${t}`; }
    b.querySelector('#ntf')?.addEventListener('click', async () => { const r = await api('/api/ph/alerts/notify', 'POST', {}); App.toast(r.sent ? `Đã gửi ${r.sent} thông báo` : 'Hôm nay đã gửi, không có thông báo mới'); });
    b.querySelector('#mkpo')?.addEventListener('click', async () => {
      const r = await api('/api/ph/po/from-alerts', 'POST', {});
      App.toast(`Tạo ${r.created.length} đơn nháp${r.skipped.length ? `, bỏ qua ${r.skipped.length}: ` + r.skipped.map(s => `${s.drug} (${s.reason})`).join('; ') : ''}`, !r.created.length && !!r.skipped.length);
    });
  }

  // ---------- Chuyển kho
  async function transfer(b) {
    const [list, branches, s] = await Promise.all([api('/api/ph/transfers'), api('/api/ph/branches'), api('/api/ph/stock')]);
    const mine = App.user.branch_id || 1, avail = s.batches.filter(x => x.state === 'ok');
    const ST = { in_transit: ['warn', 'Đang vận chuyển'], received: ['ok', 'Đã nhận'], discrepancy: ['bad', 'Chênh lệch chờ xử lý'], resolved: ['ok', 'Đã xử lý'] };
    b.innerHTML = `<form class="card" id="f"><h3>Lập phiếu chuyển kho</h3><div class="form-grid">
      ${field('Chi nhánh nhận', `<select name="to_branch_id">${opts(branches.filter(x => x.id !== mine), x => `<option value="${x.id}">${esc(x.name)}</option>`)}</select>`)}
      ${field('Lô chuyển', `<select name="batch_id">${opts(avail, x => `<option value="${x.id}">${esc(x.drug_name)} - lô ${esc(x.batch_no)} (tồn ${x.qty_on_hand})</option>`)}</select>`)}
      ${field('Số lượng', '<input name="qty" type="number" step="any" min="0" required>')}${field('Ghi chú', '<input name="note">')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('truck')} Chuyển</button></div>
      <p class="muted">Hàng đang vận chuyển không tính vào tồn của cả hai kho. Chi nhánh nhận xác nhận số thực nhận; lệch số lượng tạo phiếu chênh lệch chờ quản lý xử lý.</p></form>
      <div class="card"><h3>Phiếu chuyển kho</h3>${list.length ? `<table><tr><th>Số phiếu</th><th>Từ</th><th>Đến</th><th>Trạng thái</th><th>Hàng</th><th></th></tr>${list.map(t => `<tr><td>${esc(t.code)}</td><td>${t.from_branch_id}</td><td>${t.to_branch_id}</td>
      <td><span class="tag ${(ST[t.status] || [''])[0]}">${esc((ST[t.status] || [0, t.status])[1])}</span></td><td>${t.items.map(i => `${esc(i.drug_name)} ${esc(i.batch_no)} ×${i.qty}`).join('<br>')}</td>
      <td>${t.status === 'in_transit' && t.to_branch_id === mine ? `<button data-r="${t.id}">${ic('check')} Xác nhận nhận đủ</button>` : ''}${t.status === 'discrepancy' && canApprove ? `<button data-res="${t.id}">Xử lý chênh lệch</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu chuyển kho', 'truck')}</div>`;
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      await api('/api/ph/transfers', 'POST', { to_branch_id: Number(f.to_branch_id), note: f.note || undefined, items: [{ batch_id: Number(f.batch_id), qty: f.qty }] }); App.toast('Đã lập phiếu chuyển'); render();
    };
    b.querySelectorAll('[data-r]').forEach(x => x.onclick = async () => { await api(`/api/ph/transfers/${x.dataset.r}/receive`, 'POST', {}); render(); });
    b.querySelectorAll('[data-res]').forEach(x => x.onclick = async () => { const note = prompt('Ghi chú xử lý chênh lệch:'); if (!note) return; const action = confirm('OK = trả hàng thiếu về kho gửi; Hủy = ghi giảm (writeoff)') ? 'return' : 'writeoff'; await api(`/api/ph/transfers/${x.dataset.res}/resolve`, 'POST', { action, note }); render(); });
  }

  // ---------- Kiểm kê
  async function stocktake(b) {
    const list = await api('/api/ph/stocktakes');
    const ST = { open: ['warn', 'Đang kiểm'], approved: ['ok', 'Đã duyệt'] };
    b.innerHTML = `<div class="toolbar"><select id="k"><option value="periodic">Định kỳ</option><option value="adhoc">Đột xuất</option><option value="blind">Mù (ẩn tồn hệ thống)</option></select>
      <button class="pri" id="new">${ic('plus')} Tạo đợt kiểm kê (chốt tồn)</button></div>
      <div class="card"><h3>Các đợt kiểm kê</h3>${list.length ? `<table><tr><th>Mã</th><th>Loại</th><th>Bắt đầu</th><th>Trạng thái</th><th></th></tr>${list.map(s => `<tr><td>${esc(s.code)}</td><td>${esc(s.kind)}</td><td>${esc(App.date(s.started_at))}</td>
      <td><span class="tag ${(ST[s.status] || [''])[0]}">${esc((ST[s.status] || [0, s.status])[1])}</span></td><td><button data-o="${s.id}">${ic('eye')} Mở</button></td></tr>`).join('')}</table>` : App.empty('Chưa có đợt kiểm kê', 'clipboard-list')}</div><div id="det"></div>`;
    b.querySelector('#new').onclick = async () => { await api('/api/ph/stocktakes', 'POST', { kind: b.querySelector('#k').value }); render(); };
    b.querySelectorAll('[data-o]').forEach(x => x.onclick = async () => {
      const s = await api('/api/ph/stocktakes/' + x.dataset.o), d = b.querySelector('#det'), open = s.status === 'open';
      d.innerHTML = `<div class="card"><h3>${esc(s.code)} (${esc(s.kind)})</h3><table><tr><th>Thuốc</th><th>Lô</th><th class="num">Tồn hệ thống</th><th class="num">Thực tế</th><th class="num">Chênh lệch</th><th>Giải trình</th></tr>
        ${s.items.map(i => `<tr><td>${esc(i.drug_name)}</td><td>${esc(i.batch_no)}</td><td class="num">${i.system_qty ?? '—'}</td><td class="num"><input data-c="${i.id}" type="number" step="any" value="${i.counted_qty ?? ''}" ${open ? '' : 'disabled'}></td>
        <td class="num">${i.diff === null || i.diff === undefined ? '' : `<span class="tag ${i.diff ? 'warn' : 'ok'}">${i.diff > 0 ? '+' : ''}${i.diff}</span>`}</td><td><input data-r="${i.id}" value="${esc(i.reason)}" ${open ? '' : 'disabled'}></td></tr>`).join('')}</table>
        ${open ? `<div class="toolbar" style="margin-top:8px"><button id="sv">${ic('save')} Lưu số đếm</button>${canApprove ? `<button class="pri" id="ap">${ic('check')} Duyệt và điều chỉnh</button>` : ''}</div>` : ''}</div>`;
      const save = async () => api(`/api/ph/stocktakes/${s.id}/count`, 'PUT', { items: [...d.querySelectorAll('[data-c]')].filter(i => i.value !== '').map(i => ({ item_id: Number(i.dataset.c), counted_qty: Number(i.value), reason: d.querySelector(`[data-r="${i.dataset.c}"]`).value || undefined })) });
      d.querySelector('#sv')?.addEventListener('click', async () => { await save(); App.toast('Đã lưu'); });
      d.querySelector('#ap')?.addEventListener('click', async () => { await save(); const r = await api(`/api/ph/stocktakes/${s.id}/approve`, 'POST', {}); App.toast(`Đã điều chỉnh ${r.adjusted} lô`); render(); });
    });
  }

  // ---------- Duyệt điều chỉnh tồn kho
  async function adjust(b) {
    const [list, s] = await Promise.all([api('/api/ph/adjustments/requests'), api('/api/ph/stock?all=1')]);
    const ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'] };
    const pending = list.filter(x => x.status === 'pending').length;
    b.innerHTML = `<div class="stats"><div class="stat"><div class="label">Chờ duyệt</div><div class="value">${pending}</div></div></div>
      <form class="card" id="f"><h3>Lập yêu cầu điều chỉnh tồn</h3><div class="form-grid">
        ${field('Lô', `<select name="batch_id">${opts(s.batches, x => `<option value="${x.id}">${esc(x.drug_name)} - lô ${esc(x.batch_no)} (tồn ${x.qty_on_hand})</option>`)}</select>`)}
        ${field('Chênh lệch (+ tăng, − giảm)', '<input name="qty_delta" type="number" step="any" required>')}${field('Lý do', '<input name="reason" required>')}</div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Gửi yêu cầu</button></div>
        <p class="muted">Điều chỉnh giảm, tăng vượt hạn mức hoặc thuốc KSĐB cần quản lý khác người lập duyệt; tăng nhỏ thuốc thường áp dụng ngay.</p></form>
      <div class="card"><h3>Yêu cầu điều chỉnh tồn kho</h3>${list.length ? `<table><tr><th>Mã</th><th>Thời điểm</th><th>Thuốc</th><th>Lô</th><th class="num">Chênh lệch</th><th class="num">Giá trị</th><th>Lý do</th><th>Người lập</th><th>Trạng thái</th><th></th></tr>
      ${list.map(x => {
        const st = ST[x.status] || ['', x.status], own = x.created_by === App.user.id;
        const act = x.status !== 'pending' ? esc(x.decision_note || '') : !canApprove ? '' : own ? '<span class="muted">Không tự duyệt</span>'
          : `<button class="pri" data-ok="${x.id}">${ic('check')} Duyệt</button> <button class="danger" data-no="${x.id}">${ic('x')} Từ chối</button>`;
        return `<tr><td>${esc(x.code)}</td><td>${esc(App.date(x.at))}</td><td>${esc(x.drug_name)} ${x.controlled ? '<span class="tag bad">KSĐB</span>' : ''}</td><td>${esc(x.batch_no)}</td>
          <td class="num">${x.qty_delta > 0 ? '+' : ''}${x.qty_delta} ${esc(x.unit)}</td><td class="num">${App.money(x.value)}</td><td>${esc(x.reason)}</td><td>${esc(x.created_by_name)}</td>
          <td><span class="tag ${st[0]}">${st[1]}</span></td><td>${act}</td></tr>`;
      }).join('')}</table>` : App.empty('Chưa có yêu cầu điều chỉnh', 'clipboard-list')}</div>`;
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      const r = await api('/api/ph/adjustments', 'POST', { batch_id: Number(f.batch_id), qty_delta: f.qty_delta, reason: f.reason });
      App.toast(r.status === 'pending' ? 'Đã gửi yêu cầu chờ duyệt' : 'Đã điều chỉnh'); render();
    };
    b.querySelectorAll('[data-ok]').forEach(x => x.addEventListener('click', async () => {
      if (!confirm('Duyệt yêu cầu và điều chỉnh tồn kho?')) return;
      await api(`/api/ph/adjustments/requests/${x.dataset.ok}/approve`, 'POST', {}); App.toast('Đã duyệt điều chỉnh'); render();
    }));
    b.querySelectorAll('[data-no]').forEach(x => x.addEventListener('click', async () => {
      const note = prompt('Lý do từ chối:'); if (!note || !note.trim()) return;
      await api(`/api/ph/adjustments/requests/${x.dataset.no}/reject`, 'POST', { note }); App.toast('Đã từ chối'); render();
    }));
  }

  // ---------- Hủy thuốc
  async function destroy(b) {
    const [list, s] = await Promise.all([api('/api/ph/destructions'), api('/api/ph/stock')]);
    const ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'] };
    b.innerHTML = `<form class="card" id="f"><h3>Lập phiếu hủy</h3><div class="form-grid">
      ${field('Lô', `<select name="batch_id">${opts(s.batches, x => `<option value="${x.id}">${esc(x.drug_name)} - lô ${esc(x.batch_no)} (tồn ${x.qty_on_hand}, hạn ${esc(x.expiry_date)})</option>`)}</select>`)}
      ${field('Số lượng hủy', '<input name="qty" type="number" step="any" min="0" required>')}${field('Lý do', '<input name="reason" required placeholder="Hết hạn, hỏng, thu hồi...">')}${field('Phương pháp', '<input name="method">')}
      ${field('Hội đồng hủy (mỗi dòng một người)', '<textarea name="council" rows="2"></textarea>')}${field('Người chứng kiến', '<input name="witness">')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lập phiếu</button></div>
      <p class="muted">Thuốc kiểm soát đặc biệt: biên bản cần tối thiểu hai thành viên hội đồng và người chứng kiến. Phiếu được duyệt mới trừ tồn.</p></form>
      <div class="card"><h3>Phiếu hủy thuốc</h3>${list.length ? `<table><tr><th>Số phiếu</th><th>Lý do</th><th class="num">Giá trị</th><th>Trạng thái</th><th></th></tr>${list.map(d => `<tr><td>${esc(d.code)}</td><td>${esc(d.reason)}</td><td class="num">${App.money(d.total_value)}</td>
      <td><span class="tag ${(ST[d.status] || [''])[0]}">${esc((ST[d.status] || [0, d.status])[1])}</span></td>
      <td>${d.status === 'pending' && canApprove ? `<button class="pri" data-a="${d.id}">${ic('check')} Duyệt</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu hủy', 'trash')}</div>`;
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      await api('/api/ph/destructions', 'POST', { reason: f.reason, method: f.method || undefined, witness: f.witness || undefined, council: f.council.split('\n').map(x => x.trim()).filter(Boolean), items: [{ batch_id: Number(f.batch_id), qty: f.qty }] });
      App.toast('Đã lập phiếu hủy'); render();
    };
    b.querySelectorAll('[data-a]').forEach(x => x.onclick = async () => { await api(`/api/ph/destructions/${x.dataset.a}/approve`, 'POST', {}); render(); });
  }

  // ---------- Sổ KSĐB
  async function ctrl(b) {
    const rows = await api('/api/ph/controlled/ledger');
    b.innerHTML = `<div class="card"><h3>Sổ theo dõi thuốc gây nghiện, hướng thần, tiền chất</h3><p class="muted">Chỉ ghi thêm, không sửa hoặc xóa. Thời hạn lưu theo cấu hình pháp lý.</p>
      ${rows.length ? `<table><tr><th>Thời điểm</th><th>Thuốc</th><th>Lô</th><th>Loại</th><th>Đơn</th><th>Người nhận</th><th class="num">Nhập</th><th class="num">Xuất</th><th class="num">Số dư</th></tr>
      ${rows.map(x => `<tr><td>${esc(App.date(x.at))}</td><td>${esc(x.drug_name)}</td><td>${esc(x.batch_no)}</td><td>${esc(x.type)}</td><td>${esc(x.rx_code)}</td><td>${esc(x.recipient_name)}</td><td class="num">${x.qty_in || ''}</td><td class="num">${x.qty_out || ''}</td><td class="num">${x.balance}</td></tr>`).join('')}</table>` : App.empty('Sổ chưa có phát sinh', 'shield')}</div>`;
  }

  // ---------- Báo cáo nhập-xuất-tồn và thẻ kho
  async function report(b) {
    const first = App.today().slice(0, 8) + '01';
    b.innerHTML = `<div class="toolbar">${field('Từ ngày', `<input id="from" type="date" value="${first}">`)}${field('Đến ngày', `<input id="to" type="date" value="${App.today()}">`)}
      <button class="pri" id="go">${ic('search')} Xem</button><a id="csv" href="#" download><button type="button">${ic('download')} Xuất Excel (CSV)</button></a></div><div id="out"></div>
      <div class="card"><h3>Thẻ kho theo thuốc</h3><div class="toolbar"><select id="dr"><option value="">Chọn thuốc</option>${opts(drugs, d => `<option value="${d.id}">${esc(d.name)}</option>`)}</select></div><div id="led"></div></div>`;
    const run = async () => {
      const from = b.querySelector('#from').value, to = b.querySelector('#to').value;
      b.querySelector('#csv').href = `/api/ph/reports/nxt?from=${from}&to=${to}&format=csv`;
      const rows = await api(`/api/ph/reports/nxt?from=${from}&to=${to}`);
      b.querySelector('#out').innerHTML = `<div class="card"><h3>Nhập - xuất - tồn</h3>${rows.length ? `<table><tr><th>Thuốc</th><th class="num">Tồn đầu</th><th class="num">Nhập</th><th class="num">Xuất</th><th class="num">Tồn cuối</th></tr>
        ${rows.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${x.opening}</td><td class="num">${x.qty_in}</td><td class="num">${x.qty_out}</td><td class="num"><b>${x.closing}</b></td></tr>`).join('')}</table>` : App.empty('Không có phát sinh trong kỳ', 'chart')}</div>`;
    };
    b.querySelector('#go').onclick = run; await run();
    b.querySelector('#dr').onchange = async (e) => {
      if (!e.target.value) return b.querySelector('#led').innerHTML = '';
      const rows = await api('/api/ph/ledger?drug_id=' + e.target.value);
      b.querySelector('#led').innerHTML = rows.length ? `<table><tr><th>Thời điểm</th><th>Lô</th><th>Loại</th><th class="num">Biến động</th><th class="num">Số dư lô</th><th>Ghi chú</th></tr>
        ${rows.map(x => `<tr><td>${esc(App.date(x.at))}</td><td>${esc(x.batch_no)}</td><td>${esc(x.type)}</td><td class="num"><span class="tag ${x.qty_change < 0 ? 'warn' : 'ok'}">${x.qty_change > 0 ? '+' : ''}${x.qty_change}</span></td><td class="num">${x.balance_after}</td><td>${esc(x.note)}</td></tr>`).join('')}</table>` : App.empty('Chưa có biến động', 'list-ordered');
    };
  }
  await render();
});
