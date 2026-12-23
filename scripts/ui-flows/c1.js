// Kịch bản C1: màn hình khám bệnh (clin_exam) và các trang đi kèm (clin_templates, clin_orders, clin_sign, clin_breakglass).
//   node scripts/ui-check.js --build --pages clin_exam,clin_orders,clin_templates,clin_sign,clin_breakglass --users none --flow scripts/ui-flows/c1.js --out "$env:KIROCREW_SCRATCH\react-c1\flow"
module.exports = async ({ B, base, step, shot, login, sleep }) => {
  const api = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' },
    ${body ? `body: JSON.stringify(${JSON.stringify(body)}),` : ''} credentials: 'same-origin' }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
  const stamp = String(Date.now()).slice(-6);
  const NAME = `C1 ${stamp}`;   // máy chủ viết hoa chữ cái đầu mỗi từ nên chỉ so phần mã
  const has = (expr, ms) => B.waitFor(expr, ms);

  let visitId = null;

  await step('tiếp tân: tạo bệnh nhân + đăng ký khám cho bacsi_kv1', async () => {
    await login('tieptan_kv1');
    const p = must(await api('POST', '/api/reception/patients', { full_name: NAME, dob: '2018-03-04', gender: 'female', phone: '09' + stamp + '12', consent: true, allergy: 'Penicillin', guardian_name: 'Nguyễn Thị Mẹ', guardian_phone: '0988776655', guardian_relation: 'mẹ' }), 'tạo bệnh nhân');
    const docs = must(await api('GET', '/api/reception/doctors'), 'bác sĩ');
    const d = docs.find((x) => /bacsi_kv1/.test(JSON.stringify(x))) || docs[0];
    const v = must(await api('POST', '/api/reception/visits', { patient_id: p.id, doctor_id: d.id, reason: 'Sốt, ho 3 ngày' }), 'đăng ký khám');
    visitId = v.id;
    return `bệnh nhân #${p.id}, lượt khám ${v.code}`;
  });

  await step('bác sĩ mở clin_exam: hàng chờ có bệnh nhân', async () => {
    await login('bacsi_kv1');
    await B.goto(base + '/quan-ly#clin_exam');
    const ok = await has(`document.querySelector('[data-page="clin_exam"]') && [...document.querySelectorAll('aside button')].some(b => b.textContent.includes(${JSON.stringify(NAME)}))`);
    await shot('01-hang-cho');
    return !!ok;
  });

  await step('gọi bệnh nhân: mở phiếu khám, thấy dị ứng nổi bật', async () => {
    await B.ev(`[...document.querySelectorAll('aside button')].find(b => b.textContent.includes(${JSON.stringify(NAME)})).click()`);
    const ok = await has(`document.body.innerText.includes('DỊ ỨNG: Penicillin') && document.querySelector('input[name=temp]')`);
    await shot('02-phieu-kham');
    return !!ok;
  });

  await step('nhập sinh hiệu (có giá trị bất thường) và lưu', async () => {
    await B.type('input[name=weight]', '16');
    await B.type('input[name=height]', '105');
    await B.type('input[name=temp]', '38.9');
    await B.type('input[name=pulse]', '110');
    const bmi = await B.text('form.card p');
    await B.click('form.card button[type=submit]');
    // giá trị bất thường: hộp xác nhận
    const dlg = await has(`document.querySelector('#ask-form')`, 3000);
    if (dlg) await B.click('button[form=ask-form]');
    const ok = await has(`document.body.innerText.includes('HA:') || document.querySelector('.tag.bad')`, 6000);
    return `BMI hiển thị: ${bmi.replace(/\s+/g, ' ').slice(0, 40)}${dlg ? ' (đã xác nhận bất thường)' : ''}` + (ok ? '' : ' (chưa thấy cờ)');
  });

  await step('nhập lý do khám, bệnh sử (gõ triệu chứng), khám hệ cơ quan', async () => {
    await B.type('textarea[name=history]', 'Sốt cao 3 ngày');
    await B.type('input[placeholder^="Gõ triệu chứng"]', 'ho');
    await sleep(500);
    await B.ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Thêm vào bệnh sử')).click()`);
    await B.ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Tất cả bình thường')).click()`);
    const n = await has(`document.querySelectorAll('.tag.ok').length >= 3`);
    // sửa một hệ thành khác chuẩn
    await B.ev(`(() => { const i = document.querySelector('input[aria-label^="Khám "]'); i.focus(); })()`);
    await B.type('input[aria-label^="Khám "]', 'Họng đỏ, amidan to');
    const diff = await has(`document.body.innerText.includes('khác chuẩn')`);
    await shot('03-sinh-hieu-kham');
    return !!(n && diff);
  });

  await step('chẩn đoán ICD-10: tìm và chọn chẩn đoán chính', async () => {
    await B.type('input[aria-label="Chẩn đoán chính"]', 'J02');
    const ok = await has(`document.querySelector('[class*=pickBtn] b')`);
    if (!ok) throw new Error('không có gợi ý ICD');
    await B.ev(`[...document.querySelectorAll('[class*=pickBtn]')].find(b => b.querySelector('b')).click()`);
    const sel = await has(`document.querySelector('.tag.ok b')`);
    await shot('04-chan-doan');
    return !!sel;
  });

  await step('mẫu bệnh án chuyên khoa: chọn mẫu và nhập trường', async () => {
    const opts = await B.ev(`[...document.querySelectorAll('select[aria-label="Mẫu bệnh án"] option')].map(o => o.value).filter(Boolean)`);
    if (!opts.length) return 'không có mẫu dựng sẵn (bỏ qua)';
    await B.select('select[aria-label="Mẫu bệnh án"]', opts[0]);
    const n = await has(`document.querySelectorAll('.form-grid label input[type=text], .form-grid label textarea').length`);
    await shot('05-mau-benh-an');
    return `mẫu #${opts[0]}, ${n} ô nhập`;
  });

  await step('chỉ định cận lâm sàng: tìm dịch vụ và chỉ định', async () => {
    await B.type('input[aria-label="Tìm dịch vụ"]', 'a');
    const hit = await has(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Chỉ định')`);
    if (!hit) return 'không có dịch vụ mẫu (bỏ qua)';
    await B.ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Chỉ định').click()`);
    await has(`document.querySelector('#ask-form')`);
    await B.click('button[form=ask-form]');
    const ok = await has(`[...document.querySelectorAll('td')].some(td => td.textContent.includes('Đã chỉ định'))`);
    await shot('06-chi-dinh');
    return !!ok;
  });

  await step('kê đơn: thuốc vượt liều bị chặn tới khi nhập lý do', async () => {
    await B.type('input[aria-label="Tìm thuốc"]', 'paracetamol');
    const hit = await has(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Thêm')`);
    if (!hit) throw new Error('không tìm thấy paracetamol trong danh mục thuốc');
    await B.ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Thêm').click()`);
    await has(`document.querySelector('input[aria-label^="per_dose"]')`);
    // liều 10 viên x 6 lần x 3 ngày: vượt liều tối đa
    await B.type('input[aria-label^="per_dose"]', '10');
    await B.type('input[aria-label^="times_per_day"]', '6');
    await B.type('input[aria-label^="days"]', '3');
    const warn = await has(`document.querySelector('[data-reason]')`, 8000);
    await shot('07-canh-bao-qua-lieu');
    if (!warn) throw new Error('không hiện cảnh báo vượt liều chặn');
    return `cảnh báo: ${(await B.text('[role=alert]')).replace(/\s+/g, ' ').slice(0, 120)}`;
  });

  const btn = (text) => B.ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
  const rxCount = async () => {
    const enc = await B.ev(`fetch('/api/clinical/queue', { headers: { 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001' } }).then(r => r.json()).then(q => (q.find(v => v.id === ${visitId}) || {}).encounter_id)`);
    const e = await api('GET', `/api/clinical/encounters/${enc}`);
    return { enc, n: (e.data.prescriptions || []).length };
  };

  await step('bấm Kê đơn khi chưa nhập lý do: bị chặn, chưa tạo đơn', async () => {
    await btn('Kê đơn');
    const t = await has(`(document.querySelector('#toast')||{}).textContent && document.querySelector('#toast').textContent.includes('lý do')`, 4000);
    const r = await rxCount();
    await shot('08-bi-chan');
    return !!t && r.n === 0 ? 'toast chặn, 0 đơn' : false;
  });

  await step('nhập lý do vượt liều rồi kê đơn: đơn được tạo', async () => {
    await B.type('input[data-reason]', 'Bệnh nhân nội trú theo dõi, đã hội chẩn');
    await btn('Kê đơn');
    const ok = await has(`document.body.innerText.includes('Đã kê') && document.body.innerText.includes('In đơn')`, 8000);
    const r = await rxCount();
    await shot('09-da-ke-don');
    return ok && r.n === 1 ? '1 đơn đã kê' : false;
  });

  await step('lưu bệnh án rồi kết thúc khám', async () => {
    await btn('Lưu bệnh án');
    await has(`document.body.innerText.includes('Đã lưu lúc')`);
    await btn('Kết thúc khám');
    const ok = await has(`document.body.innerText.includes('Đã hoàn tất')`, 8000);
    await shot('10-ket-thuc');
    return !!ok;
  });

  await step('ký bệnh án trong phiếu khám', async () => {
    await btn('Ký bệnh án');
    const ok = await has(`document.body.innerText.includes('Đã ký')`, 8000);
    return !!ok;
  });

  await step('clin_sign: trang ký hàng loạt mở được', async () => {
    await B.goto(base + '/quan-ly#clin_sign');
    const ok = await has(`document.querySelector('[data-page="clin_sign"]') && document.body.innerText.includes('Chứng thư số')`);
    await shot('11-ky-hang-loat');
    return !!ok;
  });

  await step('clin_templates: tạo mẫu mới', async () => {
    await B.goto(base + '/quan-ly#clin_templates');
    await has(`document.querySelector('[data-page="clin_templates"]')`);
    await btn('Tạo mẫu mới');
    await B.type('input[name=name]', 'Mẫu kiểm thử C1');
    await B.type('input[aria-label="Mã trường"]', 'ghi_chu_c1');
    await B.type('input[aria-label="Nhãn hiển thị"]', 'Ghi chú C1');
    await btn('Lưu mẫu');
    const ok = await has(`document.body.innerText.includes('Mẫu kiểm thử C1') && !document.querySelector('input[name=name]')`, 6000);
    await shot('12-mau-benh-an');
    return !!ok;
  });

  await step('clin_orders: danh sách chỉ định, lọc theo tìm kiếm', async () => {
    await B.goto(base + '/quan-ly#clin_orders');
    const ok = await has(`document.querySelector('[data-page="clin_orders"]') && document.querySelector('td')`);
    await B.type('input[aria-label="Tìm chỉ định"]', 'zzzkhongco');
    const none = await has(`document.body.innerText.includes('Chưa có chỉ định cận lâm sàng')`);
    await shot('13-chi-dinh-cls');
    return !!(ok && none);
  });

  await step('clin_breakglass: quản lý xem trang', async () => {
    await login('quanly_kv1');
    await B.goto(base + '/quan-ly#clin_breakglass');
    const ok = await has(`document.querySelector('[data-page="clin_breakglass"]') && document.body.innerText.includes('Chờ xem xét')`);
    await shot('14-pha-kinh');
    return !!ok;
  });
};