App.view('adm_settings', async (el, App) => {
  const e = App.esc, I = App.icon, isAdmin = App.hasRole('admin');
  const tabs = [['cfg', 'Cấu hình chung', 'settings'], ['branch', 'Theo chi nhánh và mẫu in', 'building'], ['cat', 'Danh mục dùng chung', 'list-ordered'], ['legal', 'Tham số pháp lý', 'shield']];
  el.innerHTML = `<div class="tabs">${tabs.map(([k, l, ic]) => `<button data-t="${k}">${I(ic)} ${l}</button>`).join('')}</div><div id="body"></div>`;
  const body = el.querySelector('#body');
  const setTab = (k) => { el.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === k)); ({ cfg, branch, cat, legal })[k](); };
  el.querySelector('.tabs').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); });

  async function cfg() {
    const c = await App.api('/api/adm/config');
    body.innerHTML = `<div class="card"><form id="f" class="form-grid">
      ${Object.entries(c.keys).map(([k, label]) => `<label>${e(label)}<input name="${e(k)}" value="${e(c.values[k] ?? '')}" ${isAdmin ? '' : 'disabled'}></label>`).join('')}
      ${isAdmin ? `<div style="align-self:end"><button class="pri">${I('save')} Lưu cấu hình</button></div>` : ''}</form><p class="muted">Mọi thay đổi được ghi nhật ký (giá trị trước/sau). Mẫu in dùng được các thẻ {clinic_name} {clinic_address} {clinic_phone} {clinic_email} {kcb_code} {branch_name} {date}.</p></div>`;
    body.querySelector('#f').onsubmit = async (ev) => { ev.preventDefault(); await App.api('/api/adm/config', 'PUT', App.form(ev.target)); App.toast('Đã lưu cấu hình'); };
  }

  async function branch() {
    const brs = await App.api('/api/adm/branches');
    body.innerHTML = `<div class="toolbar"><label>Chi nhánh<select id="b">${brs.map(b => `<option value="${b.id}">${e(b.name)}</option>`).join('')}</select></label></div><div id="bb"></div>`;
    const sel = body.querySelector('#b');
    const show = async () => {
      const id = sel.value, [ef, keys] = await Promise.all([App.api('/api/adm/config/effective?branch_id=' + id), App.api('/api/adm/config')]);
      body.querySelector('#bb').innerHTML = `<div class="card"><h3>Giá trị áp dụng cho chi nhánh</h3><form id="f" class="form-grid">
        ${Object.entries(keys.keys).map(([k, label]) => `<label>${e(label)} ${ef.values[k].source === 'branch' ? '<span class="tag ok">Ghi đè</span>' : '<span class="tag">Chung</span>'}<input name="${e(k)}" value="${e(ef.values[k].value)}" ${isAdmin ? '' : 'disabled'}></label>`).join('')}
        ${isAdmin ? `<div style="align-self:end"><button class="pri">${I('save')} Lưu ghi đè</button></div>` : ''}</form>
        <p class="muted">Chỉ các ô khác với cấu hình chung mới được lưu thành ghi đè; xóa trắng một ô để quay về cấu hình chung.</p></div>
        <div class="card"><h3>Xem trước mẫu in</h3><div class="toolbar"><button id="pv" class="ghost">${I('eye')} Xem trước</button></div><pre id="pvo" style="white-space:pre-wrap;border:1px dashed var(--border);padding:10px;min-height:60px"></pre></div>`;
      const orig = Object.fromEntries(Object.entries(ef.values).map(([k, v]) => [k, v.value]));
      body.querySelector('#f').onsubmit = async (ev) => {
        ev.preventDefault(); const o = App.form(ev.target), diff = {};
        for (const [k, v] of Object.entries(o)) if ((v ?? '') !== (orig[k] ?? '')) diff[k] = v;
        if (!Object.keys(diff).length) { App.toast('Không có thay đổi'); return; }
        await App.api('/api/adm/config/branch/' + id, 'PUT', diff); App.toast('Đã lưu ghi đè'); show();
      };
      body.querySelector('#pv').onclick = async () => {
        const o = App.form(body.querySelector('#f')), r = await App.api('/api/adm/config/preview?branch_id=' + id, 'POST', { print_header: o.print_header, print_footer: o.print_footer });
        body.querySelector('#pvo').textContent = `${r.header}\n\n[ nội dung phiếu ]\n\n${r.footer}`;
      };
    };
    sel.onchange = show; if (brs.length) await show(); else body.querySelector('#bb').innerHTML = App.empty('Chưa có chi nhánh', 'building');
  }

  async function cat(current) {
    const cats = await App.api('/api/adm/catalogs'), name = current || cats[0]?.catalog || '';
    body.innerHTML = `<div class="toolbar"><label>Danh mục<select id="c">${cats.map(c => `<option value="${e(c.catalog)}" ${c.catalog === name ? 'selected' : ''}>${e(c.catalog)} (${c.active}/${c.items})</option>`).join('')}</select></label>
      ${isAdmin ? `<label>Danh mục mới<input id="nc" placeholder="vd. bhxh_dvkt (chữ thường, số, _)"></label>` : ''}</div><div id="cb"></div>`;
    const sel = body.querySelector('#c');
    const show = async (nm) => {
      const out = body.querySelector('#cb');
      if (!nm) { out.innerHTML = isAdmin ? '' : App.empty('Chưa có danh mục', 'list-ordered'); }
      const items = nm ? await App.api(`/api/adm/catalogs/${nm}/items`) : [];
      out.innerHTML = `${isAdmin ? `<div class="card"><h3>Thêm hoặc nhập danh mục</h3><form id="af" class="form-grid"><label>Mã<input name="code" required></label><label>Tên<input name="name" required></label><div style="align-self:end"><button class="pri">${I('plus')} Thêm mục</button></div></form>
        <label style="display:block;margin-top:8px">Nhập từ tệp CSV (cột code,name[,extra,effective_from]; xuất từ Excel dạng CSV UTF-8)<input id="file" type="file" accept=".csv,text/csv"></label>
        <div class="toolbar"><button id="dry" class="ghost">${I('eye')} Kiểm tra tệp</button><button id="imp" class="pri">${I('upload')} Nhập tệp</button></div><div id="ires"></div></div>` : ''}
        <div class="card"><div class="toolbar"><h3 class="grow">Mục danh mục ${e(nm)}</h3>${nm ? `<button id="ex" class="ghost">${I('download')} Xuất CSV</button>` : ''}</div>
        ${items.length ? `<table><tr><th>Mã</th><th>Tên</th><th>Trạng thái</th><th></th></tr>${items.map(i => `<tr data-id="${i.id}"><td>${e(i.code)}</td><td>${e(i.name)}</td><td>${i.active ? '<span class="tag ok">Đang dùng</span>' : `<span class="tag warn" title="${e(i.deactivated_reason)}">Ngừng dùng</span>`}</td>
          <td>${isAdmin ? (i.active ? `<button class="ghost" data-a="edit">${I('edit')} Sửa tên</button> <button class="ghost" data-a="off">${I('x')} Ngừng dùng</button>` : `<button class="ghost" data-a="on">${I('check')} Dùng lại</button>`) : ''}</td></tr>`).join('')}</table>` : App.empty('Danh mục chưa có mục nào', 'list-ordered')}
        <p class="muted">Không xóa mục danh mục: chỉ ngừng dùng. Đổi tên có ngày hiệu lực; tra cứu theo ngày cũ vẫn ra tên cũ.</p></div>`;
      out.querySelector('#ex')?.addEventListener('click', () => window.location.assign(`/api/adm/catalogs/${nm}/export`));
      out.querySelector('#af')?.addEventListener('submit', async (ev) => { ev.preventDefault(); await App.api(`/api/adm/catalogs/${nm}/items`, 'POST', App.form(ev.target)); App.toast('Đã thêm'); cat(nm); });
      const doImport = async (dry) => {
        const f = out.querySelector('#file').files[0]; if (!f) { App.toast('Chọn tệp CSV trước', true); return; }
        const r = await App.api(`/api/adm/catalogs/${nm}/import`, 'POST', { csv: await f.text(), dry_run: dry });
        out.querySelector('#ires').innerHTML = `<p>${dry ? 'Kiểm tra' : 'Đã nhập'}: ${r.rows} dòng, mới ${r.created}, cập nhật ${r.updated}, không đổi ${r.unchanged}, lỗi ${r.errors.length}</p>
          ${r.errors.length ? `<table><tr><th class="num">Dòng</th><th>Mã</th><th>Lỗi</th></tr>${r.errors.map(x => `<tr><td class="num">${x.line}</td><td>${e(x.code)}</td><td>${e(x.error)}</td></tr>`).join('')}</table>` : ''}`;
        if (!dry) setTimeout(() => cat(nm), 1500);
      };
      out.querySelector('#dry')?.addEventListener('click', () => doImport(true));
      out.querySelector('#imp')?.addEventListener('click', () => doImport(false));
      out.querySelectorAll('tr[data-id] button').forEach(b => b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id, a = b.dataset.a;
        if (a === 'edit') { const n = prompt('Tên mới:'); if (!n) return; const d = prompt('Có hiệu lực từ ngày (YYYY-MM-DD, để trống = hôm nay):') || undefined; await App.api(`/api/adm/catalogs/${nm}/items/${id}`, 'PUT', { name: n, effective_from: d }); }
        else if (a === 'off') { const r = prompt('Lý do ngừng dùng:'); if (!r) return; await App.api(`/api/adm/catalogs/${nm}/items/${id}/deactivate`, 'POST', { reason: r }); }
        else await App.api(`/api/adm/catalogs/${nm}/items/${id}/activate`, 'POST');
        cat(nm);
      }));
    };
    sel.onchange = () => cat(sel.value);
    body.querySelector('#nc')?.addEventListener('change', (ev) => { const v = ev.target.value.trim(); if (v) show(v); });
    await show(name);
  }

  async function legal() {
    const l = await App.api('/api/legal');
    body.innerHTML = `<div class="card">${l.verified === false ? `<p class="warn">${I('alert-triangle', 16)} Chưa được pháp chế/kế toán xác nhận.</p>` : ''}
      <p class="muted">Chỉ đọc. Cập nhật tại config/legal-params.json bởi người có thẩm quyền.</p><pre style="white-space:pre-wrap;overflow:auto;max-height:420px">${e(JSON.stringify(l, null, 2))}</pre></div>`;
  }
  setTab('cfg');
});
