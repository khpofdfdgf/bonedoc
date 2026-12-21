// KT-27: quy tắc hoa hồng, bảng đối soát theo kỳ, công nợ phải trả/phải thu.
App.view('ph_commission', async (el, App) => {
  const { esc, api, money } = App, ic = (n) => App.icon(n, 16);
  const ST = { draft: ['warn', 'Nháp'], confirmed: ['ok', 'Đã chốt'], paid: ['ok', 'Đã thanh toán'] };
  const TY = { '*': 'Mọi loại', lab: 'Xét nghiệm', referral: 'Chuyển tuyến', insurance: 'Bảo hiểm' }, KD = { percent: 'Phần trăm', fixed: 'Cố định/giao dịch', tiered: 'Bậc doanh số' };
  const field = (l, i) => `<label>${l}${i}</label>`;
  async function render() {
    const [rules, sts, bal, ps, cts] = await Promise.all([api('/api/ph/commission/rules'), api('/api/ph/commission/statements'), api('/api/ph/commission/balances'), api('/api/ph/partners'), api('/api/ph/contracts')]);
    el.innerHTML = `<div class="stats"><div class="stat"><div class="label">Phải trả đối tác</div><div class="value">${money(bal.payable)}</div></div><div class="stat"><div class="label">Phải thu từ đối tác</div><div class="value">${money(bal.receivable)}</div></div></div>
      <form class="card" id="sf"><h3>Lập bảng đối soát</h3><div class="form-grid">${field('Đối tác', `<select name="partner_id">${ps.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`)}${field('Từ ngày', '<input name="from" type="date" required>')}${field('Đến ngày', '<input name="to" type="date" required>')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('percent')} Lập bảng</button></div></form><div id="sd"></div>
      <div class="card"><h3>Bảng đối soát</h3>${sts.length ? `<table><tr><th>Mã</th><th>Đối tác</th><th>Kỳ</th><th class="num">Phòng khám trả</th><th class="num">Đối tác trả</th><th class="num">Ròng</th><th>Trạng thái</th><th></th></tr>
      ${sts.map(s => `<tr><td>${esc(s.code)}</td><td>${esc(s.partner_name)}</td><td>${esc(s.period_from)} → ${esc(s.period_to)}</td><td class="num">${money(s.total_pay)}</td><td class="num">${money(s.total_receive)}</td><td class="num">${money(s.net)}</td><td><span class="tag ${ST[s.status][0]}">${ST[s.status][1]}</span></td><td class="actions">
      <button class="ghost btn-icon" title="Chi tiết" aria-label="Chi tiết" data-v="${s.id}">${ic('eye')}</button>${s.status === 'draft' ? `<button class="ghost" data-a="ack" data-id="${s.id}">Đối tác xác nhận${s.partner_ack ? ' ✓' : ''}</button><button data-a="confirm" data-id="${s.id}">Chốt</button><button class="ghost danger" data-a="discard" data-id="${s.id}">Hủy nháp</button>` : ''}${s.status === 'confirmed' ? `<button data-a="pay" data-id="${s.id}">Đã thanh toán</button>` : ''}</td></tr>`).join('')}</table>` : App.empty('Chưa có bảng đối soát', 'percent')}</div>
      <form class="card" id="rf"><h3>Thêm quy tắc hoa hồng</h3><div class="form-grid">${field('Hợp đồng', `<select name="contract_id">${cts.filter(c => c.status === 'active').map(c => `<option value="${c.id}">${esc(c.contract_no)} · ${esc(c.partner_name)}</option>`).join('')}</select>`)}
        ${field('Loại dịch vụ', `<select name="service_type">${Object.entries(TY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`)}${field('Cách tính', `<select name="kind">${Object.entries(KD).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`)}
        ${field('Giá trị (% hoặc ₫)', '<input name="value" type="number" step="any" min="0" value="0">')}${field('Bậc (JSON: [{"from":0,"rate":5}])', '<input name="tiers">')}${field('Chiều thu', '<select name="direction"><option value="pay">Phòng khám trả đối tác</option><option value="receive">Đối tác trả phòng khám</option></select>')}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="pri">${ic('plus')} Thêm quy tắc</button></div></form>
      <div class="card"><h3>Quy tắc</h3>${rules.length ? `<table><tr><th>Hợp đồng</th><th>Loại</th><th>Cách tính</th><th class="num">Giá trị</th><th>Chiều</th><th></th></tr>${rules.map(r => `<tr><td>${esc(r.contract_no)}</td><td>${TY[r.service_type]}</td><td>${KD[r.kind]}</td><td class="num">${r.kind === 'tiered' ? r.tiers.map(t => `≥${t.from}: ${t.rate}%`).join(', ') : r.kind === 'fixed' ? money(r.value) : r.value + '%'}</td><td>${r.direction === 'pay' ? 'Phòng khám trả' : 'Đối tác trả'}</td>
      <td>${r.active ? `<button class="ghost" data-dx="${r.id}">Ngừng áp dụng</button>` : '<span class="tag">Đã ngừng</span>'}</td></tr>`).join('')}</table>` : App.empty('Chưa có quy tắc (hợp đồng có tỷ lệ hoa hồng sẽ dùng làm mặc định)', 'percent')}</div>`;
    el.querySelector('#sf').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target); f.partner_id = Number(f.partner_id); const r = await api('/api/ph/commission/statements', 'POST', f);
      App.toast(`Đã lập ${r.code}: ${r.lines} giao dịch${r.skipped.length ? `, bỏ qua ${r.skipped.length}` : ''}`); render();
    };
    el.querySelector('#rf').onsubmit = async (e) => {
      e.preventDefault(); const f = App.form(e.target); f.contract_id = Number(f.contract_id); if (f.kind === 'tiered') f.tiers = JSON.parse(f.tiers || '[]'); else delete f.tiers;
      await api('/api/ph/commission/rules', 'POST', f); render();
    };
    el.querySelectorAll('[data-dx]').forEach(b => b.onclick = async () => { await api(`/api/ph/commission/rules/${b.dataset.dx}/deactivate`, 'POST', {}); render(); });
    el.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const id = b.dataset.id, a = b.dataset.a, base = `/api/ph/commission/statements/${id}/`;
      if (a === 'ack') { const n = prompt('Tên người đại diện đối tác xác nhận:'); if (!n) return; await api(base + 'partner-ack', 'POST', { name: n }); }
      if (a === 'confirm') await api(base + 'confirm', 'POST', {});
      if (a === 'pay') await api(base + 'pay', 'POST', { method: 'bank' });
      if (a === 'discard') await api(base + 'discard', 'POST', {});
      render();
    });
    el.querySelectorAll('[data-v]').forEach(b => b.onclick = async () => {
      const s = await api('/api/ph/commission/statements/' + b.dataset.v);
      el.querySelector('#sd').innerHTML = `<div class="card"><h3>${esc(s.code)} · ${esc(s.partner_name)}</h3><table><tr><th>Ngày</th><th>Loại</th><th class="num">Cơ sở tính</th><th>Chiều</th><th class="num">Hoa hồng</th><th>Ghi chú</th></tr>
        ${s.lines.map(l => `<tr><td>${esc(l.txn_date)}</td><td>${esc(TY[l.service_type] || 'Điều chỉnh')}</td><td class="num">${money(l.base_amount)}</td><td>${l.direction === 'pay' ? 'Trả' : 'Thu'}</td><td class="num">${money(l.amount)}</td><td>${esc(l.note || '')}</td></tr>`).join('')}</table>
        <a href="/api/ph/commission/statements/${s.id}/export" download><button type="button">${ic('download')} Xuất Excel (CSV)</button></a></div>`;
    });
  }
  await render();
});
