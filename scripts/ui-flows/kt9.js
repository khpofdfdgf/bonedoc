// Kịch bản nhóm KT (Đợt 9b): KT-24 nút "Tải PDF hồ sơ" ở trang Bảo hiểm + phiếu thu in có phần bảo hiểm chi trả / người bệnh trả.
//   node scripts/ui-check.js --build --pages fin_billing,fin_cashbook,ph_insurance --users none --flow scripts/ui-flows/kt9.js --out "$env:KIROCREW_SCRATCH\KT-kt9"
// Dữ liệu (dịch vụ, bệnh nhân, lượt khám, gói + hợp đồng bảo hiểm) tạo bằng API ở bước đầu. Bước thất bại: ném lỗi.
module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const J = JSON.stringify;
  const call = (method, url, body) => B.ev(`fetch(${J(url)}, { method: ${J(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' },
    body: ${body === undefined ? 'undefined' : J(J(body))} }).then(async r => { const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: r.status, data: d }; })`);
  const must = async (method, url, body, label) => {
    const r = await call(method, url, body);
    if (r.status >= 300) throw new Error(`${label || method + ' ' + url} -> ${r.status} ${typeof r.data === 'object' ? (r.data.error || J(r.data)) : r.data}`);
    return r.data;
  };
  const clickText = async (sel, text, partial = false) => {
    const ok = await B.ev(`(() => { const el = [...document.querySelectorAll(${J(sel)})].find(e => (${partial} ? e.textContent.includes(${J(text)}) : e.textContent.trim() === ${J(text)}) && !e.disabled); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error(`Không thấy nút "${text}"`);
    await sleep(300);
  };
  const go = async (key) => { await B.ev(`location.hash = '#${key}'`); if (!(await B.waitFor(`document.querySelector('[data-page="${key}"]')`))) throw new Error('Trang không hiện: ' + key); await B.settle(8000); };
  const setIn = (page, n, v) => B.ev(`(() => { const el = document.querySelector('[data-page="${page}"] input[name="${n}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${J(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const ymd = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toLocaleDateString('sv-SE'); };

  const stamp = String(Date.now()).slice(-6), code = 'KT' + stamp, ptName = 'Lê Thị Bảo Hiểm ' + stamp.replace(/\d/g, (c) => 'abcdefghij'[c]);
  const D = {};

  await step('chuẩn bị: dịch vụ 200.000 ₫, bệnh nhân, lượt khám có chỉ định (API)', async () => {
    await login('ketoan_kv1');
    D.svc = (await must('POST', '/api/finance/services', { code, name: 'Khám bảo hiểm ' + stamp, category: 'exam', price: 200000 }, 'tạo dịch vụ')).id;
    await login('tieptan_kv1');
    const p = await must('POST', '/api/reception/patients', { full_name: ptName, dob: '1988-03-03', gender: 'female', phone: '09' + String(10000000 + Number(stamp)).slice(-8), consent: true }, 'tạo bệnh nhân');
    D.pid = p.id;
    D.vid = (await must('POST', '/api/reception/visits', { patient_id: p.id, payer: 'self', reason: 'Kiểm thử bảo hiểm' }, 'tạo lượt khám')).id;
    await login('bacsi_kv1');
    const st = await must('POST', `/api/clinical/visits/${D.vid}/start`, {}, 'bắt đầu khám');
    await must('POST', `/api/clinical/encounters/${st.encounter_id}/orders`, { service_id: D.svc, quantity: 1 }, 'chỉ định');
    return `${ptName} · lượt #${D.vid}`;
  });

  await step('chuẩn bị: công ty bảo hiểm, gói 80%, hợp đồng, ghi nhận bảo hiểm cho lượt khám (kế toán)', async () => {
    await login('ketoan_kv1');
    const ins = (await must('POST', '/api/ph/partners', { name: 'Bảo hiểm KT ' + stamp, types: ['insurance'], contact: 'Liên hệ', phone: '0900000001' }, 'tạo đối tác')).id;
    D.ins = ins;
    const plan = (await must('POST', '/api/ph/insurance/plans', { partner_id: ins, name: 'Gói 80 ' + stamp, insurer_pct: 80, limit_amount: 0, coverage: { services: '*', drugs: true } }, 'tạo gói')).id;
    const pol = (await must('POST', '/api/ph/insurance/policies', { patient_id: D.pid, plan_id: plan, policy_no: 'HD-' + stamp, valid_from: ymd(-30), valid_to: ymd(300) }, 'tạo hợp đồng')).id;
    const l = await must('POST', '/api/ph/insurance/lines', { visit_id: D.vid, policy_id: pol }, 'ghi nhận bảo hiểm');
    if (l.insurer_amount !== 160000 || l.patient_amount !== 40000) throw new Error('tách sai: ' + J(l));
    return `BH chi trả ${l.insurer_amount}, người bệnh trả ${l.patient_amount}`;
  });

  await step('trang Bảo hiểm: lập hồ sơ theo kỳ, có nút "Tải PDF hồ sơ" và tải về đúng tệp PDF', async () => {
    await go('ph_insurance');
    await clickText('[data-page="ph_insurance"] button', 'Hồ sơ thanh toán');
    await B.waitFor('document.querySelector(\'[data-page="ph_insurance"] input[name="from"]\')');
    await B.select('[data-page="ph_insurance"] select[name="partner_id"]', D.ins);
    await setIn('ph_insurance', 'from', ymd(-1)); await setIn('ph_insurance', 'to', ymd(1));
    await clickText('[data-page="ph_insurance"] button', 'Lập hồ sơ');
    if (!(await B.waitFor("document.querySelector('[data-page=\"ph_insurance\"] a[href$=\"/pdf\"]')", 10000))) throw new Error('không thấy nút Tải PDF hồ sơ: ' + (await B.text('[data-page="ph_insurance"]')).slice(0, 300));
    const title = await B.ev("document.querySelector('[data-page=\"ph_insurance\"] a[href$=\"/pdf\"] button').title");
    if (title !== 'Tải PDF hồ sơ') throw new Error('nhãn nút: ' + title);
    await shot('bao-hiem-nut-pdf');
    const r = await B.ev(`(async () => { const href = document.querySelector('[data-page="ph_insurance"] a[href$="/pdf"]').getAttribute('href'); const res = await fetch(href, { headers: { 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' } });
      const b = new Uint8Array(await res.arrayBuffer()); return { status: res.status, type: res.headers.get('content-type'), head: String.fromCharCode(...b.slice(0, 5)), size: b.length }; })()`);
    if (r.status !== 200 || !/pdf/.test(r.type) || r.head !== '%PDF-') throw new Error('PDF sai: ' + J(r));
    return `PDF ${r.size} byte`;
  });

  await step('thu ngân: mở ca, lập phiếu thu, in phiếu có phần bảo hiểm chi trả / người bệnh trả', async () => {
    await login('thungan_kv1');
    await go('fin_cashbook');
    await B.waitFor("document.querySelector('[data-page=\"fin_cashbook\"] .card')");
    await clickText('[data-page="fin_cashbook"] button', 'Mở ca', true);
    await B.waitFor("document.querySelector('[data-page=\"fin_cashbook\"]').innerText.includes('Ca đang mở')");
    await go('fin_billing');
    await B.ev("window.__pw = []; window.open = () => { const w = { html: '', document: { write(s) { w.html += s; }, close() {} }, focus() {}, print() { w.printed = true; } }; window.__pw.push(w); return w; }");
    await B.type('[data-page="fin_billing"] input[type=search]', ptName);
    await B.press('Enter');
    await B.waitFor("[...document.querySelectorAll('[data-page=\"fin_billing\"] button')].some(b => b.textContent.includes('Thu tiền và in phiếu'))", 10000);
    await shot('thu-ngan-lap-phieu');
    await B.waitFor("[...document.querySelectorAll('[data-page=\"fin_billing\"] button')].some(b => b.textContent.includes('Thu tiền và in phiếu') && !b.disabled)");
    await clickText('[data-page="fin_billing"] button[type=submit]', 'Thu tiền và in phiếu');
    if (!(await B.waitFor('window.__pw.length > 0'))) throw new Error('không mở cửa sổ in');
    const html = await B.ev('window.__pw[0].html');
    await shot('thu-ngan-sau-thu');
    if (!html.includes('PHIẾU THU VIỆN PHÍ')) throw new Error('mẫu in thiếu tiêu đề');
    for (const s of ['Bảo hiểm chi trả: 160.000', 'Người bệnh trả: 40.000', 'Gói 80 ' + stamp, 'HD-' + stamp]) if (!html.includes(s)) throw new Error('phiếu in thiếu "' + s + '": ' + html.replace(/<[^>]+>/g, ' ').slice(0, 500));
    return 'phiếu in có phần bảo hiểm 160.000 / 40.000';
  });
};
