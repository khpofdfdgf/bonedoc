// Dữ liệu cho kịch bản gioithieu: khách "Chị Giới Thiệu" (người giới thiệu) và "Khách Mới Được Giới Thiệu" có lượt khám LGTF01
// chưa thu tiền (1.000.000đ), chi nhánh 1 của PK001. Khách tạo qua API tiếp tân (cột mã hóa); lượt khám ghi thẳng vào CSDL tạm.
// Mã khách ghi ra <out>/gioithieu.json cho kịch bản đọc.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const outDir = () => { const i = process.argv.indexOf('--out'); if (i < 0) throw new Error('gioithieu-seed cần --out'); return path.resolve(process.argv[i + 1]); };

module.exports = async ({ login, log }) => {
  const file = path.join(outDir(), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const rec = await login('tieptan_kv1');
  const doctor = (await (await login('bacsi_kv1')).get('/api/me')).data.user.id;
  const mk = async (full_name, phone) => {
    const r = await rec.post('/api/reception/patients', { full_name, dob: '1988-05-05', gender: 'female', phone, consent: true, confirm_new: true });
    const p = r.data?.patient || r.data;
    if (r.status !== 200 || !p?.id) throw new Error('tạo khách: ' + JSON.stringify(r.data));
    return { id: p.id, code: p.code };
  };
  const referrer = await mk('Chị Giới Thiệu', '0913579246'), referee = await mk('Khách Mới Được Giới Thiệu', '0913579247');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
  const code = one('SELECT code FROM patients WHERE id = ?', referee.id)?.code;
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const vid = run("INSERT INTO visits(code, patient_id, doctor_id, payer, registered_at, branch_id) VALUES ('LGTF01', ?, ?, 'self', ?, 1)", referee.id, doctor, now);
  const sid = one("SELECT id FROM services WHERE code = 'GTKF'")?.id ?? run("INSERT INTO services(code, name, category, price) VALUES ('GTKF', 'Khám tổng quát (kịch bản giới thiệu)', 'exam', 1000000)");
  run("INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, status) VALUES (?, ?, 1, 1000000, 'ordered')", vid, sid);
  db.close();
  const info = { referrer_code: referrer.code, referee_code: referee.code || code };
  fs.writeFileSync(path.join(outDir(), 'gioithieu.json'), JSON.stringify(info));
  log(`(gioithieu-seed) người giới thiệu ${info.referrer_code}, khách mới ${info.referee_code}, lượt khám LGTF01 1.000.000đ`);
};
