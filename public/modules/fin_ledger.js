// Tab "Sổ cái & thuế" (finance): bút toán, sổ cái, công nợ chi tiết, bảng cân đối phát sinh, kỳ kế toán, lãi lỗ & ngân sách, thuế.
// Không dùng onclick nội tuyến (CSP). Số liệu tạm tính đều kèm ghi chú "Tham khảo, kế toán xác nhận".
App.view('fin_ledger', async (el, App) => {
  const api = (u, m, b) => App.api('/api/finance' + u, m, b);
  const E = App.esc, M = App.money;
  const TABS = { je: ['log', 'Bút toán'], gl: ['database', 'Sổ cái'], sub: ['users', 'Công nợ chi tiết'], tb: ['table', 'Bảng cân đối'], pr: ['clock', 'Kỳ kế toán'], pl: ['chart', 'Lãi lỗ & ngân sách'], tx: ['percent', 'Thuế'] };
  const NUM = ['debit', 'credit', 'balance'];
  let tab = 'je', scope = { regions: [], branches: [] }, accounts = [], glAccount = '131', subAccount = '131', subParty = null, plMonth = App.today().slice(0, 7);

  el.innerHTML = `<div class="toolbar"><input type="date" id="from" value="${App.today().slice(0, 8)}01" aria-label="Từ ngày"><input type="date" id="to" value="${App.today()}" aria-label="Đến ngày">
    <select id="rg" aria-label="Khu vực"><option value="">Mọi khu vực</option></select><select id="br" aria-label="Chi nhánh"><option value="">Mọi chi nhánh</option></select>
    <button class="pri" id="run">${App.icon('refresh', 16)} Xem</button><button class="ghost" id="post" title="Sinh bút toán từ phiếu thu, thanh toán, hóa đơn, sổ quỹ chưa lên sổ">${App.icon('database', 16)} Ghi sổ tự động</button></div>
    <div class="tabs" role="tablist">${Object.entries(TABS).map(([k, [ic, l]]) => `<button data-t="${k}" role="tab">${App.icon(ic, 16)} ${l}</button>`).join('')}</div><div id="out"></div><div id="detail"></div>`;
  const out = el.querySelector('#out'), detail = el.querySelector('#detail'), $ = (id) => el.querySelector('#' + id);
  const qs = () => { const p = new URLSearchParams({ from: $('from').value, to: $('to').value }); if ($('rg').value) p.set('region_id', $('rg').value); if ($('br').value) p.set('branch_id', $('br').value); return p.toString(); };
  const csv = (u) => `<a href="/api/finance${u}${u.includes('?') ? '&' : '?'}format=csv" target="_blank" rel="noopener">${App.icon('download', 16)} Xuất CSV</a>`;
  const stat = (l, v) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`;
  const tag = (s) => `<span class="tag ${s === 'over' ? 'bad' : s === 'warn' ? 'warn' : s === 'ok' ? 'ok' : ''}">${{ over: 'Vượt', warn: 'Sắp hết', ok: 'Trong mức', none: 'Chưa đặt' }[s] || E(s)}</span>`;
  const pct = (x) => x == null ? '' : `${x > 0 ? '+' : ''}${x}%`;
  const note = (t) => `<p class="muted">${E(t)}</p>`;
  const table = (head, rows, numCols = []) => rows.length ? `<div><table><thead><tr>${head.map((h, i) => `<th class="${numCols.includes(i) ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${numCols.includes(i) ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : App.empty('Không có dữ liệu', 'database');
  const acctOptions = () => `<datalist id="acc">${accounts.map(a => `<option value="${E(a.code)}">${E(a.name)}</option>`).join('')}</datalist>`;

  try { scope = await App.api('/api/finance/reports/scope'); } catch { /* không có phạm vi báo cáo: bỏ lọc */ }
  $('rg').innerHTML += scope.regions.map(r => `<option value="${r.id}">${E(r.name)}</option>`).join('');
  $('br').innerHTML += scope.branches.map(b => `<option value="${b.id}">${E(b.name)}</option>`).join('');
  accounts = (await api('/gl/accounts')).accounts;

  // ---- mở chứng từ gốc của một bút toán
  async function trace(id) {
    const t = await api('/gl/trace/' + id), s = t.source, d = s.document;
    detail.innerHTML = `<div class="card"><h3>${App.icon('search', 18)} Chứng từ gốc của ${E(t.entry.code)}</h3>
      <p>${E(t.entry.memo)} <span class="muted">· ${E(t.entry.entry_date)} · ${E({ auto: 'tự động', manual: 'thủ công', reversal: 'đảo' }[t.entry.kind])}</span></p>
      ${t.reversal_of ? `<p class="tag warn">Đảo của ${E(t.reversal_of.code)}</p>` : ''}${t.reversed_by ? `<p class="tag bad">Đã bị đảo bởi ${E(t.reversed_by.code)}</p>` : ''}
      ${d ? `<div><table><tbody>${Object.entries(d).map(([k, v]) => `<tr><th>${E(k)}</th><td>${E(v ?? '')}</td></tr>`).join('')}</tbody></table></div>` : `<p class="muted">${s.type === 'manual' || !s.type ? 'Bút toán thủ công, không có chứng từ gốc ở module khác.' : 'Không còn dữ liệu chứng từ gốc.'}</p>`}
      ${s.attachments?.length ? `<p>Đính kèm: ${s.attachments.map(a => `<a href="/api/finance/attachments/${a.id}" target="_blank" rel="noopener">${E(a.filename)}</a>`).join(', ')}</p>` : ''}
      <div class="toolbar">${s.tab ? `<button class="ghost" id="open">${App.icon('external', 16)} Mở tab chứng từ</button>` : ''}<button class="ghost" id="closeD">${App.icon('x', 16)} Đóng</button></div></div>`;
    $('open')?.addEventListener('click', () => App.go(s.tab)); $('closeD').onclick = () => { detail.innerHTML = ''; };
    detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  const bindTrace = () => out.querySelectorAll('[data-trace]').forEach(b => b.onclick = () => trace(b.dataset.trace));
  const traceBtn = (id, label = 'Chứng từ') => `<button class="ghost" data-trace="${id}" title="Mở chứng từ gốc">${App.icon('search', 14)} ${label}</button>`;

  const views = {
    // ---------------- bút toán
    async je() {
      const j = await api('/gl/journal?' + qs() + '&q=' + encodeURIComponent(out.dataset.jq || ''));
      out.innerHTML = `<div class="toolbar"><input id="jq" value="${E(out.dataset.jq || '')}" placeholder="Tìm số bút toán, diễn giải, chứng từ" aria-label="Tìm"><button class="pri" id="new">${App.icon('plus', 16)} Lập bút toán thủ công</button>${csv('/gl/journal?' + qs())}</div>
        <div id="form"></div><div class="card"><h3>Sổ nhật ký chung</h3>${j.entries.length ? `<div><table><thead><tr><th>Số</th><th>Ngày</th><th>Diễn giải / tài khoản</th><th class="num">Nợ</th><th class="num">Có</th><th></th></tr></thead><tbody>${j.entries.map(e => `
          <tr><td><b>${E(e.code)}</b></td><td>${E(e.entry_date)}</td><td><b>${E(e.memo)}</b> <span class="tag ${e.kind === 'manual' ? 'warn' : e.kind === 'reversal' ? 'bad' : 'ok'}">${{ auto: 'tự động', manual: 'thủ công', reversal: 'đảo' }[e.kind]}</span></td><td></td><td></td>
          <td>${traceBtn(e.id)} ${e.kind !== 'reversal' ? `<button class="ghost" data-rev="${e.id}" title="Lập bút toán đảo">${App.icon('repeat', 14)} Đảo</button>` : ''}</td></tr>
          ${e.lines.map(l => `<tr><td></td><td></td><td>&nbsp;&nbsp;${E(l.account)}${l.party_name ? ` <span class="muted">· ${E(l.party_name)}</span>` : ''}</td><td class="num">${l.debit ? M(l.debit) : ''}</td><td class="num">${l.credit ? M(l.credit) : ''}</td><td></td></tr>`).join('')}`).join('')}</tbody></table></div>` : App.empty('Chưa có bút toán trong kỳ. Bấm "Ghi sổ tự động" để lên sổ các chứng từ.', 'log')}
        <p class="muted">${E(j.note)}</p></div>`;
      bindTrace();
      $('jq').onchange = (ev) => { out.dataset.jq = ev.target.value.trim(); views.je().catch(err); };
      out.querySelectorAll('[data-rev]').forEach(b => b.onclick = async () => {
        const reason = prompt('Lý do đảo bút toán (tối thiểu 5 ký tự):'); if (!reason) return;
        try { await api(`/gl/journal/${b.dataset.rev}/reverse`, 'POST', { reason }); App.toast('Đã lập bút toán đảo'); draw(); } catch (e) { App.toast(e.message, true); }
      });
      $('new').onclick = () => journalForm();
    },
    // ---------------- sổ cái
    async gl() {
      const l = await api(`/gl/ledger?account=${encodeURIComponent(glAccount)}&${qs()}`);
      out.innerHTML = `<div class="toolbar"><label>Tài khoản <input id="acct" list="acc" value="${E(glAccount)}" size="8" aria-label="Tài khoản"></label>${acctOptions()}<button class="pri" id="go">${App.icon('search', 16)} Xem sổ cái</button>${csv(`/gl/ledger?account=${encodeURIComponent(glAccount)}&${qs()}`)}</div>
        <div class="stats">${stat('Tài khoản', `${E(l.account.code)} · ${E(l.account.name)}`)}${stat('Dư đầu kỳ', M(l.opening))}${stat('Phát sinh Nợ', M(l.debit))}${stat('Phát sinh Có', M(l.credit))}${stat('Dư cuối kỳ', `<b>${M(l.closing)}</b>`)}</div>
        <div class="card"><h3>Sổ cái tài khoản ${E(l.account.code)}</h3>${table(['Ngày', 'Số BT', 'Chứng từ gốc', 'Diễn giải', 'Đối tượng', 'Nợ', 'Có', 'Số dư', ''], l.rows.map(x => [E(x.entry_date), E(x.entry_code), E(x.source_code || ''), E(x.memo), E(x.party_name || ''), x.debit ? M(x.debit) : '', x.credit ? M(x.credit) : '', M(x.balance), traceBtn(x.entry_id)]), [5, 6, 7])}</div>`;
      bindTrace(); const go = () => { glAccount = $('acct').value.trim() || '111'; views.gl().catch(err); }; $('go').onclick = go; $('acct').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    },
    // ---------------- công nợ chi tiết
    async sub() {
      const base = `account=${encodeURIComponent(subAccount)}&${qs()}`;
      const head = `<div class="toolbar"><label>Tài khoản <input id="acct" list="acc" value="${E(subAccount)}" size="8"></label>${acctOptions()}<input id="pq" placeholder="Tìm tên đối tượng"><button class="pri" id="go">${App.icon('search', 16)} Xem</button></div>`;
      if (subParty) {
        const s = await api(`/gl/subledger?${base}&party=${encodeURIComponent(subParty)}`);
        out.innerHTML = `${head}<div class="toolbar"><button class="ghost" id="back">${App.icon('arrow-left', 16)} Tất cả đối tượng</button>${csv(`/gl/subledger?${base}&party=${encodeURIComponent(subParty)}`)}</div>
          <div class="stats">${stat('Đối tượng', E(s.party.party_name || subParty))}${stat('Dư đầu kỳ', M(s.opening))}${stat('Phát sinh Nợ', M(s.debit))}${stat('Phát sinh Có', M(s.credit))}${stat('Dư cuối kỳ', `<b>${M(s.closing)}</b>`)}</div>
          <div class="card">${table(['Ngày', 'Số BT', 'Chứng từ gốc', 'Diễn giải', 'Nợ', 'Có', 'Số dư', ''], s.rows.map(x => [E(x.entry_date), E(x.entry_code), E(x.source_code || ''), E(x.memo), x.debit ? M(x.debit) : '', x.credit ? M(x.credit) : '', M(x.balance), traceBtn(x.entry_id)]), [4, 5, 6])}</div>`;
        bindTrace(); $('back').onclick = () => { subParty = null; draw(); };
      } else {
        const s = await api(`/gl/subledger?${base}&q=${encodeURIComponent(out.dataset.pq || '')}`);
        out.innerHTML = `${head}<div class="stats">${stat('Số đối tượng', s.parties.length)}${stat('Tổng dư cuối kỳ', `<b>${M(s.total_closing)}</b>`)}</div>
          <div class="card"><h3>Sổ chi tiết công nợ tài khoản ${E(s.account.code)}</h3>${s.parties.length ? `<div><table><thead><tr><th>Loại</th><th>Đối tượng</th><th class="num">Dư đầu kỳ</th><th class="num">Phát sinh Nợ</th><th class="num">Phát sinh Có</th><th class="num">Dư cuối kỳ</th><th></th></tr></thead><tbody>${s.parties.map(p => `<tr><td>${E(p.party_type)}</td><td>${E(p.party_name || '')}</td><td class="num">${M(p.opening)}</td><td class="num">${M(p.debit)}</td><td class="num">${M(p.credit)}</td><td class="num">${M(p.closing)}</td>
            <td><button class="ghost" data-party="${E(p.party_type)}:${p.party_id}">${App.icon('eye', 14)} Chi tiết</button></td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có công nợ trong kỳ', 'users')}<div class="toolbar">${csv(`/gl/subledger?${base}`)}</div></div>`;
        $('pq').value = out.dataset.pq || '';
        out.querySelectorAll('[data-party]').forEach(b => b.onclick = () => { subParty = b.dataset.party; draw(); });
      }
      const go = () => { subAccount = $('acct').value.trim() || '131'; out.dataset.pq = $('pq')?.value || ''; subParty = null; views.sub().catch(err); }; $('go').onclick = go;
    },
    // ---------------- bảng cân đối phát sinh
    async tb() {
      const t = await api('/gl/trial?' + qs());
      out.innerHTML = `<div class="stats">${stat('Cân đối', t.balanced ? '<span class="tag ok">Cân</span>' : '<span class="tag bad">Lệch</span>')}${stat('Tổng phát sinh Nợ', M(t.total.debit))}${stat('Tổng phát sinh Có', M(t.total.credit))}</div>
        <div class="card"><h3>Bảng cân đối số phát sinh</h3>${table(['Tài khoản', 'Tên', 'Đầu kỳ Nợ', 'Đầu kỳ Có', 'Phát sinh Nợ', 'Phát sinh Có', 'Cuối kỳ Nợ', 'Cuối kỳ Có'],
          [...t.rows.map(x => [E(x.code), E(x.name), ...['open_debit', 'open_credit', 'debit', 'credit', 'close_debit', 'close_credit'].map(k => x[k] ? M(x[k]) : '')]),
            ['', '<b>Cộng</b>', ...['open_debit', 'open_credit', 'debit', 'credit', 'close_debit', 'close_credit'].map(k => `<b>${M(t.total[k])}</b>`)]], [2, 3, 4, 5, 6, 7])}<div class="toolbar">${csv('/gl/trial?' + qs())}</div></div>`;
    },
    // ---------------- kỳ kế toán
    async pr() {
      const p = (await api('/gl/periods?' + qs())).periods;
      out.innerHTML = `<div class="card"><h3>Kỳ kế toán</h3>${p.length ? `<div><table><thead><tr><th>Kỳ</th><th>Trạng thái</th><th class="num">Bút toán</th><th class="num">Phát sinh Nợ</th><th class="num">Phát sinh Có</th><th></th></tr></thead><tbody>${p.map(x => `<tr><td>${E(x.period)}</td>
        <td>${x.status === 'closed' ? `<span class="tag ok">${App.icon('lock', 12)} Đã khóa ${E(App.date(x.closed_at))}</span>` : '<span class="tag warn">Đang mở</span>'}</td><td class="num">${x.entries}</td><td class="num">${M(x.debit)}</td><td class="num">${M(x.credit)}</td>
        <td>${x.status === 'open' && x.period <= App.today().slice(0, 7) ? `<button class="danger" data-close="${E(x.period)}">${App.icon('lock', 14)} Khóa kỳ</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có kỳ nào', 'clock')}
        ${note('Khóa kỳ: ghi nốt chứng từ chưa lên sổ, kiểm tra mọi bút toán cân Nợ = Có, rồi không cho ghi thêm vào kỳ. Không mở lại kỳ đã khóa; sai sót ghi bút toán đảo ở kỳ đang mở.')}</div>`;
      out.querySelectorAll('[data-close]').forEach(b => b.onclick = async () => {
        if (!confirm(`Khóa kỳ ${b.dataset.close}? Không thể mở lại.`)) return;
        try { await api(`/gl/periods/${b.dataset.close}/close`, 'POST', {}); App.toast('Đã khóa kỳ ' + b.dataset.close); draw(); } catch (e) { App.toast(e.message, true); }
      });
    },
    // ---------------- lãi lỗ & ngân sách
    async pl() {
      const cmp = out.dataset.cmp || 'prev', cc = out.dataset.cc || '';
      const [r, cents, bud, bl] = await Promise.all([api(`/reports/pnl?${qs()}&compare=${cmp}${cc ? '&cost_center=' + encodeURIComponent(cc) : ''}`), api('/cost-centers'), api('/reports/budget?month=' + plMonth), api('/budgets?month=' + plMonth)]);
      const saved = Object.fromEntries(bl.items.filter(x => !x.cost_center).map(x => [x.category, x.amount]));
      out.innerHTML = `<div class="toolbar"><select id="cmp" aria-label="So sánh"><option value="prev">So với kỳ trước</option><option value="yoy">So với cùng kỳ năm trước</option></select>
        <select id="cc" aria-label="Trung tâm chi phí"><option value="">Mọi trung tâm chi phí</option>${cents.filter(c => c.active).map(c => `<option value="${E(c.code)}">${E(c.name)}</option>`).join('')}</select>${csv(`/reports/pnl?${qs()}&compare=${cmp}`)}</div>
        <div class="stats">${stat('Doanh thu thuần', M(r.net_revenue))}${stat('Giá vốn', M(r.cogs))}${stat('Chi phí', M(r.total_expense))}${stat('Lợi nhuận', `<b>${M(r.profit)}</b>`)}</div>
        <div class="card"><h3>Kết quả kinh doanh ${r.previous ? `<span class="muted">(so với ${E(r.previous.from)} → ${E(r.previous.to)})</span>` : ''}</h3>
          ${table(['Khoản mục', 'Kỳ này', 'Kỳ so sánh', 'Chênh lệch', '%'], r.comparison.map(x => [E(x.label), M(x.current), x.previous == null ? '' : M(x.previous), x.diff == null ? '' : M(x.diff), E(pct(x.pct))]), [1, 2, 3, 4])}
          <p class="tag ${r.budget.over ? 'bad' : r.budget.warn ? 'warn' : 'ok'}">Ngân sách các tháng trong kỳ: ${M(r.budget.amount)} · thực chi ${M(r.budget.actual)}${r.budget.used_pct != null ? ` (${r.budget.used_pct}%)` : ''}${r.budget.over ? ' · VƯỢT NGÂN SÁCH' : ''}</p>
          ${r.notes.map(note).join('')}</div>
        <div class="card"><h3>Chi phí theo khoản mục</h3>${table(['Khoản mục', 'Nhóm', 'Số tiền', ''], r.expenses.map(x => [E(x.label), E(x.class), M(x.total), x.category === 'khau_hao' ? '' : `<button class="ghost" data-exp="${E(x.category)}">${App.icon('search', 14)} Phiếu chi</button>`]), [2])}<div id="exp"></div></div>
        <div class="card"><h3>Ngân sách tháng <input type="month" id="bm" value="${E(plMonth)}" aria-label="Tháng ngân sách"></h3>
          ${bud.alerts.length ? bud.alerts.map(a => `<p class="tag ${a.status === 'over' ? 'bad' : 'warn'}">${App.icon('alert-triangle', 14)} ${E(a.message)}</p>`).join(' ') : ''}
          ${table(['Danh mục', 'Trung tâm', 'Ngân sách', 'Thực chi', '% dùng', 'Trạng thái'], bud.rows.map(x => [E(x.label), E(x.cost_center), x.budget == null ? '' : M(x.budget), M(x.actual), x.used_pct == null ? '' : x.used_pct + '%', tag(x.status)]), [2, 3, 4])}
          <form id="bf"><div class="form-grid">${bl.categories.map(c => `<label>${E(c)}<input type="number" min="0" name="${E(c)}" value="${saved[c] ?? ''}" placeholder="Chưa đặt"></label>`).join('')}</div>
          <div class="toolbar"><button class="pri">${App.icon('save', 16)} Lưu ngân sách tháng</button>${csv('/reports/budget?month=' + plMonth)}</div></form></div>`;
      $('cmp').value = cmp; $('cc').value = cc;
      $('cmp').onchange = (e) => { out.dataset.cmp = e.target.value; views.pl().catch(err); }; $('cc').onchange = (e) => { out.dataset.cc = e.target.value; views.pl().catch(err); };
      $('bm').onchange = (e) => { plMonth = e.target.value || plMonth; views.pl().catch(err); };
      $('bf').onsubmit = async (e) => {
        e.preventDefault(); const f = App.form(e.target), items = Object.entries(f).filter(([, v]) => v !== '' && v != null).map(([category, amount]) => ({ category, amount: Number(amount) }));
        if (!items.length) return App.toast('Nhập ít nhất một khoản ngân sách', true);
        try { await api('/budgets', 'PUT', { month: plMonth, items }); App.toast('Đã lưu ngân sách'); views.pl().catch(err); } catch (er) { App.toast(er.message, true); }
      };
      out.querySelectorAll('[data-exp]').forEach(b => b.onclick = async () => {
        const x = await api(`/reports/expenses?${qs()}&category=${encodeURIComponent(b.dataset.exp)}${cc ? '&cost_center=' + encodeURIComponent(cc) : ''}`);
        $('exp').innerHTML = table(['Số phiếu chi', 'Ngày', 'Diễn giải', 'Trung tâm', 'Số tiền', 'Chứng từ'], x.rows.map(y => [E(y.code), E(App.date(y.occurred_at)), E(y.memo || ''), E(y.cost_center || ''), M(y.amount),
          y.attachments.length ? y.attachments.map(a => `<a href="/api/finance/attachments/${a.id}" target="_blank" rel="noopener">${E(a.filename)}</a>`).join(', ') : '<span class="muted">chưa đính kèm</span>']), [4]);
      });
    },
    // ---------------- thuế
    async tx() {
      const [o, inp, rates, svcs] = await Promise.all([api('/tax/output?' + qs()), api('/tax/input?' + qs()), api('/tax/rates'), api('/services')]);
      const per = out.dataset.per || App.today().slice(0, 7), vr = await api('/tax/vat-return?period=' + encodeURIComponent(per));
      const yr = per.slice(0, 4), cit = await api(`/tax/cit-estimate?year=${yr}&quarter=${Math.ceil(Number(per.slice(5, 7) || 1) / 3)}`).catch(() => null);
      out.innerHTML = `<div class="card"><h3>Tờ khai GTGT tạm tính <input id="per" value="${E(per)}" size="9" aria-label="Kỳ tính thuế" title="YYYY-MM hoặc YYYY-Qn"></h3>
        <div class="stats">${stat('Thuế đầu ra', M(vr.output.vat))}${stat('Thuế đầu vào được khấu trừ', M(vr.input.deductible_vat))}${stat('Phải nộp', `<b>${M(vr.payable)}</b>`)}${stat('Còn được khấu trừ', M(vr.carry_forward))}</div>
        ${table(['Thuế suất', 'Doanh số chưa thuế', 'Thuế GTGT'], vr.output.rows.map(x => [E(x.label), M(x.net), M(x.vat)]), [1, 2])}<div class="toolbar">${csv('/tax/vat-return?period=' + encodeURIComponent(per))}</div>${vr.notes.map(note).join('')}${note(vr.note)}</div>
        ${cit ? `<div class="card"><h3>Thuế TNDN tạm tính (${E(cit.quarter ? 'quý ' + cit.quarter : 'năm')}/${cit.year})</h3><div class="stats">${stat('Lợi nhuận trước thuế', M(cit.profit_before_tax))}${stat(`Thuế tạm tính (${cit.rate * 100}%)`, `<b>${M(cit.cit_estimate)}</b>`)}${stat('Lũy kế từ đầu năm', M(cit.ytd.cit_estimate))}</div>${cit.notes.map(note).join('')}${note(cit.note)}</div>` : ''}
        <div class="card"><h3>Bảng kê hóa đơn đầu ra</h3><div class="stats">${stat('Số hóa đơn', o.totals.count)}${stat('Tổng giá trị', M(o.totals.total))}${stat('Thuế GTGT', M(o.totals.vat))}${stat('Lệch dòng/tiêu đề', o.mismatches.length ? `<span class="tag bad">${o.mismatches.length}</span>` : '<span class="tag ok">0</span>')}</div>
          ${table(['Ký hiệu - số', 'Ngày', 'Loại', 'Người mua', 'Chưa thuế', 'Thuế GTGT', 'Tổng'], o.invoices.map(i => [E(`${i.symbol}-${i.number}`), E((i.issued_at || '').slice(0, 10)), E(i.kind), E(i.buyer_org || i.buyer_name || ''), M(i.net), M(i.vat_amount), M(i.total)]), [4, 5, 6])}
          <div class="toolbar">${csv('/tax/output?' + qs())}</div>${o.notes.map(note).join('')}</div>
        <div class="card"><h3>Bảng kê hóa đơn đầu vào</h3>
          <form id="inf"><div class="form-grid"><label>Nhà cung cấp<input name="supplier_name" required></label><label>MST<input name="supplier_tax_code" inputmode="numeric"></label><label>Ký hiệu<input name="invoice_symbol"></label><label>Số hóa đơn<input name="invoice_no" required></label>
          <label>Ngày<input type="date" name="invoice_date" value="${App.today()}" required></label><label>Giá trị chưa thuế (₫)<input type="number" name="net" required></label><label>Thuế suất<select name="vat_rate"><option value="0.1">10%</option><option value="0.08">8%</option><option value="0.05">5%</option><option value="0">0%</option><option value="">Không chịu thuế</option></select></label>
          <label>Được khấu trừ<select name="deductible"><option value="1">Có</option><option value="0">Không</option></select></label><label>Ghi chú<input name="memo"></label></div><div class="toolbar"><button class="pri">${App.icon('plus', 16)} Thêm hóa đơn đầu vào</button></div></form>
          ${table(['Ngày', 'Ký hiệu - số', 'Nhà cung cấp', 'Chưa thuế', 'Thuế', 'Khấu trừ'], inp.rows.map(x => [E(x.invoice_date), E(`${x.invoice_symbol || ''} ${x.invoice_no}`), E(x.supplier_name), M(x.net), M(x.vat), x.deductible ? '<span class="tag ok">Có</span>' : '<span class="tag">Không</span>']), [3, 4])}
          <div class="toolbar">${csv('/tax/input?' + qs())}</div></div>
        <div class="card"><h3>Thuế suất GTGT theo dịch vụ</h3>
          <form id="rf"><div class="form-grid"><label>Dịch vụ<select name="service_id" required>${svcs.services.map(s => `<option value="${s.id}">${E(s.code)} · ${E(s.name)}</option>`).join('')}</select></label>
          <label>Thuế suất<select name="rate"><option value="">Không chịu thuế (khám chữa bệnh)</option><option value="0">0%</option><option value="0.05">5%</option><option value="0.08">8%</option><option value="0.1">10%</option></select></label>
          <label>Hiệu lực từ<input type="date" name="valid_from" value="${App.today()}" required></label><label>Đến (tùy chọn)<input type="date" name="valid_to"></label><label>Ghi chú<input name="note"></label></div>
          <div class="toolbar"><button class="pri">${App.icon('save', 16)} Thêm thuế suất</button></div></form>
          ${table(['Dịch vụ', 'Thuế suất', 'Từ', 'Đến', 'Ghi chú'], rates.map(x => [E(`${x.service_code} · ${x.service_name}`), x.rate == null ? 'KCT' : `${Math.round(x.rate * 1000) / 10}%`, E(x.valid_from), E(x.valid_to || ''), E(x.note || '')]))}
          ${note('Khám chữa bệnh không chịu thuế GTGT (Luật Thuế GTGT 48/2024/QH15, Điều 5). Bản ghi có hiệu lực mới nhất được ưu tiên; sổ thuế suất chỉ thêm, không sửa.')}</div>`;
      $('per').onchange = (e) => { out.dataset.per = e.target.value.trim(); views.tx().catch(err); };
      $('inf').onsubmit = async (e) => {
        e.preventDefault(); const b = App.form(e.target); b.net = Number(b.net); b.vat_rate = b.vat_rate === '' ? null : Number(b.vat_rate); b.deductible = Number(b.deductible);
        for (const k of ['supplier_tax_code', 'invoice_symbol', 'memo']) if (!b[k]) delete b[k];
        try { await api('/tax/input', 'POST', b); App.toast('Đã thêm hóa đơn đầu vào'); views.tx().catch(err); } catch (er) { App.toast(er.message, true); }
      };
      $('rf').onsubmit = async (e) => {
        e.preventDefault(); const b = App.form(e.target); b.service_id = Number(b.service_id); b.rate = b.rate === '' ? null : Number(b.rate); if (!b.valid_to) delete b.valid_to; if (!b.note) delete b.note;
        try { await api('/tax/rates', 'POST', b); App.toast('Đã thêm thuế suất'); views.tx().catch(err); } catch (er) { App.toast(er.message, true); }
      };
    },
  };

  // ---- form bút toán thủ công
  function journalForm() {
    const f = out.querySelector('#form'); let rows = [{}, {}];
    const draw1 = () => {
      const dr = rows.reduce((a, x) => a + (Number(x.debit) || 0), 0), cr = rows.reduce((a, x) => a + (Number(x.credit) || 0), 0);
      f.innerHTML = `<form class="card" id="jf"><h3>Bút toán thủ công</h3>${acctOptions()}<div class="form-grid"><label>Ngày<input type="date" name="date" value="${App.today()}" required></label><label>Diễn giải / lý do<input name="memo" required minlength="3"></label></div>
        <div><table><thead><tr><th>Tài khoản</th><th class="num">Nợ</th><th class="num">Có</th><th>Đối tượng</th><th></th></tr></thead><tbody>${rows.map((x, i) => `<tr><td><input list="acc" data-i="${i}" data-k="account" value="${E(x.account || '')}" size="7" aria-label="Tài khoản"></td>
          <td><input type="number" min="0" data-i="${i}" data-k="debit" value="${x.debit || ''}" aria-label="Nợ"></td><td><input type="number" min="0" data-i="${i}" data-k="credit" value="${x.credit || ''}" aria-label="Có"></td>
          <td><input data-i="${i}" data-k="party_name" value="${E(x.party_name || '')}" aria-label="Đối tượng"></td><td>${rows.length > 2 ? `<button type="button" class="btn-icon" data-del="${i}" title="Xóa dòng" aria-label="Xóa dòng">${App.icon('x', 14)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
        <div class="toolbar"><button type="button" class="ghost" id="addl">${App.icon('plus', 16)} Thêm dòng</button><span class="tag ${dr === cr && dr > 0 ? 'ok' : 'bad'}">Nợ ${M(dr)} · Có ${M(cr)}${dr === cr && dr > 0 ? ' · cân' : ' · chưa cân'}</span>
        <button class="pri">${App.icon('save', 16)} Ghi sổ</button><button type="button" class="ghost" id="cancelf">Hủy</button></div></form>`;
      f.querySelectorAll('[data-k]').forEach(inp => inp.onchange = () => { rows[inp.dataset.i][inp.dataset.k] = inp.value; draw1(); });
      f.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { rows.splice(Number(b.dataset.del), 1); draw1(); });
      f.querySelector('#addl').onclick = () => { rows.push({}); draw1(); }; f.querySelector('#cancelf').onclick = () => { f.innerHTML = ''; };
      f.querySelector('#jf').onsubmit = async (e) => {
        e.preventDefault(); const b = App.form(e.target);
        const lines = rows.filter(x => x.account).map(x => ({ account: x.account.trim(), debit: Number(x.debit) || 0, credit: Number(x.credit) || 0, ...(x.party_name ? { party_name: x.party_name } : {}) }));
        try { await api('/gl/journal', 'POST', { date: b.date, memo: b.memo, lines }); App.toast('Đã ghi bút toán'); draw(); } catch (er) { App.toast(er.message, true); }
      };
    };
    draw1();
  }

  const err = (e) => { out.innerHTML = `<div class="card"><p class="tag bad">${App.icon('alert-triangle', 14)} ${E(e.message || e)}</p></div>`; };
  const draw = () => {
    el.querySelectorAll('.tabs [data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); });
    detail.innerHTML = ''; return views[tab]().catch(err);
  };
  el.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; draw(); });
  $('run').onclick = draw;
  $('rg').onchange = () => { $('br').value = ''; };
  $('post').onclick = async () => {
    try { const r = await api('/gl/post', 'POST', {}); const n = r.receipt + r.payment + r.refund + r.advance + r.invoice + r.cashbook + r.receipt_cancel + r.invoice_void;
      App.toast(n ? `Đã ghi sổ ${n} bút toán tự động` : 'Không có chứng từ mới cần ghi sổ'); if (r.unmapped.length) App.toast(`${r.unmapped.length} phiếu sổ quỹ chưa có tài khoản ánh xạ`, true); draw(); } catch (e) { App.toast(e.message, true); }
  };
  draw();
});
