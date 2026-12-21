// Tab "BHYT & bảo hiểm" (finance): lô hồ sơ BHYT (TC-14), công nợ bảo hiểm tư nhân (TC-16), khoản phải thu.
App.view('fin_claims', async (el, App) => {
  const API = '/api/finance', api = (u, m, b) => App.api(API + u, m, b);
  const STB = { draft: 'Nháp', validated: 'Đã kiểm tra', submitted: 'Đã gửi', reviewed: 'Đã giám định', closed: 'Đã đóng', cancelled: 'Đã hủy' };
  const STI = { pending: 'Chờ gửi', submitted: 'Đã gửi', approved: 'Đã duyệt', rejected: 'Từ chối', paid: 'Đã thanh toán', to_patient: 'Chuyển người bệnh' };
  const STR = { open: 'Đang nợ', settled: 'Đã tất toán', written_off: 'Đã xóa nợ' };
  const PAYER = { bhyt: 'BHXH', insurer: 'Hãng bảo hiểm', patient: 'Người bệnh' };
  const RES = { none: 'Chưa xử lý', adjust: 'Điều chỉnh giảm thu', receivable: 'Phải thu BHXH', patient: 'Chuyển người bệnh' };
  let tab = 'bh', batchId = null;
  const tagOf = (s) => ['approved', 'paid', 'settled', 'closed', 'validated'].includes(s) ? 'ok' : ['rejected', 'cancelled', 'to_patient', 'written_off'].includes(s) ? 'bad' : 'warn';
  const tag = (s, map) => `<span class="tag ${tagOf(s)}">${App.esc(map[s] || s)}</span>`;
  const stat = (l, v) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`;
  const m = (v) => App.money(v ?? 0);
  const scopeQ = () => ['rg', 'br'].map((id, i) => { const v = el.querySelector('#' + id)?.value; return v ? `&${i ? 'branch_id' : 'region_id'}=${v}` : ''; }).join('');
  const link = (href, label, ic = 'download') => `<a href="${href}" target="_blank" rel="noopener">${App.icon(ic, 16)} ${label}</a>`;
  const note = (t) => `<p class="tag warn">${App.icon('alert-triangle', 14)} ${App.esc(t)}</p>`;

  el.innerHTML = `<div class="toolbar"><select id="rg" aria-label="Khu vực"><option value="">Tất cả khu vực</option></select><select id="br" aria-label="Chi nhánh"><option value="">Tất cả chi nhánh</option></select></div>
    <div class="tabs" role="tablist">${[['bh', 'shield', 'Hồ sơ BHYT'], ['ins', 'briefcase', 'Bảo hiểm tư nhân'], ['rv', 'coins', 'Khoản phải thu']].map(([k, ic, l]) => `<button data-t="${k}" role="tab">${App.icon(ic, 16)} ${l}</button>`).join('')}</div><div id="out"></div>`;
  const out = el.querySelector('#out');

  // ---------- Hồ sơ BHYT
  const views = {
    async bh() {
      if (batchId) return batch(batchId);
      const rows = await api('/claims/batches');
      out.innerHTML = `<div class="card"><h3>Lập lô hồ sơ đề nghị thanh toán BHYT</h3><form id="nf" class="form-grid">
        <label>Từ ngày<input type="date" name="from" value="${App.today().slice(0, 8)}01" required></label><label>Đến ngày<input type="date" name="to" value="${App.today()}" required></label>
        <label>Mã cơ sở KCB (5 số, bỏ trống = theo cấu hình)<input name="facility_code" maxlength="5" inputmode="numeric"></label>
        <div><button class="pri" type="submit">${App.icon('plus', 16)} Lập lô</button></div></form><div id="nres"></div></div>
        <div class="card"><h3>Các lô hồ sơ</h3>${rows.length ? `<div><table><thead><tr><th>Mã lô</th><th>Kỳ</th><th>Trạng thái</th><th class="num">Số hồ sơ</th><th class="num">Đề nghị</th><th class="num">Được duyệt</th><th class="num">Xuất toán</th><th></th></tr></thead><tbody>${rows.map(b => `<tr><td>${App.esc(b.code)}</td><td>${App.esc(b.period_from)} → ${App.esc(b.period_to)}</td><td>${tag(b.status, STB)}</td><td class="num">${b.record_count}</td><td class="num">${m(b.total_claimed)}</td><td class="num">${b.status === 'submitted' || ['draft', 'validated'].includes(b.status) ? '' : m(b.total_approved)}</td><td class="num">${b.status === 'submitted' || ['draft', 'validated'].includes(b.status) ? '' : m(b.total_rejected)}</td><td><button class="ghost" data-open="${b.id}">${App.icon('eye', 16)} Mở</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có lô hồ sơ', 'shield')}</div>
        <div class="card"><h3>Tổng hợp theo kỳ (báo cáo)</h3><div id="sum"></div></div>`;
      out.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { batchId = Number(b.dataset.open); views.bh(); });
      out.querySelector('#nf').onsubmit = async (e) => {
        e.preventDefault(); const v = App.form(e.target); if (!v.facility_code) delete v.facility_code;
        const box = out.querySelector('#nres');
        const res = await fetch(API + '/claims/batches', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify(v) }), d = await res.json().catch(() => ({}));
        if (res.ok) { App.toast('Đã lập lô ' + d.code); batchId = d.id; return views.bh(); }
        App.toast(d.error || 'Lỗi', true);
        box.innerHTML = (d.errors ? errList(d.errors) : '') + (d.skipped?.length ? '<p class="muted">' + d.skipped.length + ' hồ sơ đã nằm trong lô khác.</p>' : '');
      };
      try {
        const s = await api('/claims/summary?from=' + App.today().slice(0, 8) + '01&to=' + App.today() + scopeQ());
        out.querySelector('#sum').innerHTML = `<div class="stats">${stat('Đề nghị', m(s.totals.claimed))}${stat('Được duyệt', m(s.totals.approved))}${stat('Xuất toán', m(s.totals.rejected))}${stat('Xuất toán chưa xử lý', m(s.totals.unresolved))}</div><div class="toolbar">${link(`${API}/claims/summary?format=csv${scopeQ()}`, 'Xuất CSV')}</div>`;
      } catch { out.querySelector('#sum').innerHTML = '<p class="muted">Không có quyền xem báo cáo tổng hợp.</p>'; }
    },
  };
  const errList = (errs) => errs.length ? `<div>${errs.map(e => `<p class="tag ${e.blocking === false ? 'warn' : 'bad'}">${App.icon('alert-triangle', 14)} ${App.esc(e.ma_lk || '')} ${App.esc(e.patient || '')} ${App.esc(e.message || (e.reasons || []).join('; '))}</p>`).join(' ')}</div>` : '';

  async function batch(id) {
    const d = await api('/claims/batches/' + id), b = d.batch, closedLike = ['draft', 'validated'].includes(b.status);
    out.innerHTML = `<div class="toolbar"><button class="ghost" id="back">${App.icon('arrow-left', 16)} Danh sách lô</button>
      ${['xml1', 'xml2', 'xml3'].map(f => link(`${API}/claims/batches/${id}/xml?file=${f}`, f.toUpperCase() + '.xml')).join(' ')}${link(`${API}/claims/batches/${id}/report?format=csv`, 'Đối chiếu CSV')}</div>
      ${note(d.gateway.note)}
      <div class="stats">${stat('Mã lô', App.esc(b.code))}${stat('Trạng thái', tag(b.status, STB))}${stat('Đề nghị', m(b.total_claimed))}${stat('Được duyệt', closedLike || b.status === 'submitted' ? '—' : m(b.total_approved))}${stat('Xuất toán', closedLike || b.status === 'submitted' ? '—' : m(b.total_rejected))}</div>
      <div class="card"><form id="ff" class="toolbar"><label>Mã cơ sở KCB <input name="facility_code" value="${App.esc(b.facility_code)}" maxlength="5" ${b.status === 'draft' ? '' : 'disabled'}></label>
        ${b.status === 'draft' ? `<button class="ghost" type="submit">${App.icon('save', 16)} Lưu</button>` : ''}
        ${closedLike ? `<button class="pri" id="val">${App.icon('check', 16)} Kiểm tra cấu trúc XML</button>` : ''}
        ${b.status === 'validated' ? `<button class="pri" id="sub">${App.icon('upload', 16)} Gửi (mô phỏng)</button>` : ''}
        ${closedLike ? `<button class="danger" id="can">${App.icon('x', 16)} Hủy lô</button>` : ''}</form><div id="vres">${b.validation ? `<p class="muted">Kiểm tra lần cuối ${App.esc(b.validation.at)}: ${b.validation.ok ? 'đạt' : 'không đạt'}</p>${errList(b.validation.errors)}` : ''}</div>
        ${b.errors.length ? `<h3>Hồ sơ lỗi khi lập lô (không đưa vào lô, sửa dữ liệu rồi lập lại)</h3>${errList(b.errors)}` : ''}</div>
      <div class="card"><h3>Hồ sơ trong lô</h3><div><table><thead><tr><th>Mã LK</th><th>Người bệnh</th><th class="num">Đề nghị</th><th class="num">Được duyệt</th><th class="num">Xuất toán</th><th>Kết quả</th><th>Xử lý xuất toán</th></tr></thead><tbody>${d.items.map(i => `<tr><td>${App.esc(i.ma_lk)}</td><td>${App.esc(i.patient_name)}</td><td class="num">${m(i.claimed)}</td>
        <td class="num">${b.status === 'submitted' ? `<input type="number" min="0" max="${i.claimed}" value="${i.claimed}" data-ap="${i.id}" aria-label="Số tiền duyệt ${App.esc(i.ma_lk)}" style="width:8em">` : i.approved == null ? '' : m(i.approved)}</td>
        <td class="num">${i.rejected ? m(i.rejected) : ''}</td><td>${b.status === 'submitted' ? `<input data-rs="${i.id}" placeholder="Lý do xuất toán" aria-label="Lý do ${App.esc(i.ma_lk)}">` : App.esc(i.reject_reason || '')}</td>
        <td>${i.rejected > 0 ? (i.resolution === 'none' && b.status === 'reviewed' ? `<select data-res="${i.id}" aria-label="Cách xử lý"><option value="">Chọn cách xử lý…</option><option value="adjust">Điều chỉnh giảm thu (cần duyệt)</option><option value="patient">Chuyển người bệnh</option><option value="receivable">Giữ phải thu BHXH</option></select>` : App.esc(RES[i.resolution])) : ''}</td></tr>`).join('')}</tbody></table></div>
        ${b.status === 'submitted' ? `<div class="toolbar"><button class="pri" id="rs">${App.icon('save', 16)} Ghi kết quả giám định</button></div>` : ''}</div>
      ${d.adjustments.length ? `<div class="card"><h3>Điều chỉnh giảm thu</h3>${d.adjustments.map(a => `<p>${m(a.amount)} — ${App.esc(a.reason)} (${App.esc(a.created_at)})</p>`).join('')}</div>` : ''}`;
    const reload = () => batch(id), q = (s) => out.querySelector(s);
    q('#back').onclick = () => { batchId = null; views.bh(); };
    q('#ff').onsubmit = async (e) => { e.preventDefault(); await api('/claims/batches/' + id, 'PUT', App.form(e.target)); App.toast('Đã lưu'); reload(); };
    if (q('#val')) q('#val').onclick = async (e) => { e.preventDefault(); const r = await api(`/claims/batches/${id}/validate`, 'POST', {}); App.toast(r.ok ? 'Cấu trúc đạt' : `Còn ${r.blocking} lỗi chặn`, !r.ok); reload(); };
    if (q('#sub')) q('#sub').onclick = async (e) => { e.preventDefault(); const r = await api(`/claims/batches/${id}/submit`, 'POST', {}); App.toast('Đã gửi (mô phỏng): ' + r.ref); reload(); };
    if (q('#can')) q('#can').onclick = async (e) => { e.preventDefault(); const reason = prompt('Lý do hủy lô (≥ 5 ký tự)'); if (!reason) return; await api(`/claims/batches/${id}/cancel`, 'POST', { reason }); batchId = null; views.bh(); };
    if (q('#rs')) q('#rs').onclick = async () => {
      const items = d.items.map(i => ({ item_id: i.id, approved: Number(q(`[data-ap="${i.id}"]`).value), reject_reason: q(`[data-rs="${i.id}"]`).value }));
      await api(`/claims/batches/${id}/result`, 'POST', { items }); App.toast('Đã ghi kết quả giám định'); reload();
    };
    out.querySelectorAll('[data-res]').forEach(s => s.onchange = async () => {
      if (!s.value) return; const reason = prompt('Lý do xử lý (≥ 5 ký tự)'); if (!reason) { s.value = ''; return; }
      const body = { resolution: s.value, reason };
      if (s.value === 'adjust') { const ap = prompt('Mã phê duyệt (loại "adjust", do quản lý duyệt, số tiền ≥ khoản xuất toán)'); if (!ap) { s.value = ''; return; } body.approval_id = Number(ap); }
      try { await api(`/claims/items/${s.dataset.res}/resolve`, 'POST', body); App.toast('Đã xử lý khoản xuất toán'); reload(); } catch { s.value = ''; }
    });
  }

  // ---------- Bảo hiểm tư nhân
  views.ins = async () => {
    await api('/ins/claims/sync', 'POST', {}).catch(() => {});
    const [claims, ag, sm, rem, pays] = await Promise.all([api('/ins/claims'), api('/ins/aging?as_of=' + App.today() + scopeQ()).catch(() => null), api('/ins/summary?' + scopeQ().slice(1)).catch(() => null), api('/ins/reminders'), api('/ins/payments')]);
    const act = (c) => c.status === 'pending' ? `<button class="ghost" data-a="submit" data-id="${c.id}">Gửi hồ sơ</button>` : c.status === 'submitted' ? `<button class="ghost" data-a="approve" data-id="${c.id}">Duyệt</button> <button class="ghost" data-a="reject" data-id="${c.id}">Từ chối</button>` : c.status === 'rejected' ? `<button class="ghost" data-a="to-patient" data-id="${c.id}">Chuyển người bệnh</button>` : '';
    const open = claims.filter(c => c.status === 'approved' && c.outstanding > 0);
    out.innerHTML = `${rem.length ? `<div class="card"><h3>${App.icon('bell', 16)} Nhắc hạn thanh toán</h3>${rem.map(c => `<p class="tag bad">${App.esc(c.insurer)} · ${App.esc(c.receipt_code)} · hạn ${App.esc(c.due_date)} (quá ${c.days_overdue} ngày) · còn ${m(c.outstanding)}</p>`).join(' ')}</div>` : ''}
      <div class="card"><h3>Tuổi nợ theo hãng</h3>${ag ? `<div><table><thead><tr>${ag.columns.map(c => `<th class="${c.key === 'insurer' ? '' : 'num'}">${App.esc(c.label)}</th>`).join('')}</tr></thead><tbody>${[...ag.rows, ag.total, ...(ag.bhxh.claims ? [ag.bhxh] : [])].map(r => `<tr>${ag.columns.map(c => `<td class="${c.key === 'insurer' ? '' : 'num'}">${c.key === 'insurer' || c.key === 'claims' ? App.esc(r[c.key]) : m(r[c.key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="muted">${App.esc(ag.note)}</p><div class="toolbar">${link(`${API}/ins/aging?format=csv&as_of=${App.today()}${scopeQ()}`, 'Xuất CSV')}</div>` : '<p class="muted">Không có quyền xem báo cáo.</p>'}</div>
      ${sm?.rows.length ? `<div class="card"><h3>Trạng thái theo hãng</h3><div><table><thead><tr><th>Hãng</th>${sm.statuses.map(s => `<th class="num">${App.esc(STI[s])}</th>`).join('')}<th class="num">Còn phải thu</th></tr></thead><tbody>${sm.rows.map(r => `<tr><td>${App.esc(r.insurer)}</td>${sm.statuses.map(s => `<td class="num">${r['n_' + s]} · ${m(r['amt_' + s])}</td>`).join('')}<td class="num">${m(r.outstanding)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="card"><h3>Hồ sơ bảo hiểm tư nhân</h3>${claims.length ? `<div><table><thead><tr><th>Hãng</th><th>Phiếu thu</th><th>Người bệnh</th><th class="num">Đề nghị</th><th class="num">Được duyệt</th><th class="num">Đã nhận</th><th>Gửi / hạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>${claims.map(c => `<tr><td>${App.esc(c.insurer)}</td><td>${App.esc(c.receipt_code)}</td><td>${App.esc(c.patient_name)}</td><td class="num">${m(c.amount)}</td><td class="num">${c.approved_amount == null ? '' : m(c.approved_amount)}</td><td class="num">${m(c.paid_amount)}</td><td>${App.esc(c.submitted_at || '')}${c.due_date ? ' → ' + App.esc(c.due_date) : ''}</td><td>${tag(c.status, STI)} ${c.reject_reason ? `<span class="muted">${App.esc(c.reject_reason)}</span>` : ''}</td><td>${act(c)}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có hồ sơ bảo hiểm tư nhân', 'briefcase')}</div>
      <div class="card"><h3>Ghi nhận thanh toán theo lô</h3>${open.length ? `<form id="pf"><div class="form-grid"><label>Hãng<select name="insurer">${[...new Set(open.map(c => c.insurer))].map(i => `<option>${App.esc(i)}</option>`).join('')}</select></label>
        <label>Tổng lô (₫)<input type="number" name="amount" min="1" required></label><label>Mã tham chiếu<input name="ref"></label><label>Ngày nhận<input type="date" name="received_at" value="${App.today()}"></label></div>
        <div><table><thead><tr><th>Hồ sơ</th><th>Hãng</th><th class="num">Còn phải thu</th><th class="num">Phân bổ (₫)</th></tr></thead><tbody>${open.map(c => `<tr data-ins="${App.esc(c.insurer)}"><td>${App.esc(c.receipt_code)}</td><td>${App.esc(c.insurer)}</td><td class="num">${m(c.outstanding)}</td><td class="num"><input type="number" min="0" max="${c.outstanding}" data-al="${c.id}" aria-label="Phân bổ ${App.esc(c.receipt_code)}" style="width:9em"></td></tr>`).join('')}</tbody></table></div>
        <p class="muted" id="alsum">Tổng phân bổ: 0 ₫ (phải bằng tổng lô)</p><button class="pri" type="submit">${App.icon('save', 16)} Ghi nhận</button></form>` : '<p class="muted">Không có hồ sơ đã duyệt chờ thanh toán.</p>'}
        ${pays.length ? `<h3>Lô đã nhận</h3>${pays.map(p => `<p>${App.esc(p.received_at)} · ${App.esc(p.insurer)} · ${m(p.amount)} · ${p.allocations.length} hồ sơ ${p.ref ? '· ' + App.esc(p.ref) : ''}</p>`).join('')}` : ''}</div>`;
    out.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const id = b.dataset.id, a = b.dataset.a; let body = {};
      if (a === 'reject') { body.reason = prompt('Lý do hãng từ chối'); if (!body.reason) return; }
      if (a === 'approve') { const v = prompt('Số tiền được duyệt (bỏ trống = đủ số đề nghị)'); if (v === null) return; if (v) { body.approved_amount = Number(v); body.reason = prompt('Lý do duyệt thiếu') || ''; } }
      if (a === 'to-patient') { body.reason = prompt('Lý do chuyển về người bệnh (≥ 5 ký tự)'); if (!body.reason) return; }
      await api(`/ins/claims/${id}/${a}`, 'POST', body); App.toast('Đã cập nhật'); views.ins();
    });
    const pf = out.querySelector('#pf');
    if (pf) {
      const sum = () => { const s = [...pf.querySelectorAll('[data-al]')].reduce((a, i) => a + Number(i.value || 0), 0); out.querySelector('#alsum').textContent = `Tổng phân bổ: ${App.money(s)} (phải bằng tổng lô)`; return s; };
      const filt = () => pf.querySelectorAll('[data-ins]').forEach(r => { r.hidden = r.dataset.ins !== pf.insurer.value; if (r.hidden) r.querySelector('input').value = ''; });
      pf.insurer.onchange = () => { filt(); sum(); }; pf.addEventListener('input', sum); filt();
      pf.onsubmit = async (e) => {
        e.preventDefault(); const v = App.form(pf);
        const allocations = [...pf.querySelectorAll('[data-al]')].filter(i => Number(i.value) > 0).map(i => ({ claim_id: Number(i.dataset.al), amount: Number(i.value) }));
        await api('/ins/payments', 'POST', { insurer: v.insurer, amount: Number(v.amount), ref: v.ref, received_at: v.received_at, allocations }); App.toast('Đã ghi nhận thanh toán lô'); views.ins();
      };
    }
  };

  // ---------- Khoản phải thu
  views.rv = async () => {
    const rows = await api('/receivables');
    out.innerHTML = `<div class="card"><h3>Khoản phải thu từ BHXH / hãng bảo hiểm / người bệnh</h3>${rows.length ? `<div><table><thead><tr><th>Đối tượng</th><th>Ghi chú</th><th>Người bệnh</th><th class="num">Số tiền</th><th class="num">Đã thu</th><th>Trạng thái</th><th></th></tr></thead><tbody>${rows.map(v => `<tr><td>${App.esc(PAYER[v.payer_type])} ${App.esc(v.payer_ref || '')}</td><td>${App.esc(v.note || '')}</td><td>${App.esc(v.patient_name || '')}</td><td class="num">${m(v.amount)}</td><td class="num">${m(v.paid)}</td><td>${tag(v.status, STR)}</td><td>${v.status === 'open' ? `<button class="ghost" data-st="${v.id}" data-max="${v.outstanding}" data-pt="${v.payer_type}">Thu tiền</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có khoản phải thu', 'coins')}</div>`;
    out.querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
      const amount = Number(prompt('Số tiền thu (tối đa ' + b.dataset.max + ')', b.dataset.max)); if (!amount) return;
      await api(`/receivables/${b.dataset.st}/settle`, 'POST', { amount, fund: 'bank' }); App.toast('Đã ghi sổ quỹ tiền gửi'); views.rv();
    });
  };

  const draw = () => { el.querySelectorAll('.tabs [data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); }); return views[tab](); };
  el.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; batchId = null; draw(); });
  (async () => {
    try {
      const sc = await App.api(API + '/reports/scope'), rg = el.querySelector('#rg'), br = el.querySelector('#br');
      rg.innerHTML += sc.regions.map(r => `<option value="${r.id}">${App.esc(r.name)}</option>`).join('');
      br.innerHTML += sc.branches.map(b => `<option value="${b.id}" data-r="${b.region_id}">${App.esc(b.name)}</option>`).join('');
      if (sc.regions.length < 2 && sc.branches.length < 2) { rg.hidden = true; br.hidden = true; }
      rg.onchange = () => { br.value = ''; [...br.options].forEach(o => { o.hidden = !!(rg.value && o.value && o.dataset.r !== rg.value); }); draw(); };
      br.onchange = () => draw();
    } catch { el.querySelector('#rg').hidden = true; el.querySelector('#br').hidden = true; }
  })();
  draw();
});
