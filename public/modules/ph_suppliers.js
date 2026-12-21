App.view('ph_suppliers', async (el, App) => {
  const { esc, api } = App, ic = (n) => App.icon(n, 16);
  let tab = 'sup', selSup = null, poLines = [{}];
  const isMgr = App.hasRole('manager'), canWh = App.hasRole('pharmacist') || isMgr, canPay = App.hasRole('accountant') || isMgr;
  const TABS = { sup: 'Nhà cung cấp', price: 'Bảng giá NCC', po: 'Đơn đặt hàng', ret: 'Trả hàng NCC', debt: 'Công nợ' };
  const field = (label, inner) => `<label>${label}${inner}</label>`;
  const opts = (rows, f) => rows.map(f).join('');
  const PO_ST = { draft: ['', 'Nháp'], pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], sent: ['ok', 'Đã gửi'], partial: ['warn', 'Nhận một phần'], done: ['ok', 'Hoàn tất'], cancelled: ['bad', 'Đã hủy'] };
  async function render() {
    if (!canWh) { delete TABS.price; delete TABS.po; delete TABS.ret; }
    if (!canPay) delete TABS.debt;
    if (!TABS[tab]) tab = 'sup';
    el.innerHTML = `<div class="tabs">${Object.entries(TABS).map(([k, v]) => `<button data-k="${k}" class="${k === tab ? 'on' : ''}">${v}</button>`).join('')}</div><div id="body"></div>`;
    el.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.k; render(); });
    await ({ sup, price, po, ret, debt }[tab])(el.querySelector('#body'));
  }

  // ---------- Nhà cung cấp
  async function sup(b) {
    const rows = await api('/api/ph/suppliers'), t = App.today();
    const perf = canWh ? new Map(await Promise.all(rows.map(async s => [s.id, await api(`/api/ph/suppliers/${s.id}/performance`)]))) : new Map();
    b.innerHTML = `<form class="card" id="f"><h3>Thêm nhà cung cấp</h3><div class="form-grid">
      ${field('Tên', '<input name="name" required>')}${field('Mã số thuế', '<input name="tax_code">')}${field('Người liên hệ', '<input name="contact">')}${field('Điện thoại', '<input name="phone">')}
      ${field('Số ngày nợ', '<input name="payment_days" type="number" min="0" value="30">')}${field('Giấy phép KD dược / GDP', '<input name="license_no">')}${field('Hạn giấy phép', '<input name="license_expiry" type="date">')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('plus')} Thêm</button></div></form>
      <div class="card"><h3>Danh sách nhà cung cấp</h3>${rows.length ? `<table><tr><th>Mã</th><th>Tên</th><th>MST</th><th class="num">Ngày nợ</th><th>Giấy phép</th><th class="num">Giao đúng hạn</th><th class="num">Tỷ lệ trả hàng</th><th>Trạng thái</th><th></th></tr>
      ${rows.map(s => { const p = perf.get(s.id); return `<tr><td>${esc(s.code)}</td><td>${esc(s.name)}</td><td>${esc(s.tax_code)}</td><td class="num">${s.payment_days}</td>
        <td>${esc(s.license_no)} <span class="tag ${!s.license_expiry || s.license_expiry < t ? 'bad' : 'ok'}">${esc(s.license_expiry || 'chưa khai báo')}</span></td>
        <td class="num">${p?.on_time_rate === null || !p ? '—' : p.on_time_rate + '%'}</td><td class="num">${p ? p.return_rate + '%' : '—'}</td>
        <td><span class="tag ${s.active ? 'ok' : 'bad'}">${s.active ? 'Hợp tác' : 'Ngừng'}</span></td>
        <td><button class="ghost" data-t="${s.id}" data-a="${s.active ? 0 : 1}">${s.active ? 'Ngừng hợp tác' : 'Hợp tác lại'}</button></td></tr>`; }).join('')}</table>` : App.empty('Chưa có nhà cung cấp', 'truck')}</div>`;
    b.querySelector('#f').onsubmit = async (e) => { e.preventDefault(); const f = App.form(e.target); for (const k in f) if (f[k] === '' || f[k] === null) delete f[k]; await api('/api/ph/suppliers', 'POST', f); render(); };
    b.querySelectorAll('[data-t]').forEach(x => x.onclick = async () => { await api('/api/ph/suppliers/' + x.dataset.t, 'PUT', { active: Number(x.dataset.a) }); render(); });
  }

  // ---------- Bảng giá theo NCC
  async function price(b) {
    const [sups, drugs] = await Promise.all([api('/api/ph/suppliers'), api('/api/ph/drugs?active=1')]);
    selSup = selSup || sups[0]?.id;
    const data = selSup ? await api(`/api/ph/suppliers/${selSup}/prices`) : { current: [], history: [] };
    b.innerHTML = `<div class="toolbar">${field('Nhà cung cấp', `<select id="ss">${opts(sups, s => `<option value="${s.id}" ${s.id === selSup ? 'selected' : ''}>${esc(s.name)}</option>`)}</select>`)}
      ${field('So sánh giá theo thuốc', `<select id="cmp"><option value="">Chọn thuốc</option>${opts(drugs, d => `<option value="${d.id}">${esc(d.name)}</option>`)}</select>`)}</div><div id="cmpout"></div>
      ${selSup ? `<form class="card" id="f"><h3>Giá thỏa thuận mới</h3><div class="form-grid">${field('Thuốc / vật tư', `<select name="drug_id">${opts(drugs, d => `<option value="${d.id}">${esc(d.name)}</option>`)}</select>`)}
        ${field('Giá (₫)', '<input name="price" type="number" min="0" required>')}${field('Hiệu lực từ', `<input name="effective_at" type="date" value="${App.today()}">`)}</div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lưu giá</button></div></form>` : ''}
      <div class="card"><h3>Giá hiện hành</h3>${data.current.length ? `<table><tr><th>Thuốc</th><th class="num">Giá</th><th>Hiệu lực từ</th></tr>${data.current.map(x => `<tr><td>${esc(x.drug_name)}</td><td class="num">${App.money(x.price)}</td><td>${esc(x.effective_at)}</td></tr>`).join('')}</table>` : App.empty('Chưa có giá thỏa thuận', 'banknote')}</div>
      <div class="card"><h3>Lịch sử giá</h3>${data.history.length ? `<table><tr><th>Thời điểm</th><th>Người sửa</th><th>Thuốc</th><th class="num">Giá</th></tr>${data.history.map(x => `<tr><td>${esc(App.date(x.changed_at))}</td><td>${esc(x.changed_by_name)}</td><td>${esc(x.drug_name)}</td><td class="num">${App.money(x.price)}</td></tr>`).join('')}</table>` : App.empty('Chưa có lịch sử', 'list-ordered')}</div>`;
    b.querySelector('#ss').onchange = (e) => { selSup = Number(e.target.value); price(b); };
    b.querySelector('#cmp').onchange = async (e) => {
      if (!e.target.value) return b.querySelector('#cmpout').innerHTML = '';
      const r = await api('/api/ph/suppliers/suggest?drug_id=' + e.target.value);
      b.querySelector('#cmpout').innerHTML = `<div class="card"><h3>Gợi ý nhà cung cấp (giá thấp nhất trước)</h3>${r.length ? `<table><tr><th>NCC</th><th class="num">Giá</th><th>Giấy phép</th></tr>${r.map((x, i) => `<tr><td>${esc(x.name)} ${i === 0 ? '<span class="tag ok">Rẻ nhất</span>' : ''}</td><td class="num">${App.money(x.price)}</td><td><span class="tag ${x.license_ok ? 'ok' : 'bad'}">${x.license_ok ? 'Còn hạn' : 'Hết hạn'}</span></td></tr>`).join('')}</table>` : App.empty('Chưa có NCC nào báo giá thuốc này', 'info')}</div>`;
    };
    b.querySelector('#f')?.addEventListener('submit', async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      await api(`/api/ph/suppliers/${selSup}/prices`, 'POST', { drug_id: Number(f.drug_id), price: f.price, effective_at: f.effective_at || undefined }); App.toast('Đã lưu giá'); price(b);
    });
  }

  // ---------- Đơn đặt hàng
  async function po(b) {
    const [rows, sups, drugs] = await Promise.all([api('/api/ph/po'), api('/api/ph/suppliers'), api('/api/ph/drugs?active=1')]);
    b.innerHTML = `<form class="card" id="f"><h3>Lập đơn đặt hàng</h3><div class="form-grid">
        ${field('Nhà cung cấp', `<select name="supplier_id">${opts(sups.filter(s => s.active), s => `<option value="${s.id}">${esc(s.name)}</option>`)}</select>`)}${field('Ngày giao dự kiến', '<input name="expected_at" type="date">')}${field('Ghi chú', '<input name="note">')}</div>
        <div id="pl"></div><div class="toolbar" style="margin-top:8px"><button type="button" id="al">${ic('plus')} Thêm dòng</button><button class="pri">${ic('save')} Lưu đơn nháp</button></div></form>
      <div class="card"><h3>Đơn đặt hàng</h3>${rows.length ? `<table><tr><th>Số đơn</th><th>NCC</th><th>Dự kiến giao</th><th class="num">Tổng</th><th>Trạng thái</th><th></th></tr>
      ${rows.map(p => `<tr><td>${esc(p.code)}</td><td>${esc(p.supplier_name)}</td><td>${esc(p.expected_at)} ${p.overdue ? '<span class="tag bad">Quá hạn giao</span>' : ''}</td><td class="num">${App.money(p.total)}</td>
      <td><span class="tag ${PO_ST[p.status]?.[0] || ''}">${PO_ST[p.status]?.[1] || esc(p.status)}</span></td>
      <td>${p.status === 'draft' ? `<button data-s="submit" data-i="${p.id}">${ic('check')} Gửi duyệt</button>` : ''}${p.status === 'pending' && isMgr ? `<button class="pri" data-s="approve" data-i="${p.id}">${ic('check')} Duyệt</button>` : ''}
        ${p.status === 'approved' ? `<button data-s="send" data-i="${p.id}">${ic('external')} Gửi NCC</button>` : ''}
        ${['pending', 'approved', 'sent', 'partial'].includes(p.status) ? `<button class="ghost" data-rev="${p.id}">${ic('edit')} Điều chỉnh</button>` : ''}
        <a href="/api/ph/po/${p.id}/export" download><button type="button" class="ghost btn-icon" title="Xuất CSV" aria-label="Xuất CSV">${ic('download')}</button></a>
        <button class="ghost btn-icon" title="Chi tiết" aria-label="Chi tiết" data-v="${p.id}">${ic('eye')}</button></td></tr>`).join('')}</table>` : App.empty('Chưa có đơn đặt hàng. Có thể tạo nhanh từ Kho thuốc → Cảnh báo.', 'receipt')}</div><div id="pd"></div>`;
    const draw = () => {
      b.querySelector('#pl').innerHTML = `<table><tr><th>Thuốc</th><th class="num">Số lượng</th><th class="num">Đơn giá</th><th></th></tr>${poLines.map((l, i) => `<tr data-i="${i}"><td><select data-k="drug_id"><option value="">Chọn</option>${opts(drugs, d => `<option value="${d.id}" ${Number(l.drug_id) === d.id ? 'selected' : ''}>${esc(d.name)}</option>`)}</select></td>
        <td class="num"><input data-k="qty" type="number" step="any" min="0" value="${l.qty ?? ''}" size="6"></td><td class="num"><input data-k="unit_price" type="number" min="0" value="${l.unit_price ?? ''}" size="8"></td>
        <td><button type="button" class="ghost btn-icon" title="Xóa dòng" aria-label="Xóa dòng" data-rm="${i}">${ic('trash')}</button></td></tr>`).join('')}</table>`;
      b.querySelectorAll('#pl [data-k]').forEach(inp => inp.onchange = () => { const l = poLines[Number(inp.closest('tr').dataset.i)]; l[inp.dataset.k] = inp.type === 'number' ? (inp.value === '' ? null : Number(inp.value)) : inp.value; });
      b.querySelectorAll('#pl [data-rm]').forEach(x => x.onclick = () => { poLines.splice(Number(x.dataset.rm), 1); if (!poLines.length) poLines.push({}); draw(); });
    };
    draw();
    b.querySelector('#al').onclick = () => { poLines.push({}); draw(); };
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target);
      const items = poLines.filter(l => l.drug_id).map(l => ({ drug_id: Number(l.drug_id), qty: l.qty, unit_price: l.unit_price ?? 0 }));
      if (!items.length) return App.toast('Chưa có dòng thuốc', true);
      const body = { supplier_id: Number(f.supplier_id), items }; if (f.expected_at) body.expected_at = f.expected_at; if (f.note) body.note = f.note;
      await api('/api/ph/po', 'POST', body); poLines = [{}]; App.toast('Đã lưu đơn nháp'); render();
    };
    b.querySelectorAll('[data-s]').forEach(x => x.onclick = async () => { await api(`/api/ph/po/${x.dataset.i}/${x.dataset.s}`, 'POST', {}); render(); });
    b.querySelectorAll('[data-v]').forEach(x => x.onclick = async () => {
      const p = await api('/api/ph/po/' + x.dataset.v);
      b.querySelector('#pd').innerHTML = `<div class="card"><h3>${esc(p.code)}</h3><table><tr><th>Thuốc</th><th class="num">Đặt</th><th class="num">Đã nhận</th><th class="num">Đơn giá</th></tr>
        ${p.items.map(i => `<tr><td>${esc(i.drug_name)}</td><td class="num">${i.qty}</td><td class="num">${i.received_qty >= i.qty ? '<span class="tag ok">Đủ</span>' : i.received_qty}</td><td class="num">${App.money(i.unit_price)}</td></tr>`).join('')}</table>
        <h3 style="margin-top:12px">Phiên bản điều chỉnh</h3>${p.revisions.length ? `<table><tr><th class="num">#</th><th>Thời điểm</th><th>Người sửa</th><th>Lý do</th><th class="num">Tổng cũ</th></tr>${p.revisions.map(r => `<tr><td class="num">${r.revision}</td><td>${esc(App.date(r.changed_at))}</td><td>${esc(r.changed_by_name)}</td><td>${esc(r.reason)}</td><td class="num">${App.money(r.snapshot.total)}</td></tr>`).join('')}</table>` : App.empty('Chưa điều chỉnh lần nào', 'info')}</div>`;
    });
    b.querySelectorAll('[data-rev]').forEach(x => x.onclick = async () => {
      const p = await api('/api/ph/po/' + x.dataset.rev), box = b.querySelector('#pd');
      box.innerHTML = `<form class="card" id="rf"><h3>Điều chỉnh ${esc(p.code)} (tạo phiên bản mới, lưu bản cũ)</h3>
        <table><tr><th>Thuốc</th><th class="num">Đã nhận</th><th class="num">Số lượng đặt</th><th class="num">Đơn giá</th></tr>
        ${p.items.map(i => `<tr><td>${esc(i.drug_name)}</td><td class="num">${i.received_qty}</td><td class="num"><input data-q="${i.drug_id}" type="number" step="any" min="${i.received_qty}" value="${i.qty}" size="6"></td>
        <td class="num"><input data-u="${i.drug_id}" type="number" min="0" value="${i.unit_price}" size="8"></td></tr>`).join('')}</table>
        <div class="toolbar" style="margin-top:8px"><input name="reason" class="grow" placeholder="Lý do điều chỉnh (bắt buộc)" required><button class="pri">${ic('save')} Lưu phiên bản</button></div>
        <p class="muted">Điều chỉnh làm tổng đơn vượt hạn mức cần người có quyền duyệt đơn.</p></form>`;
      box.querySelector('#rf').onsubmit = async (e) => {
        e.preventDefault();
        const items = p.items.map(i => ({ drug_id: i.drug_id, qty: Number(box.querySelector(`[data-q="${i.drug_id}"]`).value), unit_price: Number(box.querySelector(`[data-u="${i.drug_id}"]`).value) }));
        await api(`/api/ph/po/${p.id}/revise`, 'POST', { reason: App.form(e.target).reason, items }); App.toast('Đã tạo phiên bản điều chỉnh'); render();
      };
      box.scrollIntoView({ behavior: 'smooth' });
    });
  }

  // ---------- Trả hàng NCC
  async function ret(b) {
    const [rows, receipts] = await Promise.all([api('/api/ph/supplier-returns'), api('/api/ph/receipts')]);
    const SS = { waiting: ['warn', 'Chờ NCC xác nhận'], exchanged: ['ok', 'Đã đổi hàng'], refunded: ['ok', 'Đã hoàn tiền'] }, ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'] };
    b.innerHTML = `<form class="card" id="f"><h3>Lập phiếu trả hàng</h3><div class="form-grid">
        ${field('Phiếu nhập gốc', `<select name="receipt_id" id="rc"><option value="">Chọn phiếu nhập</option>${opts(receipts, r => `<option value="${r.id}">${esc(r.code)} - ${esc(r.supplier_name)} (${esc(r.received_at)})</option>`)}</select>`)}
        ${field('Dòng hàng', '<select name="item_id" id="ri"></select>')}${field('Số lượng trả', '<input name="qty" type="number" step="any" min="0" required>')}${field('Lý do', '<input name="reason" required>')}</div>
        <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('save')} Lập phiếu</button></div>
        <p class="muted">Không trả quá số đã nhập và quá số tồn của lô. Quản lý (khác người lập) duyệt thì mới trừ tồn và giảm công nợ.</p></form>
      <div class="card"><h3>Phiếu trả hàng</h3>${rows.length ? `<table><tr><th>Số phiếu</th><th>Phiếu nhập</th><th>NCC</th><th>Hàng</th><th class="num">Giá trị</th><th>Trạng thái</th><th>NCC</th><th></th></tr>
      ${rows.map(x => `<tr><td>${esc(x.code)}</td><td>${esc(x.receipt_code)}</td><td>${esc(x.supplier_name)}</td><td>${x.items.map(i => `${esc(i.drug_name)} lô ${esc(i.batch_no)} × ${i.qty}`).join('<br>')}</td><td class="num">${App.money(x.total)}</td>
        <td><span class="tag ${ST[x.status][0]}">${ST[x.status][1]}</span></td><td>${x.status === 'approved' ? `<select data-ss="${x.id}">${Object.entries(SS).map(([k, v]) => `<option value="${k}" ${k === x.supplier_status ? 'selected' : ''}>${v[1]}</option>`).join('')}</select>` : ''}</td>
        <td>${x.status === 'pending' && isMgr ? `<button class="pri" data-ap="${x.id}">${ic('check')} Duyệt</button> <button class="danger" data-rj="${x.id}">${ic('x')} Từ chối</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có phiếu trả hàng', 'truck')}</div>`;
    b.querySelector('#rc').onchange = async (e) => {
      const sel = b.querySelector('#ri'); if (!e.target.value) return sel.innerHTML = '';
      const r = await api('/api/ph/receipts/' + e.target.value); sel.innerHTML = r.items.map(i => `<option value="${i.id}">${esc(i.drug_name)} lô ${esc(i.batch_no)} (nhập ${i.qty})</option>`).join('');
    };
    b.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target); if (!f.receipt_id || !f.item_id) return App.toast('Chọn phiếu nhập và dòng hàng', true);
      await api('/api/ph/supplier-returns', 'POST', { receipt_id: Number(f.receipt_id), reason: f.reason, items: [{ receipt_item_id: Number(f.item_id), qty: f.qty }] }); App.toast('Đã lập phiếu trả'); render();
    };
    b.querySelectorAll('[data-ap]').forEach(x => x.onclick = async () => { await api(`/api/ph/supplier-returns/${x.dataset.ap}/approve`, 'POST', {}); App.toast('Đã duyệt, công nợ đã giảm'); render(); });
    b.querySelectorAll('[data-rj]').forEach(x => x.onclick = async () => { await api(`/api/ph/supplier-returns/${x.dataset.rj}/reject`, 'POST', {}); render(); });
    b.querySelectorAll('[data-ss]').forEach(x => x.onchange = async () => { await api(`/api/ph/supplier-returns/${x.dataset.ss}/supplier-status`, 'POST', { status: x.value }); App.toast('Đã cập nhật'); });
  }

  // ---------- Công nợ
  async function debt(b) {
    const [rows, ag] = await Promise.all([api('/api/ph/payables'), api('/api/ph/payables/aging')]);
    b.innerHTML = `<div class="stats">${Object.entries(ag.totals).map(([k, v]) => `<div class="stat"><div class="label">Nợ ${k} ngày</div><div class="value">${App.money(v)}</div></div>`).join('')}<div class="stat"><div class="label">Tổng nợ</div><div class="value">${App.money(ag.total)}</div></div></div>
      <div class="card"><h3>Công nợ theo nhà cung cấp</h3>${rows.length ? `<table><tr><th>NCC</th><th class="num">Còn nợ</th><th class="num">Quá hạn</th><th class="num">Sắp đến hạn</th><th>Thanh toán</th><th></th></tr>
      ${rows.map(s => `<tr><td>${esc(s.name)} ${s.overdue ? '<span class="tag bad">Quá hạn</span>' : s.due_soon ? '<span class="tag warn">Sắp đến hạn</span>' : ''}</td><td class="num">${App.money(s.balance)}</td><td class="num">${App.money(s.overdue)}</td><td class="num">${App.money(s.due_soon)}</td>
      <td><input data-p="${s.id}" type="number" min="1" max="${s.balance}" placeholder="Số tiền"> <button data-pay="${s.id}">${ic('banknote')} Chi</button></td><td><button class="ghost" data-l="${s.id}">${ic('list-ordered')} Sổ chi tiết</button></td></tr>`).join('')}</table>` : App.empty('Không còn công nợ', 'check')}</div><div id="led"></div>`;
    b.querySelectorAll('[data-pay]').forEach(x => x.onclick = async () => {
      const amount = Number(b.querySelector(`[data-p="${x.dataset.pay}"]`).value); if (!amount) return;
      await api('/api/ph/payments', 'POST', { supplier_id: Number(x.dataset.pay), amount, method: 'transfer' }); App.toast('Đã ghi phiếu chi'); render();
    });
    b.querySelectorAll('[data-l]').forEach(x => x.onclick = async () => {
      const l = await api(`/api/ph/payables/${x.dataset.l}/ledger`), TY = { invoice: 'Hóa đơn nhập', payment: 'Thanh toán', return: 'Trả hàng' };
      b.querySelector('#led').innerHTML = `<div class="card"><h3>Sổ chi tiết công nợ</h3><table><tr><th>Ngày</th><th>Loại</th><th>Chứng từ</th><th class="num">Ghi nợ</th><th class="num">Ghi có</th><th class="num">Số dư</th></tr>
        ${l.rows.map(r => `<tr><td>${esc(r.date)}</td><td>${TY[r.type]}</td><td>${esc(r.code)}</td><td class="num">${r.debit ? App.money(r.debit) : ''}</td><td class="num">${r.credit ? App.money(r.credit) : ''}</td><td class="num">${App.money(r.balance)}</td></tr>`).join('')}</table></div>`;
    });
  }
  await render();
});
