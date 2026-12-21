// Tab "Bảng giá dịch vụ" (finance): dịch vụ, bảng giá theo đối tượng, gói khám, voucher. Không dùng onclick nội tuyến (CSP).
App.view('fin_services', async (el, App) => {
  const isBook = App.hasRole('accountant') || App.hasRole('manager');
  const CATS = { exam: 'Khám', lab: 'Xét nghiệm', imaging: 'Chẩn đoán hình ảnh', procedure: 'Thủ thuật', package: 'Gói' };
  const AUD = { self: 'Tự nguyện', bhyt: 'BHYT', private: 'BH tư nhân', foreign: 'Người nước ngoài', vip: 'VIP' };
  const api = (u, m, b) => App.api('/api/finance' + u, m, b);
  let tab = 'svc', q = '', showInactive = false;

  el.innerHTML = `<div class="tabs" role="tablist"><button data-t="svc" role="tab">${App.icon('list-ordered', 16)} Dịch vụ</button><button data-t="pl" role="tab">${App.icon('banknote', 16)} Bảng giá theo đối tượng</button>
    <button data-t="pk" role="tab">${App.icon('package', 16)} Gói khám</button><button data-t="vc" role="tab">${App.icon('megaphone', 16)} Voucher</button></div><div id="body"></div>`;
  const body = el.querySelector('#body');
  el.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; draw(); });
  const draw = () => { el.querySelectorAll('.tabs [data-t]').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); }); return ({ svc, pl, pk, vc })[tab](); };

  // ---------- Dịch vụ
  async function svc() {
    const { services } = await api('/services?q=' + encodeURIComponent(q));
    const rows = services.filter(s => showInactive || s.active);
    body.innerHTML = `<div class="toolbar"><input id="q" class="grow" type="search" placeholder="Tìm mã/tên dịch vụ" value="${App.esc(q)}" aria-label="Tìm dịch vụ"><label><input type="checkbox" id="ina" ${showInactive ? 'checked' : ''}> Hiện dịch vụ ngưng áp dụng</label>
      ${isBook ? `<button class="pri" id="add">${App.icon('plus', 16)} Thêm dịch vụ</button><button id="imp">${App.icon('upload', 16)} Nhập hàng loạt</button>` : ''}</div>
      <div class="card">${rows.length ? `<div><table><thead><tr><th>Mã</th><th>Tên</th><th>Nhóm</th><th class="num">Giá</th><th class="num">Giá BHYT</th><th>Mã BHYT</th><th class="num">VAT</th><th></th></tr></thead><tbody>
      ${rows.map(s => `<tr class="${s.active ? '' : 'muted'}"><td>${App.esc(s.code)}</td><td>${App.esc(s.name)}${s.active ? '' : ' <span class="tag bad">Ngưng áp dụng</span>'}</td><td>${App.esc(CATS[s.category] || s.category)}</td><td class="num">${App.money(s.price)}</td>
        <td class="num">${s.bhyt_price == null ? '' : App.money(s.bhyt_price)}</td><td>${App.esc(s.bhyt_code || '')}</td><td class="num">${s.vat_rate ? Math.round(s.vat_rate * 100) + '%' : 'KCT'}</td>
        <td><button class="btn-icon ghost" data-h="${s.id}" title="Lịch sử giá" aria-label="Lịch sử giá">${App.icon('clock')}</button>${isBook ? `<button class="btn-icon ghost" data-e="${s.id}" title="Sửa" aria-label="Sửa">${App.icon('edit')}</button><button class="ghost" data-tg="${s.id}">${s.active ? 'Ngưng' : 'Áp dụng lại'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Không có dịch vụ phù hợp', 'list-ordered')}</div><div id="panel"></div>`;
    const p = body.querySelector('#panel');
    body.querySelector('#q').onchange = (e) => { q = e.target.value; svc(); };
    body.querySelector('#ina').onchange = (e) => { showInactive = e.target.checked; svc(); };
    body.querySelector('#add')?.addEventListener('click', () => form({}));
    body.querySelector('#imp')?.addEventListener('click', importForm);
    body.querySelectorAll('[data-e]').forEach(b => b.onclick = () => form(services.find(s => s.id == b.dataset.e)));
    body.querySelectorAll('[data-tg]').forEach(b => b.onclick = async () => { const s = services.find(x => x.id == b.dataset.tg); await api('/services/' + s.id, 'PUT', { active: !s.active }); svc(); });
    body.querySelectorAll('[data-h]').forEach(b => b.onclick = async () => {
      const h = await api(`/services/${b.dataset.h}/history`);
      p.innerHTML = `<div class="card"><h3>${App.icon('clock', 18)} Lịch sử giá</h3>${h.length ? `<div><table><thead><tr><th>Lúc</th><th class="num">Giá cũ</th><th class="num">Giá mới</th><th>Người sửa</th></tr></thead><tbody>${h.map(x => `<tr><td>${App.esc(x.changed_at)}</td><td class="num">${x.old_price == null ? '' : App.money(x.old_price)}</td><td class="num">${App.money(x.new_price)}</td><td>${App.esc(x.changed_by_name || '')}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có thay đổi giá', 'clock')}</div>`;
    });
    function form(s) {
      p.innerHTML = `<form class="card" id="f"><h3>${s.id ? 'Sửa' : 'Thêm'} dịch vụ</h3><div class="form-grid">
        <label>Mã<input name="code" value="${App.esc(s.code || '')}" required></label><label>Tên<input name="name" value="${App.esc(s.name || '')}" required></label>
        <label>Nhóm<select name="category">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${s.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Giá (₫)<input type="number" name="price" min="0" value="${s.price ?? 0}" required></label><label>Giá BHYT (₫)<input type="number" name="bhyt_price" min="0" value="${s.bhyt_price ?? ''}"></label>
        <label>Mã BHYT<input name="bhyt_code" value="${App.esc(s.bhyt_code || '')}"></label><label>VAT (0..1, trống = không chịu thuế)<input type="number" step="0.01" name="vat_rate" min="0" max="1" value="${s.vat_rate || ''}"></label></div>
        <div class="toolbar"><button class="pri">${App.icon('save', 16)} Lưu</button></div></form>`;
      p.querySelector('#f').onsubmit = async (e) => { e.preventDefault(); const b = App.form(e.target); b.vat_rate = b.vat_rate || 0; await api(s.id ? '/services/' + s.id : '/services', s.id ? 'PUT' : 'POST', b); App.toast('Đã lưu'); svc(); };
      p.scrollIntoView?.({ block: 'nearest' });
    }
    function importForm() {
      p.innerHTML = `<form class="card" id="f"><h3>${App.icon('upload', 18)} Nhập hàng loạt</h3><p class="muted">Mỗi dòng: mã; tên; nhóm; giá; giá BHYT; mã BHYT. Dán từ Excel (tab) hoặc chọn tệp CSV/TSV (xuất từ Excel: Lưu thành CSV). Tối đa 2000 dòng; dòng lỗi được báo riêng, dòng đúng vẫn được nhập.</p>
        <div class="toolbar"><input type="file" id="fl" accept=".csv,.tsv,.txt"></div><textarea name="t" rows="8" aria-label="Dữ liệu nhập"></textarea><div class="toolbar"><button class="pri">${App.icon('upload', 16)} Nhập</button></div><div id="res"></div></form>`;
      p.querySelector('#fl').onchange = async (e) => { const f = e.target.files[0]; if (f) p.querySelector('textarea').value = await f.text(); };
      p.querySelector('#f').onsubmit = async (e) => {
        e.preventDefault();
        const rows = e.target.t.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => { const [code, name, category, price, bhyt_price, bhyt_code] = l.split(/[;\t,]/).map(x => x.trim()); return { code, name, category: category || undefined, price: Number(price), bhyt_price: bhyt_price ? Number(bhyt_price) : null, bhyt_code }; });
        const r = await api('/services/import', 'POST', { rows });
        p.querySelector('#res').innerHTML = `<p class="stats"><span class="stat"><span class="label">Thêm mới</span><span class="value">${r.created}</span></span><span class="stat"><span class="label">Cập nhật</span><span class="value">${r.updated}</span></span><span class="stat"><span class="label">Lỗi</span><span class="value">${r.errors.length}</span></span></p>${r.errors.map(x => `<div class="tag bad">Dòng ${x.row} (${App.esc(x.code ?? '')}): ${App.esc(x.error)}</div>`).join(' ')}`;
        if (r.created || r.updated) App.toast('Đã nhập');
      };
    }
  }

  // ---------- Bảng giá theo đối tượng
  async function pl() {
    const lists = await api('/price-lists');
    body.innerHTML = `${isBook ? `<form class="card" id="f"><h3>Thêm bảng giá</h3><div class="form-grid"><label>Mã<input name="code" required></label><label>Tên<input name="name" required></label>
      <label>Đối tượng<select name="audience">${Object.entries(AUD).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label>Hiệu lực từ<input type="date" name="valid_from"></label><label>Đến<input type="date" name="valid_to"></label></div>
      <div class="toolbar"><button class="pri">${App.icon('plus', 16)} Thêm</button></div></form>` : ''}
      <div class="card"><h3>Bảng giá hiện có</h3>${lists.length ? `<div><table><thead><tr><th>Mã</th><th>Tên</th><th>Đối tượng</th><th>Hiệu lực</th></tr></thead><tbody>${lists.map(l => `<tr><td>${App.esc(l.code)}</td><td>${App.esc(l.name)}</td><td>${App.esc(AUD[l.audience] || l.audience)}</td><td>${App.esc(l.valid_from || '...')} → ${App.esc(l.valid_to || '...')}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có bảng giá theo đối tượng: dùng giá chung của dịch vụ', 'banknote')}</div>`;
    body.querySelector('#f')?.addEventListener('submit', async (e) => { e.preventDefault(); const b = App.form(e.target); for (const k in b) if (b[k] === '' || b[k] == null) delete b[k]; await api('/price-lists', 'POST', b); App.toast('Đã thêm bảng giá'); pl(); });
  }

  // ---------- Gói khám
  async function pk() {
    const [pkgs, { services }] = await Promise.all([api('/packages'), api('/services?active=1')]);
    body.innerHTML = `<div class="card"><h3>${App.icon('package', 18)} Bán gói cho bệnh nhân</h3><form id="sf" class="toolbar"><input id="pq" type="search" placeholder="Tìm bệnh nhân (tên/mã)" aria-label="Tìm bệnh nhân"><button type="button" id="pgo" class="ghost">${App.icon('search', 16)} Tìm</button>
      <select name="patient_id" id="pp" aria-label="Bệnh nhân"><option value="">-- Chọn bệnh nhân --</option></select><select name="package_id" aria-label="Gói">${pkgs.filter(p => p.active).map(p => `<option value="${p.id}">${App.esc(p.name)} · ${App.money(p.price)}</option>`).join('')}</select>
      <select name="method" aria-label="Phương thức"><option value="cash">Tiền mặt</option><option value="card">Thẻ (POS)</option>${isBook ? '<option value="transfer">Chuyển khoản</option>' : ''}</select>
      <input name="ref_code" placeholder="Mã GD / chuẩn chi"><input name="card_last4" placeholder="4 số cuối" maxlength="4"><button class="pri">${App.icon('banknote', 16)} Bán gói</button></form><div id="held"></div></div>
      ${isBook ? `<form class="card" id="nf"><h3>Tạo gói mới</h3><div class="form-grid"><label>Mã<input name="code" required></label><label>Tên<input name="name" required></label><label>Giá bán (₫)<input type="number" name="price" min="1" required></label>
        <label>Hiệu lực (ngày)<input type="number" name="valid_days" value="365" min="1"></label></div>
        <p class="muted">Dịch vụ trong gói (số lượt):</p><div class="form-grid">${services.slice(0, 40).map(s => `<label>${App.esc(s.code)} · ${App.esc(s.name)}<input type="number" min="0" data-sv="${s.id}" placeholder="0"></label>`).join('')}</div>
        <div class="toolbar"><button class="pri">${App.icon('plus', 16)} Tạo gói</button></div></form>` : ''}
      <div class="card"><h3>Danh sách gói</h3>${pkgs.length ? `<div><table><thead><tr><th>Mã</th><th>Gói</th><th>Dịch vụ</th><th class="num">Giá trị lẻ</th><th class="num">Giá bán</th><th>Hạn</th><th></th></tr></thead><tbody>${pkgs.map(p => `<tr class="${p.active ? '' : 'muted'}"><td>${App.esc(p.code)}</td><td>${App.esc(p.name)}</td>
        <td>${p.items.map(i => `${App.esc(i.name)} ×${i.qty}`).join(', ')}</td><td class="num">${App.money(p.list_value)}</td><td class="num">${App.money(p.price)}</td><td>${p.valid_days} ngày</td><td>${isBook ? `<button class="ghost" data-pa="${p.id}" data-on="${p.active ? 0 : 1}">${p.active ? 'Ngừng bán' : 'Bán lại'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có gói khám', 'package')}</div>`;
    const sf = body.querySelector('#sf');
    const find = async () => { const r = await api(`/visits?date=all&q=${encodeURIComponent(body.querySelector('#pq').value)}`); const seen = new Map(r.map(v => [v.patient_id, v.patient_name]));
      body.querySelector('#pp').innerHTML = '<option value="">-- Chọn bệnh nhân --</option>' + [...seen].map(([id, n]) => `<option value="${id}">${App.esc(n)}</option>`).join(''); };
    body.querySelector('#pgo').onclick = find;
    sf.onchange = async (e) => { if (e.target.name === 'patient_id' && e.target.value) {
      const held = await api('/package-sales?patient_id=' + e.target.value);
      body.querySelector('#held').innerHTML = held.length ? `<div><table><thead><tr><th>Gói đã mua</th><th>Hạn</th><th>Trạng thái</th><th>Còn lại</th><th></th></tr></thead><tbody>${held.map(h => `<tr><td>${App.esc(h.package_name)}</td><td>${App.esc(h.expires_at)}</td><td><span class="tag ${h.status === 'active' ? 'ok' : 'bad'}">${{ active: 'Còn hạn', expired: 'Hết hạn', refunded: 'Đã hoàn' }[h.status]}</span></td>
        <td>${h.items.map(i => `${App.esc(i.name)}: ${i.left}/${i.qty}`).join('; ')}</td><td>${App.hasRole('manager') && h.status === 'active' ? `<button class="danger" data-rfp="${h.id}">${App.icon('repeat', 16)} Hoàn gói</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Bệnh nhân chưa mua gói', 'package');
      body.querySelectorAll('[data-rfp]').forEach(b => b.onclick = async () => { const reason = prompt('Lý do hoàn gói (≥ 5 ký tự)'); if (!reason) return; const r = await api(`/package-sales/${b.dataset.rfp}/refund`, 'POST', { reason }); App.toast('Đã hoàn ' + App.money(r.amount)); pk(); });
    } };
    sf.onsubmit = async (e) => { e.preventDefault(); const v = App.form(sf); if (!v.patient_id) return App.toast('Chọn bệnh nhân', true);
      const r = await api(`/packages/${v.package_id}/sell`, 'POST', { patient_id: Number(v.patient_id), method: v.method, ref_code: v.ref_code || undefined, card_last4: v.card_last4 || undefined, card_auth: v.method === 'card' ? v.ref_code : undefined });
      App.toast(`Đã bán gói, phiếu thu ${r.voucher_no}, hạn ${r.expires_at}`); sf.onchange({ target: sf.patient_id }); };
    body.querySelector('#nf')?.addEventListener('submit', async (e) => { e.preventDefault(); const v = App.form(e.target);
      const items = [...e.target.querySelectorAll('[data-sv]')].filter(i => Number(i.value) > 0).map(i => ({ service_id: Number(i.dataset.sv), qty: Number(i.value) }));
      await api('/packages', 'POST', { code: v.code, name: v.name, price: v.price, valid_days: v.valid_days || 365, items }); App.toast('Đã tạo gói'); pk(); });
    body.querySelectorAll('[data-pa]').forEach(b => b.onclick = async () => { await api('/packages/' + b.dataset.pa, 'PUT', { active: b.dataset.on === '1' }); pk(); });
  }

  // ---------- Voucher
  async function vc() {
    const list = await api('/vouchers');
    body.innerHTML = `<p class="tag warn">${App.icon('info', 14)} Voucher mới được tạo ở trang <b>Khuyến mãi</b> của CRM (nguồn voucher duy nhất). Thu ngân vẫn nhập mã CRM ở màn hình Thu ngân; các mã cũ bên dưới vẫn dùng được.</p>
      <div class="card"><h3>Mã cũ (trước khi chuyển sang CRM)</h3>${list.length ? `<div><table><thead><tr><th>Mã</th><th>Tên</th><th class="num">Giá trị</th><th>Hiệu lực</th><th class="num">Đã dùng</th><th></th></tr></thead><tbody>${list.map(v => `<tr class="${v.active ? '' : 'muted'}"><td>${App.esc(v.code)}</td><td>${App.esc(v.name)}</td>
      <td class="num">${v.kind === 'pct' ? v.value + '%' : App.money(v.value)}</td><td>${App.esc(v.valid_from || '...')} → ${App.esc(v.valid_to || '...')}</td><td class="num">${v.used_count}/${v.max_uses}</td><td>${isBook ? `<button class="ghost" data-va="${v.id}" data-on="${v.active ? 0 : 1}">${v.active ? 'Ngừng' : 'Bật lại'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có voucher', 'megaphone')}</div>
      ${isBook ? `<div class="card"><h3>Báo cáo giảm giá</h3><div class="toolbar"><input type="date" id="rf" value="${App.today().slice(0, 8)}01"><input type="date" id="rt" value="${App.today()}"><button id="rr">${App.icon('chart', 16)} Xem</button></div><div id="rout"></div></div>` : ''}`;
    body.querySelectorAll('[data-va]').forEach(b => b.onclick = async () => { await api('/vouchers/' + b.dataset.va, 'PUT', { active: b.dataset.on === '1' }); vc(); });
    body.querySelector('#rr')?.addEventListener('click', async () => {
      const r = await api(`/reports/discounts?from=${body.querySelector('#rf').value}&to=${body.querySelector('#rt').value}`);
      body.querySelector('#rout').innerHTML = r.rows.length ? `<div><table><thead><tr><th>Lý do</th><th>Người áp dụng</th><th class="num">Số phiếu</th><th class="num">Tổng giảm</th></tr></thead><tbody>${r.rows.map(x => `<tr><td>${App.esc(x.reason)}</td><td>${App.esc(x.applied_by || '')}</td><td class="num">${x.receipts}</td><td class="num">${App.money(x.total)}</td></tr>`).join('')}</tbody></table></div><p><b>Tổng giảm: ${App.money(r.total)}</b></p>` : App.empty('Không có giảm giá trong kỳ', 'chart');
    });
  }
  draw();
});
