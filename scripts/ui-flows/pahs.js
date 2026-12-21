// Kịch bản nhóm HS (app bệnh nhân, 390 px): kỹ thuật viên trả kết quả xét nghiệm -> bệnh nhân xem trên app;
// kết quả nguy kịch KHÔNG hiện cho đến khi bác sĩ bấm "Đã báo bệnh nhân, cho hiện"; thông báo trung tính; hồ sơ khám, chi tiết lượt khám.
//   node scripts/ui-check.js --build --users none --flow scripts/ui-flows/pahs.js --out "$env:KIROCREW_SCRATCH\w3-HS\flow"
// Dữ liệu tạo bằng API nhân viên (Node fetch). Liên kết app: chèn trực tiếp pa_links vào platform.db của máy chủ tạm (nhóm LK làm luồng liên kết).
// Bước thất bại: ném lỗi.
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const PA = require('./_lib/patient');

async function staff(base, pw, user) {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', 'X-Clinic': 'PK001', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const r = await call('POST', '/api/auth/login?clinic=PK001', { username: user, password: pw });
  if (r.status !== 200) throw new Error(`đăng nhập ${user}: ${r.status} ${JSON.stringify(r.data)}`);
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}
const ok = (r, what) => { if (r.status !== 200 || r.data?.ok === false) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };

module.exports = async ({ B, base, pw, step, shot }) => {
  const stamp = String(Date.now()).slice(-6);
  const phone = '0909' + String(100000 + Number(stamp) % 899999).padStart(6, '0');
  const name = 'Lê Thị Kết Quả ' + stamp.replace(/\d/g, (c) => 'ABCDEFGHIJ'[c]);
  const S = {};
  const outIdx = process.argv.indexOf('--out');
  const platformDb = () => { const d = new DatabaseSync(path.join(path.resolve(process.argv[outIdx + 1]), 'data', 'platform.db')); d.exec('PRAGMA busy_timeout = 5000'); return d; };
  await PA.mobile(B);

  await step('chuẩn bị: bệnh nhân, lượt khám, 2 chỉ định xét nghiệm (bình thường + nguy kịch)', async () => {
    const kt = await staff(base, pw, 'ketoan_kv1'), tt = await staff(base, pw, 'tieptan_kv1'), bs = await staff(base, pw, 'bacsi_kv1');
    S.svcA = ok(await kt.post('/api/finance/services', { code: 'HSA' + stamp, name: 'Đường huyết HS ' + stamp, category: 'lab', price: 50000 }), 'tạo dịch vụ A').id;
    S.svcB = ok(await kt.post('/api/finance/services', { code: 'HSB' + stamp, name: 'Kali máu HS ' + stamp, category: 'lab', price: 60000 }), 'tạo dịch vụ B').id;
    const p = ok(await tt.post('/api/reception/patients', { full_name: name, dob: '1985-03-03', gender: 'female', phone, consent: true }), 'tạo bệnh nhân');
    S.pid = p.id; S.pcode = p.code;
    const v = ok(await tt.post('/api/reception/visits', { patient_id: p.id, payer: 'self', reason: 'Khám sức khỏe định kỳ' }), 'tạo lượt khám');
    S.vid = v.id;
    const st = ok(await bs.post(`/api/clinical/visits/${v.id}/start`, {}), 'bắt đầu khám');
    S.oa = ok(await bs.post(`/api/clinical/encounters/${st.encounter_id}/orders`, { service_id: S.svcA, quantity: 1 }), 'chỉ định A').id;
    S.ob = ok(await bs.post(`/api/clinical/encounters/${st.encounter_id}/orders`, { service_id: S.svcB, quantity: 1 }), 'chỉ định B').id;
    return `bệnh nhân ${S.pcode}, lượt khám #${v.id}, chỉ định #${S.oa} và #${S.ob}`;
  });

  await step('bệnh nhân đăng nhập app và liên kết hồ sơ (chèn pa_links)', async () => {
    await PA.login(B, base, phone, { full_name: name, dob: '1985-03-03', gender: 'female' });
    const me = (await PA.api(B, 'GET', '/api/patient/me')).data;
    S.pf = me.self_profile_id;
    const d = platformDb();
    d.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?,?,?,?,'staff','M1')").run(S.pf, 'PK001', S.pid, S.pcode);
    d.close();
    await PA.open(B, base, 'results');
    const t = await B.text('[data-screen="results"]');
    await shot('ket-qua-trong');
    if (!/Chưa có kết quả/.test(t)) throw new Error('lẽ ra chưa có kết quả: ' + t.slice(0, 200));
    return 'ok';
  });

  await step('kỹ thuật viên trả 2 kết quả: đường huyết cao, kali nguy kịch', async () => {
    const kt = await staff(base, pw, 'ktv_kv1');
    ok(await kt.post(`/api/clinical/lab/${S.oa}/collect`), 'nhận mẫu A');
    ok(await kt.post(`/api/clinical/lab/${S.oa}/result`, { values: [{ name: 'Glucose', value: '9.5', unit: 'mmol/L', ref_low: 3.9, ref_high: 6.1, crit_low: 2.2, crit_high: 25 }], conclusion: 'Tăng nhẹ' }), 'trả kết quả A');
    ok(await kt.post(`/api/clinical/lab/${S.ob}/collect`), 'nhận mẫu B');
    ok(await kt.post(`/api/clinical/lab/${S.ob}/result`, { values: [{ name: 'Kali', value: '7.1', unit: 'mmol/L', ref_low: 3.5, ref_high: 5.1, crit_low: 2.5, crit_high: 6.5 }] }), 'trả kết quả B');
    return 'ok';
  });

  await step('bệnh nhân thấy kết quả thường, KHÔNG thấy kết quả nguy kịch (cả danh sách lẫn đường dẫn trực tiếp)', async () => {
    await PA.open(B, base, 'results');
    const t = await B.text('[data-screen="results"]');
    await shot('ket-qua-sau-tra');
    if (!t.includes('Đường huyết HS ' + stamp)) throw new Error('thiếu kết quả thường: ' + t.slice(0, 300));
    if (t.includes('Kali máu HS')) throw new Error('kết quả nguy kịch lộ ra: ' + t.slice(0, 300));
    if (!/Bất thường/.test(t)) throw new Error('thiếu nhãn Bất thường');
    const direct = await PA.api(B, 'GET', `/api/patient/results/PK001/lab/${S.ob}?profile_id=${S.pf}`);
    if (direct.status !== 404) throw new Error('đường dẫn trực tiếp phải 404, nhận ' + direct.status);
    return 'ok';
  });

  await step('mở chi tiết kết quả: bảng chỉ số có cờ Cao, ghi chú in nhỏ', async () => {
    await PA.open(B, base, 'result', { clinic: 'PK001', kind: 'lab', id: S.oa });
    const t = await B.text('[data-screen="result"]');
    await shot('chi-tiet-ket-qua');
    for (const w of ['Glucose', '9.5', 'Cao', 'Tham chiếu', 'cần được bác sĩ giải thích']) if (!t.includes(w)) throw new Error(`thiếu "${w}": ` + t.slice(0, 400));
    return 'ok';
  });

  await step('bác sĩ thấy "nguy kịch chờ báo" rồi bấm cho hiện', async () => {
    const bs = await staff(base, pw, 'bacsi_kv1');
    const list = ok(await bs.get('/api/pa-records/results'), 'danh sách');
    const it = list.items.find((x) => x.kind === 'lab' && x.id === S.ob);
    if (!it || it.state !== 'critical_wait') throw new Error('trạng thái kết quả nguy kịch: ' + JSON.stringify(it));
    ok(await bs.post(`/api/pa-records/results/lab/${S.ob}/release`, { note: 'Đã gọi điện báo bệnh nhân' }), 'cho hiện');
    return 'ok';
  });

  await step('bệnh nhân thấy cả hai; thông báo "Có kết quả mới" trung tính', async () => {
    await PA.open(B, base, 'results');
    const t = await B.text('[data-screen="results"]');
    if (!t.includes('Kali máu HS ' + stamp)) throw new Error('chưa thấy kết quả đã cho hiện: ' + t.slice(0, 300));
    await PA.open(B, base, 'result', { clinic: 'PK001', kind: 'lab', id: S.ob });
    const d = await B.text('[data-screen="result"]');
    if (!/Rất cao/.test(d)) throw new Error('thiếu cờ Rất cao: ' + d.slice(0, 300));
    await shot('ket-qua-nguy-kich');
    const n = (await PA.api(B, 'GET', '/api/patient/notifications')).data;
    const rs = (n.items || []).filter((x) => x.kind === 'result');
    if (!rs.length) throw new Error('chưa có thông báo kết quả mới');
    if (rs.some((x) => /Kali|Glucose|Đường huyết|nguy kịch/i.test(x.title + (x.body || '')))) throw new Error('thông báo lộ nội dung: ' + JSON.stringify(rs));
    return rs.map((x) => x.title).join(' | ');
  });

  await step('tab Hồ sơ: lượt khám, mở chi tiết lượt khám', async () => {
    await PA.open(B, base, 'records');
    const t = await B.text('[data-screen="records"]');
    await shot('ho-so');
    if (!/Khám sức khỏe định kỳ|kết quả/.test(t)) throw new Error('thiếu lượt khám: ' + t.slice(0, 300));
    await PA.open(B, base, 'visit', { clinic: 'PK001', id: S.vid });
    const v = await B.text('[data-screen="visit"]');
    await shot('chi-tiet-luot-kham');
    for (const w of ['Dịch vụ đã chỉ định', 'Đường huyết HS', 'Đã có kết quả']) if (!v.toLowerCase().includes(w.toLowerCase())) throw new Error(`thiếu "${w}": ` + v.slice(0, 400));
    return 'ok';
  });

  await step('trang chủ có thẻ "Kết quả mới"', async () => {
    await PA.open(B, base, 'home');
    if (!(await B.waitFor("document.querySelector('[data-card=\"new_results\"] .pa-item')", 10000))) throw new Error('không thấy thẻ Kết quả mới');
    await shot('trang-chu');
    return 'ok';
  });
};
