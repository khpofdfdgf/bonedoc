// Dữ liệu cho kịch bản vivoucher (ví voucher điện tử + quẹt mã ở quầy thu ngân):
//  - bệnh nhân "Bệnh Nhân Ví Voucher" ở PK001, tài khoản app (OTP mô phỏng) đã liên kết hồ sơ đó, có 500 điểm tích lũy;
//  - chương trình "Giảm 10% quẹt mã" và một voucher dùng một lần chưa gắn ai (mã ghi ra <out>/vivoucher.json để bệnh nhân nhập trong app);
//  - lượt khám LVV001 hôm nay chưa thu tiền (1.000.000đ); quản lý bật "Đổi điểm lấy voucher" (100 điểm = 100.000đ).
//   node scripts/ui-check.js --build --users none --seed scripts/ui-flows/vivoucher-seed.js --flow scripts/ui-flows/vivoucher.js --out "$env:KIROCREW_SCRATCH\vivoucher"
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PHONE = '0909000411';
const outDir = () => { const i = process.argv.indexOf('--out'); if (i < 0) throw new Error('vivoucher-seed cần --out'); return path.resolve(process.argv[i + 1]); };

module.exports = async ({ base, login, log }) => {
  const clinicDb = path.join(outDir(), 'data', 'tenants', 'PK001', 'clinic.db'), platDb = path.join(outDir(), 'data', 'platform.db');
  if (!fs.existsSync(clinicDb)) throw new Error('không thấy ' + clinicDb);
  const rec = await login('tieptan_kv1'), mgr = await login('quanly_kv1');
  const doctor = (await (await login('bacsi_kv1')).get('/api/me')).data.user.id;
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };

  const pr = must(await rec.post('/api/reception/patients', { full_name: 'Bệnh Nhân Ví Voucher', dob: '1991-04-04', gender: 'female', phone: '0912000411', consent: true, confirm_new: true }), 'tạo bệnh nhân');
  const patient = pr.patient || pr;
  const promo = must(await mgr.post('/api/crm/promotions', { name: 'Giảm 10% quẹt mã', kind: 'percent', value: 10 }), 'tạo chương trình');
  const exp = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const code = must(await mgr.post('/api/crm/vouchers', { promotion_id: promo.id, count: 1, expires_at: exp }), 'phát voucher').codes[0];
  must(await mgr.put('/api/crm/points-voucher-config', { enabled: true, step_points: 100, step_vnd: 100000, min_points: 100, voucher_days: 60 }), 'bật đổi điểm');

  const db = new DatabaseSync(clinicDb);
  db.exec('PRAGMA busy_timeout = 5000');
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const vid = run("INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at, branch_id) VALUES ('LVV001', ?, ?, 'self', ?, 1)", patient.id, doctor, now);
  const sid = one("SELECT id FROM services WHERE code = 'VVKT'")?.id ?? run("INSERT INTO services(code, name, category, price) VALUES ('VVKT', 'Khám tổng quát (kịch bản ví voucher)', 'exam', 1000000)");
  run("INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?, ?, 1, 1000000, 'ordered')", vid, sid);
  run("INSERT INTO crm_points_ledger(patient_id, delta, kind, ref, reason) VALUES (?, 500, 'earn', 'SEEDVV', 'kịch bản')", patient.id);
  db.close();

  // Tài khoản app rồi liên kết hồ sơ
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0]; if (kv.startsWith('pt=')) cookie = kv; }
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const o = must(await call('POST', '/api/patient/auth/otp', { phone: PHONE }), 'gửi OTP');
  must(await call('POST', '/api/patient/auth/verify', { phone: PHONE, code: o.dev_code }), 'xác minh OTP');
  const terms = must(await call('GET', '/api/patient/terms'), 'điều khoản');
  must(await call('POST', '/api/patient/onboard', { full_name: 'Bệnh Nhân Ví Voucher', dob: '1991-04-04', gender: 'female', accept_terms: true, terms_version: terms.version }), 'hoàn tất đăng ký');
  const me = must(await call('GET', '/api/patient/me'), 'me');
  const pdb = new DatabaseSync(platDb);
  pdb.exec('PRAGMA busy_timeout = 5000');
  pdb.prepare("INSERT INTO pa_links(profile_id, tenant_code, patient_id, patient_code, method, level) VALUES (?, 'PK001', ?, ?, 'staff', 'M1')").run(me.self_profile_id, patient.id, patient.code ?? 'BN');
  pdb.prepare('UPDATE pa_otps SET created_at = ?').run(new Date(Date.now() - 3 * 3600e3).toISOString());   // đăng nhập lại ngay được (giới hạn gửi lại mã)
  pdb.close();

  fs.writeFileSync(path.join(outDir(), 'vivoucher.json'), JSON.stringify({ phone: PHONE, code, patient_code: patient.code, visit: 'LVV001' }));
  log(`(vivoucher-seed) bệnh nhân #${patient.id}, voucher ${code}, lượt khám LVV001 1.000.000đ, 500 điểm`);
};
