// Kịch bản nhóm quản trị (A1): chủ tạo khu vực, chi nhánh, nhóm liên khu vực, quản trị khu vực;
// quản trị khu vực tạo nhân viên nhiều vai trò + quyền có hạn + tài khoản đối tác, đặt lại mật khẩu, khóa; tải CSV phân quyền; đổi cấu hình.
//   node scripts/ui-check.js --build --pages adm_users,adm_regions,adm_links,adm_branches,adm_permissions,adm_settings --users none --flow scripts/ui-flows/a1.js --out "$env:KIROCREW_SCRATCH\react-a1\flow"
module.exports = async ({ B, base, pw, step, shot, login }) => {
  const H = "{ 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }";
  const call = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: ${H}, ${body ? 'body: JSON.stringify(' + JSON.stringify(body) + '),' : ''} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const open = async (key) => {
    await B.goto(base + '/quan-ly#' + key);
    return B.waitFor(`document.querySelector('[data-page="${key}"]')`);
  };
  const fill = async (o) => { for (const [sel, v] of Object.entries(o)) await B.type(sel, v); };
  // Bấm phần tử theo biểu thức chọn (vd. nút theo chữ)
  const clickEl = async (expr) => {
    const ok = await B.ev(`(() => { const el = (${expr}); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy phần tử: ' + expr);
    await B.waitFor('true', 300);
    await new Promise((r) => setTimeout(r, 500));
  };
  const btn = (txt, scope = '[data-page]') => `[...document.querySelectorAll('${scope} button')].find(b => b.textContent.trim().includes(${JSON.stringify(txt)}))`;
  const toastText = () => B.ev("[...document.querySelectorAll('#toast, .toast')].map(t => t.textContent).join(' | ')");
  const answerAsk = async (value) => {
    if (!(await B.waitFor("document.querySelector('#ask-form')"))) throw new Error('Không hiện hộp hỏi');
    if (value != null) await B.type('#ask-form input, #ask-form textarea', value);
    await B.click('button[form="ask-form"]');
  };
  const sfx = String(Date.now()).slice(-5);
  let regionId, branchCode = 'CN' + sfx;

  await login('chu_pk');

  await step('chủ: tạo khu vực mới', async () => {
    if (!(await open('adm_regions'))) return false;
    await fill({ 'input[name=code]': 'KV' + sfx, 'input[name=name]': 'Khu vực thử ' + sfx });
    await B.click('[data-page] form button[type=submit]');
    const rs = (await call('GET', '/api/regions')).data;
    const r = rs.find((x) => x.code === 'KV' + sfx);
    await shot('chu-khu-vuc');
    if (!r) return 'khu vực chưa tạo được: ' + (await toastText());
    regionId = r.id;
    return `đã tạo khu vực ${r.code} (id ${r.id})`;
  });

  await step('chủ: tạo chi nhánh trong khu vực mới', async () => {
    if (!regionId || !(await open('adm_branches'))) return false;
    await fill({ 'input[name=code]': branchCode, 'input[name=name]': 'Chi nhánh thử ' + sfx });
    await B.select('select[name=region_id]', regionId);
    await B.click('[data-page] form button[type=submit]');
    const b = (await call('GET', '/api/adm/branches')).data.find((x) => x.code === branchCode);
    await shot('chu-chi-nhanh');
    return b && b.region_id === regionId ? `chi nhánh ${b.code} thuộc khu vực ${regionId}` : false;
  });

  await step('chủ: tạo nhóm liên khu vực (KV mới + khu vực chính, dùng chung bệnh nhân)', async () => {
    if (!regionId || !(await open('adm_links'))) return false;
    await fill({ 'input[name=name]': 'Nhóm thử ' + sfx });
    const home = (await call('GET', '/api/regions')).data.find((r) => r.id !== regionId && r.active);
    await clickEl(`[...document.querySelectorAll('input[name=region_ids]')].filter(i => i.closest('label').textContent.includes('KV${sfx}') || i.closest('label').textContent.includes(${JSON.stringify(home.code)}))[0]`);
    await clickEl(`[...document.querySelectorAll('input[name=region_ids]')].filter(i => i.closest('label').textContent.includes('KV${sfx}') || i.closest('label').textContent.includes(${JSON.stringify(home.code)}))[1]`);
    await clickEl("document.querySelector('input[name=scopes]')");
    await B.click('[data-page] form button[type=submit]');
    const d = (await call('GET', '/api/region-links')).data;
    await shot('chu-lien-khu-vuc');
    const l = d.links.find((x) => x.name === 'Nhóm thử ' + sfx);
    return l && l.region_ids.length === 2 && l.scopes.length === 1 ? `nhóm ${l.id}: khu vực ${l.region_ids}, phần ${l.scopes}` : false;
  });

  await step('chủ: tạo quản trị khu vực cho khu vực mới', async () => {
    if (!regionId || !(await open('adm_users'))) return false;
    await B.select('select[name=branch_id]', (await call('GET', '/api/adm/branches')).data.find((x) => x.code === branchCode).id);
    await fill({ 'input[name=username]': 'qt' + sfx, 'input[name=full_name]': 'Quản trị thử ' + sfx, 'input[name=password]': 'MatKhau12345' });
    await clickEl("[...document.querySelectorAll('[data-page] fieldset label')].find(l => l.textContent.includes('Quản trị khu vực')).querySelector('input')");
    await B.click('[data-page] form button[type=submit]');
    const u = (await call('GET', '/api/adm/users')).data.find((x) => x.username === 'qt' + sfx);
    await shot('chu-nguoi-dung');
    return u && u.roles.includes('admin') && u.region_id === regionId ? 'admin khu vực mới đã có' : false;
  });

  await login('admin_kv1');

  await step('quản trị khu vực: không thấy vai trò Quản trị khu vực, tạo nhân viên nhiều vai trò (có cảnh báo thiếu chứng chỉ)', async () => {
    if (!(await open('adm_users'))) return false;
    const hasAdminBox = await B.ev("[...document.querySelectorAll('[data-page] fieldset label')].some(l => l.textContent.includes('Quản trị khu vực'))");
    if (hasAdminBox) return 'quản trị khu vực lại thấy vai trò admin';
    await fill({ 'input[name=username]': 'nv' + sfx, 'input[name=full_name]': 'Nhân viên thử ' + sfx, 'input[name=password]': 'MatKhau12345' });
    for (const t of ['Bác sĩ', 'Điều dưỡng']) await clickEl(`[...document.querySelectorAll('[data-page] fieldset label')].find(l => l.textContent.includes(${JSON.stringify(t)})).querySelector('input')`);
    const warn = await B.ev("document.querySelector('[data-page] fieldset + div')?.textContent || ''");
    await shot('admin-tao-nhan-vien');
    await B.click('[data-page] form button[type=submit]');
    const u = (await call('GET', '/api/adm/users')).data.find((x) => x.username === 'nv' + sfx);
    return u && u.roles.split(',').includes('doctor') && u.roles.split(',').includes('nurse') && /chứng chỉ/.test(warn) ? 'vai trò: ' + u.roles + '; cảnh báo: ' + warn : 'chưa tạo được: ' + (await toastText());
  });

  await step('quản trị khu vực: cấp quyền hạn riêng có hạn dùng', async () => {
    await B.waitFor(`document.querySelector('tr[data-user="nv${sfx}"]')`);
    await clickEl(btn('Quyền hạn riêng', `tr[data-user="nv${sfx}"]`).replace("'tr[data-user", "'tr[data-user"));
    if (!(await B.waitFor("document.querySelector('#perm-form select')"))) return false;
    await B.select('#perm-form select', 'grant');
    await B.type('#perm-form input[type=date]', '');
    await B.ev("(() => { const i = document.querySelector('#perm-form input[type=date]'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '2099-12-31'); i.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await shot('admin-quyen-han');
    const key = await B.ev("document.querySelector('#perm-form select').getAttribute('aria-label')");
    await B.click('button[form="perm-form"]');
    const id = (await call('GET', '/api/adm/users')).data.find((x) => x.username === 'nv' + sfx).id;
    const d = (await call('GET', `/api/users/${id}/permissions`)).data;
    return d.overrides.some((o) => o.effect === 'grant' && String(o.expires_at).startsWith('2099-12-31')) ? `đã cấp thêm (${key}) đến 2099-12-31` : false;
  });

  await step('quản trị khu vực: tạo tài khoản đối tác', async () => {
    await open('adm_users');
    await B.select('select[name=kind]', 'partner');
    const pt = await B.ev("document.querySelector('select[name=partner_type]')?.value || ''");
    if (!pt) return 'không hiện ô loại đối tác';
    await fill({ 'input[name=username]': 'dt' + sfx, 'input[name=full_name]': 'Đối tác thử ' + sfx, 'input[name=password]': 'MatKhau12345' });
    await B.click('[data-page] form button[type=submit]');
    const u = (await call('GET', '/api/adm/users')).data.find((x) => x.username === 'dt' + sfx);
    return u && u.kind === 'partner' && u.partner_type ? `đối tác ${u.partner_type}` : 'chưa tạo được: ' + (await toastText());
  });

  await step('quản trị khu vực: đặt lại mật khẩu tạm', async () => {
    await B.waitFor(`document.querySelector('tr[data-user="nv${sfx}"]')`);
    await clickEl(btn('Đặt lại mật khẩu', `tr[data-user="nv${sfx}"]`));
    await answerAsk('MatKhauMoi2026x');
    const t = await B.waitFor("[...document.querySelectorAll('#toast, .toast')].map(t => t.textContent).join(' ').includes('mật khẩu tạm')");
    return t ? 'đã đặt mật khẩu tạm' : false;
  });

  await step('quản trị khu vực: khóa tài khoản (hỏi lý do) rồi kiểm tra trạng thái', async () => {
    await clickEl(btn('Khóa', `tr[data-user="nv${sfx}"]`));
    await answerAsk('Nghỉ việc (thử)');
    await new Promise((r) => setTimeout(r, 800));
    const u = (await call('GET', '/api/adm/users')).data.find((x) => x.username === 'nv' + sfx);
    await shot('admin-khoa');
    return u && !u.active ? 'tài khoản đã khóa' : false;
  });

  await step('quản trị khu vực: không sửa được tài khoản chủ', async () => {
    const owner = (await call('GET', '/api/adm/users')).data.find((x) => x.kind === 'owner');
    if (!owner) return 'chủ không nằm trong danh sách (đúng phạm vi)';
    const r = await call('PUT', `/api/adm/users/${owner.id}/roles`, { roles: ['manager'] });
    return r.status >= 400 ? `máy chủ chặn (${r.status})` : false;
  });

  await login('quanly_kv1');

  await step('quản lý: tải CSV ma trận phân quyền', async () => {
    if (!(await open('adm_permissions'))) return false;
    await B.ev("window.__csv = null; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { if (b instanceof Blob) b.text().then(t => { window.__csv = t; }); return o(b); }; true");
    await B.click('[data-a=csv]');
    const csv = await B.waitFor('window.__csv');
    await shot('quan-ly-phan-quyen');
    return csv && csv.replace(/^\ufeff/, '').startsWith('Loại,Nhóm,Mục') && csv.split('\r\n').length > 20 ? `CSV ${csv.split('\r\n').length} dòng` : false;
  });

  await login('chu_pk');

  await step('chủ: đổi cấu hình chung và lưu', async () => {
    if (!(await open('adm_settings'))) return false;
    await B.waitFor("document.querySelector('[data-page] form input')");
    const name = await B.ev("document.querySelector('[data-page] form input').name");
    await B.type('[data-page] form input', 'Phòng khám thử ' + sfx);
    await B.click('[data-page] form button[type=submit]');
    const c = (await call('GET', '/api/adm/config')).data;
    await shot('chu-cau-hinh');
    return c.values[name] === 'Phòng khám thử ' + sfx ? `đã đổi ${name}` : false;
  });
};
