// Dữ liệu cho kịch bản mtt (app Tiếp tân 390 px): phòng TT1, 3 bệnh nhân, 3 lịch hẹn hôm nay (app có hồ sơ, online chưa có hồ sơ, nhân viên tạo)
// + 1 lịch online ngày mai, 2 lượt khám đang chờ. Ghi lịch hẹn thẳng vào CSDL tạm (chỉ trong thư mục --out). Kết quả ở global.__mtt.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ymd = (n) => { const d = new Date(Date.now() + n * 864e5); return d.toLocaleDateString('sv-SE'); };

module.exports = async ({ login, log }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mtt-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const mgr = await login('quanly_kv1'), rec = await login('tieptan_kv1');
  const doc = (await (await login('bacsi_kv1')).get('/api/me')).data.user;
  const out = { room: 'TT1', day: ymd(0), codes: { app: 'APPTAP22', online: 'ONLINE22', staff: 'STAFFA22', tomorrow: 'TOMORW22' } };

  const rm = await mgr.post('/api/reception/rooms', { code: out.room, name: 'Phòng tiếp tân 1', active: true });
  if (rm.status !== 200) log('  (mtt-seed) tạo phòng: ' + rm.status + ' ' + JSON.stringify(rm.data));
  const mk = async (full_name, dob, gender, phone, extra = {}) => {
    const r = await rec.post('/api/reception/patients', { full_name, dob, gender, phone, consent: true, confirm_new: true, ...extra });
    if (r.status !== 200) throw new Error('tạo bệnh nhân ' + full_name + ': ' + r.status + ' ' + JSON.stringify(r.data));
    return r.data;
  };
  const pApp = await mk('Nguyễn Thị Lịch App', '1988-03-09', 'female', '0912000401');
  const pSearch = await mk('Trần Văn Tìm Kiếm', '1975-11-20', 'male', '0912000402', { allergy: 'Penicillin' });
  const pQueue = await mk('Lê Văn Hàng Chờ', '1992-07-01', 'male', '0912000403');
  out.patients = { app: pApp, search: pSearch, queue: pQueue };

  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  // Bảng appointments có trigger mã hóa cột (enc_field): đăng ký hàm giả (giữ nguyên giá trị) vì đây chỉ là CSDL tạm của kịch bản.
  db.function('enc_field', (v) => v);
  db.function('ph_hash', (v) => v);
  const ins = db.prepare(`INSERT INTO appointments(code, branch_id, patient_id, guest_name, guest_phone, doctor_id, room, start_at, end_at, duration_min, status, source, consent_version, consent_at)
    VALUES (?,?,?,?,?,?,?,?,?,15,?,?,?,?)`);
  const bid = doc.branch_id ?? 1, at = (d, hm) => `${d}T${hm}`;
  const nowIso = new Date().toISOString();
  ins.run(out.codes.app, bid, pApp.id, null, null, doc.id, out.room, at(out.day, '08:00'), at(out.day, '08:15'), 'pending', 'app', '1.0', nowIso);
  ins.run(out.codes.online, bid, null, 'Phạm Thị Đặt Online', '0912000404', doc.id, out.room, at(out.day, '08:15'), at(out.day, '08:30'), 'pending', 'online', '1.0', nowIso);
  ins.run(out.codes.staff, bid, pSearch.id, null, null, doc.id, out.room, at(out.day, '08:30'), at(out.day, '08:45'), 'confirmed', 'staff', null, null);
  ins.run(out.codes.tomorrow, bid, null, 'Hoàng Văn Ngày Mai', '0912000405', doc.id, out.room, at(ymd(1), '09:00'), at(ymd(1), '09:15'), 'pending', 'zalo', '1.0', nowIso);
  db.close();

  // hai lượt đang chờ để thử hàng chờ
  const p3 = await mk('Đỗ Thị Hàng Hai', '1995-02-02', 'female', '0912000406');
  for (const p of [pQueue, p3]) {
    const v = await rec.post('/api/reception/visits', { patient_id: p.id, room: out.room, reason: 'Khám tổng quát' });
    if (v.status !== 200) throw new Error('đăng ký khám: ' + v.status + ' ' + JSON.stringify(v.data));
  }
  global.__mtt = out;
  log(`  (mtt-seed) phòng ${out.room}, bác sĩ #${doc.id}, 4 lịch hẹn, 2 lượt chờ`);
};
