// Kịch bản nhóm CH (Đợt 9): Thiết lập phòng khám (chủ PK001), Tìm cài đặt, Cấu hình chung có kiểu (lỗi hiện đúng ô),
// thẻ nhắc việc ở Tổng quan, và /platform "Cấu hình hệ thống" + sửa thông tin công ty.
//   node scripts/ui-check.js --build --entries index,platform --users none --flow scripts/ui-flows/ch9.js --out "$env:KIROCREW_SCRATCH\ch-ch9"
//   thêm --mobile để chạy lại trên màn hình 390 px
module.exports = async ({ B, base, pw, step, shot, login, sleep }) => {
  const open = async (key, params = '') => { await B.goto(`${base}/quan-ly#${key}${params}`); return B.waitFor(`document.querySelector('[data-page="${key}"]')`); };
  const call = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }${body ? ', body: JSON.stringify(' + JSON.stringify(body) + ')' : ''} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  // Đặt giá trị cho ô (kể cả ô giờ) theo cách React nhận được
  const setVal = (sel, v) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const d = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value'); d.set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const clickBy = (sel, text) => B.ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
  const taskStatus = (k) => B.ev(`(document.querySelector('[data-task="${k}"]') || {}).dataset?.status || null`);
  const sfx = String(Date.now()).slice(-5);

  // ---------- Chủ phòng khám PK001 ----------
  await login('chu_pk');
  await step('Thiết lập phòng khám: menu có, trang hiện nhóm việc, trạng thái và nút mở', async () => {
    if (!(await open('adm_setup'))) return false;
    if (!(await B.waitFor("document.querySelectorAll('[data-task]').length >= 8"))) return false;
    const info = await B.ev("(() => ({ n: document.querySelectorAll('[data-task]').length, groups: [...document.querySelectorAll('[data-group]')].map(g => g.dataset.group), opens: [...document.querySelectorAll('[data-task] [data-open]')].length, st: [...new Set([...document.querySelectorAll('[data-task]')].map(t => t.dataset.status))] }))()");
    await shot('setup');
    const menu = await B.ev("[...document.querySelectorAll('#nav button')].some(b => b.textContent.includes('Thiết lập phòng khám'))");
    return menu && info.opens > 5 && info.groups.length >= 3 ? `${info.n} việc, nhóm ${info.groups.join('/')}, trạng thái ${info.st.join('/')}` : false;
  });
  await step('chủ chỉ thấy việc mình mở được (không có Bảng giá, Danh mục thuốc)', async () => {
    const keys = await B.ev("[...document.querySelectorAll('[data-task]')].map(t => t.dataset.task)");
    return keys.includes('clinic_info') && keys.includes('backup') && !keys.includes('services') && !keys.includes('drugs') ? keys.join(',') : false;
  });
  await step('việc cần nhà cung cấp ghi rõ (SMS thật)', async () => {
    const st = await taskStatus('sms');
    const txt = await B.text('[data-task="sms"]');
    return st === 'vendor' && /Cần nhà cung cấp/.test(txt) ? 'SMS: ' + st : false;
  });
  await step('đưa dữ liệu về trống rồi bấm Mở ở việc Thông tin phòng khám: sang trang Cấu hình', async () => {
    await call('PUT', '/api/adm/config', { clinic_name: '', clinic_address: '', clinic_phone: '', clinic_email: '', clinic_open_time: '', clinic_close_time: '', clinic_website: '' });
    await open('adm_setup');
    if ((await B.waitFor("document.querySelector('[data-task=clinic_info]')")) && (await taskStatus('clinic_info')) !== 'todo') return false;
    await B.click('[data-task="clinic_info"] [data-open="adm_settings"]');
    return !!(await B.waitFor("document.querySelector('[data-page=adm_settings] [data-form=config]')"));
  });
  await step('cấu hình có kiểu: ô đúng kiểu (email, SĐT, giờ, số, chọn, đoạn dài)', async () => {
    const t = await B.ev(`(() => { const q = (n) => document.querySelector('[data-form=config] [name="' + n + '"]'); const o = {}; for (const n of ['clinic_email', 'clinic_phone', 'clinic_website', 'clinic_open_time', 'lock_period_days', 'timezone', 'print_header']) o[n] = q(n) ? q(n).tagName.toLowerCase() + ':' + (q(n).type || '') : null; return o; })()`);
    await shot('cau-hinh-kieu');
    return t.clinic_email === 'input:email' && t.clinic_phone === 'input:tel' && t.clinic_website === 'input:url' && t.clinic_open_time === 'input:time' && t.timezone.startsWith('select') && t.print_header.startsWith('textarea') ? JSON.stringify(t) : false;
  });
  await step('nhập email sai và lưu: lỗi hiện dưới đúng ô email, không lưu', async () => {
    await B.type('[data-form=config] [name=clinic_name]', 'PK Thử ' + sfx);
    await B.type('[data-form=config] [name=clinic_email]', 'khong-phai-email');
    await B.click('[data-form=config] button[type=submit]');
    const err = await B.waitFor("(() => { const el = document.querySelector('[data-form=config] [name=clinic_email]'); const l = el && el.closest('label'); const e = l && l.querySelector('.field-err'); return e ? e.textContent : null; })()");
    await shot('cau-hinh-loi-o');
    const other = await B.ev("document.querySelectorAll('[data-form=config] .field-err').length");
    const saved = (await call('GET', '/api/adm/config')).data.values.clinic_name || '';
    return err && other === 1 && !saved.includes('PK Thử') ? 'lỗi: ' + err : false;
  });
  await step('nhập số sai (số ngày khóa sổ) và giờ đóng trước giờ mở: lỗi đúng ô', async () => {
    await B.type('[data-form=config] [name=clinic_email]', 'lienhe@pkthu.vn');
    await B.type('[data-form=config] [name=lock_period_days]', 'mười');
    await B.click('[data-form=config] button[type=submit]');
    const e1 = await B.waitFor("(() => { const l = document.querySelector('[data-form=config] [name=lock_period_days]').closest('label'); const e = l.querySelector('.field-err'); return e ? e.textContent : null; })()");
    await B.type('[data-form=config] [name=lock_period_days]', '30');
    await setVal('[data-form=config] [name=clinic_open_time]', '09:00');
    await setVal('[data-form=config] [name=clinic_close_time]', '08:00');
    await B.click('[data-form=config] button[type=submit]');
    const e2 = await B.waitFor("(() => { const l = document.querySelector('[data-form=config] [name=clinic_close_time]').closest('label'); const e = l.querySelector('.field-err'); return e ? e.textContent : null; })()");
    return e1 && e2 ? `${e1} | ${e2}` : false;
  });
  await step('nhập đúng và lưu: giá trị chuẩn hóa (SĐT), việc Thông tin phòng khám thành Xong', async () => {
    await setVal('[data-form=config] [name=clinic_close_time]', '17:00');
    await B.type('[data-form=config] [name=clinic_address]', '12 Lê Lợi, Quận 1');
    await B.type('[data-form=config] [name=clinic_phone]', '+84 912 345 678');
    await B.click('[data-form=config] button[type=submit]');
    const ok = await B.waitFor("document.querySelectorAll('[data-form=config] .field-err').length === 0 && (document.querySelector('#toast')||{}).textContent");
    const c = (await call('GET', '/api/adm/config')).data.values;
    if (c.clinic_phone !== '0912345678' || c.clinic_email !== 'lienhe@pkthu.vn' || c.lock_period_days !== '30' || c.clinic_close_time !== '17:00') return false;
    await open('adm_setup');
    await B.waitFor("document.querySelector('[data-task=clinic_info]')");
    return ok && (await taskStatus('clinic_info')) === 'done' && (await taskStatus('hours')) === 'done' ? 'đã lưu, SĐT ' + c.clinic_phone : false;
  });
  await step('tên email gửi khách: cùng địa chỉ, đổi tên và email trả lời', async () => {
    await open('adm_settings');
    if (!(await B.waitFor("document.querySelector('[data-card=email-sender] [data-form=clinic-email-sender]')", 10000))) return false;
    const from = await B.text('[data-card=email-sender] [data-f=from]');
    await B.type('[data-card=email-sender] input[name=from_name]', 'Nha khoa Thử');
    await B.type('[data-card=email-sender] input[name=reply_to]', 'lienhe@pkthu.vn');
    await B.click('[data-card=email-sender] button[type=submit]');
    const preview = await B.waitFor("(() => { const p = document.querySelector('[data-card=email-sender] [data-f=preview]'); return p && /Nha khoa Thử/.test(p.textContent) ? p.textContent : null; })()", 10000);
    const after = (await call('GET', '/api/adm/email-sender')).data;
    const out = preview && after.custom_name === 'Nha khoa Thử' && after.reply_to === 'lienhe@pkthu.vn' ? `${from} -> ${preview}` : false;
    await open('adm_setup');
    await B.waitFor("document.querySelector('[data-task]')");
    return out;
  });
  await step('ẩn một việc rồi hiện lại: số "còn phải làm" đổi theo', async () => {
    const n0 = await B.ev("document.querySelectorAll('[data-task][data-status=todo]:not([data-hidden])').length");
    const key = await B.ev("document.querySelector('[data-task][data-status=todo]').dataset.task");
    await B.click(`[data-hide="${key}"]`);
    await B.waitFor(`!document.querySelector('[data-task="${key}"]')`);
    const n1 = await B.ev("document.querySelectorAll('[data-task][data-status=todo]:not([data-hidden])').length");
    const card = await B.ev("[...document.querySelectorAll('h3')].some((h) => h.textContent.includes('Việc đã ẩn (1)'))");
    await B.click('[data-toggle=hidden]');
    await B.waitFor(`document.querySelector('[data-task="${key}"][data-hidden="1"]')`);
    await shot('setup-an-viec');
    await B.click(`[data-hide="${key}"]`);
    await B.waitFor(`document.querySelector('[data-task="${key}"]:not([data-hidden])')`);
    return n1 === n0 - 1 && card ? `ẩn ${key}: ${n0} -> ${n1}` : false;
  });
  await step('Tìm cài đặt không dấu: "khoa so" -> mở Cấu hình; "sao luu" -> Sao lưu', async () => {
    await open('adm_setup');
    await B.waitFor('document.querySelector("[data-search=settings]")');
    await B.type('[data-search=settings]', 'khoa so');
    if (!(await B.waitFor('document.querySelector("[data-hit=cfg-lock]")'))) return false;
    await shot('tim-cai-dat');
    await B.click('[data-hit="cfg-lock"]');
    if (!(await B.waitFor("document.querySelector('[data-page=adm_settings] [data-form=config]')"))) return false;
    await B.type('[data-search=settings]', 'sao luu');
    if (!(await B.waitFor('document.querySelector("[data-hit=adm-backup]")'))) return false;
    await B.click('[data-hit="adm-backup"]');
    return !!(await B.waitFor("document.querySelector('[data-page=adm_backup]')"));
  });
  await step('Tìm cài đặt: gõ có dấu, từ lạ không có kết quả', async () => {
    await open('adm_settings');
    await B.waitFor('document.querySelector("[data-search=settings]")');
    await B.type('[data-search=settings]', 'Khóa Sổ');
    const hit = await B.waitFor('document.querySelector("[data-hit=cfg-lock]")');
    await B.type('[data-search=settings]', 'zzzkhongco');
    const none = await B.waitFor("[...document.querySelectorAll('[data-card=settings-search] .empty')].length === 1");
    return hit && none;
  });
  await step('Tổng quan: thẻ "Còn N việc thiết lập" mở đúng trang', async () => {
    await open('adm_dashboard');
    const t = await B.waitFor("(() => { const c = document.querySelector('[data-card=setup] h3'); return c ? c.textContent : null; })()");
    if (!t || !/^Còn \d+ việc thiết lập/.test(t)) return false;
    await shot('tong-quan-the');
    await B.click('[data-card=setup] [data-open=adm_setup]');
    return (await B.waitFor("document.querySelector('[data-page=adm_setup] [data-task]')")) ? t : false;
  });

  // ---------- Quản trị khu vực: chỉ việc mình có quyền ----------
  await login('admin_kv1');
  await step('quản trị khu vực: thấy trang thiết lập; tìm "sao luu" không ra (Sao lưu chỉ của chủ), "nguoi dung" ra', async () => {
    if (!(await open('adm_setup'))) return false;
    await B.waitFor('document.querySelector("[data-search=settings]")');
    const keys = await B.ev("[...document.querySelectorAll('[data-task]')].map(t => t.dataset.task)");
    await B.type('[data-search=settings]', 'sao luu');
    await B.waitFor("document.querySelector('[data-card=settings-search] .empty')");
    const none = !(await B.exists('[data-hit=adm-backup]'));
    await B.type('[data-search=settings]', 'nguoi dung');
    const some = await B.waitFor('document.querySelector("[data-hit=adm-users]")');
    return !keys.includes('backup') && none && some ? 'không thấy việc Sao lưu' : false;
  });

  // ---------- /platform: Cấu hình hệ thống ----------
  await step('/platform: đăng nhập sysadmin, mục Cấu hình hệ thống hiện từng dòng Đạt / Thiếu / Cảnh báo', async () => {
    const r = await B.loginPlatform(base, pw);
    if (!r.ok || !r.keys.includes('readiness')) return false;
    await B.click('#nav button[data-k="readiness"]');
    if (!(await B.waitFor("document.querySelector('[data-page=readiness] tbody tr')"))) return false;
    const info = await B.ev("(() => ({ rows: document.querySelectorAll('[data-page=readiness] tbody tr').length, st: [...new Set([...document.querySelectorAll('[data-page=readiness] [data-status]')].map(e => e.textContent.trim()))], env: [...document.querySelectorAll('[data-page=readiness] code')].length }))()");
    await shot('platform-readiness');
    return info.rows >= 14 && info.st.includes('Thiếu') && info.env > 5 ? `${info.rows} dòng, ${info.st.join('/')}` : false;
  });
  await step('/platform: trang không lộ giá trị bí mật của biến môi trường', async () => {
    const txt = await B.text('[data-page=readiness]');
    const key = await B.ev("fetch('/api/platform/readiness').then(r => r.text())");
    return !/a{64}/.test(key) && /Khóa chủ/.test(txt) ? 'không có giá trị khóa' : false;
  });
  await step('/platform: khung "Nhiều tiến trình, Redis, giới hạn tốc độ": tiến trình, Redis tắt, giới hạn; sai mật khẩu bị từ chối; lưu đúng mật khẩu', async () => {
    const ok = await B.waitFor("document.querySelector('[data-card=scale] [data-f=processes] tbody tr') && document.querySelector('[data-card=scale] [data-f=rate] tbody tr') && document.querySelector('[data-form=scale-config] [name=RL_API]')");
    if (!ok) return false;
    const txt = await B.text('[data-card=scale]');
    const redisOff = await B.ev("(document.querySelector('[data-f=redis-state]') || {}).textContent");
    await B.ev("document.querySelector('[data-card=scale]').scrollIntoView()");
    await shot('platform-scale');
    await B.type('[data-form=scale-config] [name=RL_API]', '700');
    await B.type('[data-form=scale-config] [name=password]', 'sai-mat-khau-1');
    await B.click('[data-form=scale-config] button[type=submit]');
    const err = await B.waitFor("(() => { const e = document.querySelector('[data-form=scale-config] [name=password]').closest('label').querySelector('.field-err'); return e ? e.textContent : null; })()");
    await B.type('[data-form=scale-config] [name=password]', pw);
    await B.click('[data-form=scale-config] button[type=submit]');
    const saved = await B.waitFor("(() => { const t = document.querySelector('#toast'); return t && /Đã lưu 1 mục/.test(t.textContent); })()");
    const st = (await call('GET', '/api/platform/scale/status')).data;
    await shot('platform-scale-luu');
    return /Tiến trình/.test(txt) && /Không dùng/.test(redisOff || '') && err && saved && st.rate.limits.api === 700 && st.processes.length === 1 ? `1 tiến trình, Redis ${redisOff}, giới hạn api ${st.rate.limits.api}` : false;
  });
  await step('/platform: thông tin công ty nhập sai (MST) -> lỗi đúng ô', async () => {
    await B.type('[data-form=company] [name=name]', 'Công ty TNHH Bonedoc ' + sfx);
    await B.type('[data-form=company] [name=tax_code]', '12345');
    await B.click('[data-form=company] button[type=submit]');
    const err = await B.waitFor("(() => { const l = document.querySelector('[data-form=company] [name=tax_code]').closest('label'); const e = l.querySelector('.field-err'); return e ? e.textContent : null; })()");
    await shot('platform-cong-ty-loi');
    return err ? 'lỗi: ' + err : false;
  });
  await step('/platform: nhập đúng và lưu; dòng "Thông tin công ty" đổi trạng thái; nhật ký nền tảng ghi', async () => {
    await B.type('[data-form=company] [name=tax_code]', '0312345678');
    await B.type('[data-form=company] [name=address]', '1 Nguyễn Huệ, Quận 1');
    await B.type('[data-form=company] [name=phone]', '0283 812 3456');
    await B.type('[data-form=company] [name=email]', 'lienhe@bonedoc.vn');
    await B.click('[data-form=company] button[type=submit]');
    const ok = await B.waitFor("(() => { const t = document.querySelector('#toast'); return t && /Đã lưu thông tin công ty/.test(t.textContent); })()");
    const c = (await call('GET', '/api/platform/company')).data;
    const audit = (await call('GET', '/api/platform/audit')).data;
    const row = await B.waitFor("[...document.querySelectorAll('[data-page=readiness] tbody tr')].find(r => r.textContent.includes('Thông tin công ty') && !r.textContent.includes('Thiếu'))");
    await shot('platform-cong-ty-luu');
    return ok && c.values.tax_code === '0312345678' && c.values.phone === '02838123456' && c.complete && row && audit.some((a) => a.action === 'update_company') ? 'đã lưu, MST ' + c.values.tax_code : false;
  });
};
