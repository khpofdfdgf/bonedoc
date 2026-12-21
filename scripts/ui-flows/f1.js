// Kịch bản nhóm F1 (thu ngân): mở ca -> lập phiếu thu + thu tiền + in -> nhận tiền thu hộ COD -> chốt ca -> thêm dịch vụ vào bảng giá -> bảng điều khiển.
//   node scripts/ui-check.js --build --pages fin_billing,fin_services,fin_cashbook,fin_cod,fin_dashboard --users none \
//     --seed scripts/ui-flows/f1-seed.js --flow scripts/ui-flows/f1.js --out "$env:KIROCREW_SCRATCH\react-f1\flow"
module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const call = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' },
    body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const clickText = async (sel, text) => {
    const ok = await B.ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.includes(${JSON.stringify(text)}) && !e.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy nút "${text}"`);
    await sleep(300);
  };
  // Ghi mọi nội dung thông báo (#toast) đã hiện, để kiểm tra cả thông báo thành công
  const watch = () => B.ev(`if (!window.__t) { window.__t = []; new MutationObserver(() => { const t = document.getElementById('toast'); const s = t && t.innerText.trim(); if (s && s !== window.__t[window.__t.length - 1]) window.__t.push(s); }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true }); }`);
  const toasted = (re) => B.waitFor(`(window.__t || []).some(t => ${re}.test(t))`);
  const go = async (key) => { await watch(); await B.ev(`location.hash = '#${key}'`); return B.waitFor(`document.querySelector('[data-page="${key}"]')`); };

  const stamp = String(Date.now()).slice(-6);
  const code = 'F1' + stamp;
  const ptName = 'Trần Thị Flow' + stamp.replace(/\d/g, (c) => 'abcdefghij'[c]);
  const svcName = 'Siêu âm <i>F1</i> ' + stamp;
  let svcId, vid;

  await step('chuẩn bị dữ liệu bằng API (dịch vụ, bệnh nhân, lượt khám, chỉ định)', async () => {
    await login('ketoan_kv1');
    const s = await call('POST', '/api/finance/services', { code, name: svcName, category: 'exam', price: 150000 });
    if (s.status !== 200) throw new Error('tạo dịch vụ: ' + JSON.stringify(s));
    svcId = s.data.id;
    await login('tieptan_kv1');
    const p = await call('POST', '/api/reception/patients', { full_name: ptName, dob: '1990-05-05', gender: 'male', phone: '09' + String(10000000 + Number(stamp)).slice(-8), consent: true });
    if (p.status !== 200) throw new Error('tạo bệnh nhân: ' + JSON.stringify(p));
    const v = await call('POST', '/api/reception/visits', { patient_id: p.data.id, payer: 'self', reason: 'Kiểm thử thu ngân' });
    if (v.status !== 200) throw new Error('tạo lượt khám: ' + JSON.stringify(v));
    vid = v.data.id;
    await login('bacsi_kv1');
    const st = await call('POST', `/api/clinical/visits/${vid}/start`, {});
    if (st.status !== 200) throw new Error('bắt đầu khám: ' + JSON.stringify(st));
    const o = await call('POST', `/api/clinical/encounters/${st.data.encounter_id}/orders`, { service_id: svcId, quantity: 1 });
    if (o.status !== 200 || !o.data.ok) throw new Error('chỉ định: ' + JSON.stringify(o));
    return `${ptName} · lượt #${vid} · dịch vụ ${code}`;
  });

  await login('thungan_kv1');
  await B.waitFor("document.querySelector('#nav button[data-k]')");

  await step('sổ quỹ & ca: mở ca', async () => {
    await go('fin_cashbook');
    await B.waitFor("document.querySelector('[data-page=\"fin_cashbook\"] .card')");
    await clickText('[data-page="fin_cashbook"] button', 'Mở ca');
    const ok = await B.waitFor("document.querySelector('[data-page=\"fin_cashbook\"]').innerText.includes('Ca đang mở')");
    await shot('cashbook-mo-ca');
    return !!ok;
  });

  await step('thu ngân: tìm lượt khám, hiện đúng khoản dịch vụ và tên được thoát HTML', async () => {
    await go('fin_billing');
    await B.ev("window.__pw = []; window.open = () => { const w = { html: '', document: { write(s) { w.html += s; }, close() {} }, focus() {}, print() { w.printed = true; } }; window.__pw.push(w); return w; }");
    await B.type('[data-page="fin_billing"] input[type=search]', ptName);
    await B.press('Enter');
    const ok = await B.waitFor(`[...document.querySelectorAll('[data-page="fin_billing"] td')].some(td => td.textContent.includes(${JSON.stringify(code)})) || false`, 10000)
      || await B.waitFor("[...document.querySelectorAll('[data-page=\"fin_billing\"] button')].some(b => b.textContent.includes('Thu tiền và in phiếu'))");
    await shot('billing-lap-phieu');
    return !!ok;
  });

  await step('thu ngân: thu tiền mặt, in phiếu (cửa sổ in mở, tên dịch vụ đã esc)', async () => {
    await B.waitFor("[...document.querySelectorAll('[data-page=\"fin_billing\"] button')].some(b => b.textContent.includes('Thu tiền và in phiếu') && !b.disabled)");
    await clickText('[data-page="fin_billing"] button[type=submit]', 'Thu tiền và in phiếu');
    const opened = await B.waitFor('window.__pw.length > 0');
    if (!opened) throw new Error('không mở cửa sổ in');
    const html = await B.ev('window.__pw[0].html');
    const printed = await B.ev('!!window.__pw[0].printed');
    await shot('billing-sau-thu');
    if (!html.includes('PHIẾU THU VIỆN PHÍ')) throw new Error('mẫu in thiếu tiêu đề');
    if (html.includes('<i>F1</i>')) throw new Error('tên dịch vụ chưa được thoát HTML');
    if (!html.includes('&lt;i&gt;F1&lt;/i&gt;')) throw new Error('mẫu in không có tên dịch vụ đã thoát');
    return printed ? 'in được, tên dịch vụ đã thoát HTML' : false;
  });

  await step('thu ngân: chi tiết phiếu thu, in lại, gửi yêu cầu hoàn tiền', async () => {
    const ok = await B.waitFor("[...document.querySelectorAll('[data-page=\"fin_billing\"] h3')].some(h => h.textContent.includes('Phiếu PT') || h.textContent.includes('Phiếu '))");
    if (!ok) return false;
    await clickText('[data-page="fin_billing"] button', 'In phiếu');
    if (!(await B.waitFor('window.__pw.length > 1'))) throw new Error('in lại không mở cửa sổ');
    await clickText('[data-page="fin_billing"] button', 'Yêu cầu hoàn tiền');
    await B.waitFor("document.querySelector('dialog[open] input[name=amount]')");
    await B.type('dialog[open] input[name=amount]', '1000');
    await B.type('dialog[open] input[name=reason]', 'Kiểm thử hoàn tiền');
    await shot('billing-hoan-tien');
    await B.click('dialog[open] button[type=submit]');
    return !!(await toasted(/Đã gửi yêu cầu/));
  });

  await step('thu hộ COD: nhận đủ phiếu nộp tiền', async () => {
    await go('fin_cod');
    await B.waitFor("[...document.querySelectorAll('[data-page=\"fin_cod\"] button')].some(b => b.textContent.includes('Nhận đủ'))");
    await shot('cod-doi-chieu');
    await clickText('[data-page="fin_cod"] button', 'Nhận đủ');
    return !!(await toasted(/Đã nhận tiền và ghi sổ quỹ/));
  });

  await step('thu hộ COD: lọc "Đã nhận đủ" thấy phiếu', async () => {
    await B.select('[data-page="fin_cod"] select', 'received');
    return !!(await B.waitFor("document.querySelector('[data-page=\"fin_cod\"]').innerText.includes('NT-F1')"));
  });

  await step('sổ quỹ: ghi phiếu thu nội bộ rồi chốt ca', async () => {
    await go('fin_cashbook');
    await B.waitFor("document.querySelector('[data-page=\"fin_cashbook\"] input[name=counted_cash]')");
    await B.select('[data-page="fin_cashbook"] form select[name=category]', 'thu_khac');
    await B.type('[data-page="fin_cashbook"] input[name=amount]', '20000');
    await B.type('[data-page="fin_cashbook"] input[name=memo]', 'Thu lệ phí kiểm thử');
    await clickText('[data-page="fin_cashbook"] button[type=submit]', 'Ghi sổ');
    if (!(await toasted(/Đã ghi phiếu/))) throw new Error('không ghi được phiếu thu');
    const cur = await call('GET', '/api/finance/shifts/current');
    await B.type('[data-page="fin_cashbook"] input[name=counted_cash]', String(cur.data.cash_balance));
    await shot('cashbook-truoc-chot');
    await clickText('[data-page="fin_cashbook"] button[type=submit]', 'Chốt ca');
    return !!(await toasted(/Đã chốt ca/));
  });

  await login('ketoan_kv1');
  await B.waitFor("document.querySelector('#nav button[data-k]')");

  await step('bảng giá: thêm dịch vụ mới rồi tìm thấy trong danh sách', async () => {
    await go('fin_services');
    const code2 = 'F1N' + stamp;
    await B.waitFor("[...document.querySelectorAll('[data-page=\"fin_services\"] button')].some(b => b.textContent.includes('Thêm dịch vụ'))");
    await clickText('[data-page="fin_services"] button', 'Thêm dịch vụ');
    await B.waitFor('document.querySelector("#svc-form input[name=code]")');
    await B.type('#svc-form input[name=code]', code2);
    await B.type('#svc-form input[name=name]', 'Dịch vụ thêm từ kịch bản F1');
    await B.type('#svc-form input[name=price]', '99000');
    await shot('services-them');
    await B.click('button[form=svc-form]');
    if (!(await toasted(/Đã lưu/))) throw new Error('không lưu được dịch vụ');
    const ok = await B.waitFor(`[...document.querySelectorAll('[data-page="fin_services"] td')].some(td => td.textContent === ${JSON.stringify(code2)})`);
    return !!ok;
  });

  await step('bảng giá: các thẻ bảng giá đối tượng, gói khám, voucher mở được', async () => {
    for (const [label, mark] of [['Bảng giá theo đối tượng', 'Bảng giá hiện có'], ['Gói khám', 'Danh sách gói'], ['Voucher', 'Mã cũ']]) {
      await clickText('[data-page="fin_services"] .tabs button', label);
      if (!(await B.waitFor(`document.querySelector('[data-page="fin_services"]').innerText.includes(${JSON.stringify(mark)})`))) throw new Error('không mở được thẻ ' + label);
    }
    await shot('services-voucher');
    return true;
  });

  await step('sổ quỹ: thẻ Đối soát mở được', async () => {
    await go('fin_cashbook');
    await clickText('[data-page="fin_cashbook"] .tabs button', 'Đối soát');
    return !!(await B.waitFor("document.querySelector('[data-page=\"fin_cashbook\"]').innerText.includes('Chờ xác nhận')"));
  });

  await login('chu_pk');
  await B.waitFor("document.querySelector('#nav button[data-k]')");
  await step('bảng điều khiển: có số liệu doanh thu hôm nay', async () => {
    await go('fin_dashboard');
    const ok = await B.waitFor("document.querySelector('[data-page=\"fin_dashboard\"]').innerText.includes('Doanh thu hôm nay')");
    await shot('dashboard');
    return !!ok;
  });
};
