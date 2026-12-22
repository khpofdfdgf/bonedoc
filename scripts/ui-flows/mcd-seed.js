// Dữ liệu riêng cho kịch bản mcd (app Ca chụp của đối tác CĐHA): phòng khám gửi 2 ca chụp cho DT-CDHA, một ca Khẩn có cản quang + lưu ý an toàn.
// Bệnh nhân tạo qua API (trigger mã hóa); chỉ định ghi thẳng CSDL tạm (chỉ trong thư mục --out); ca gửi đối tác qua API của bác sĩ (có đồng ý của bệnh nhân).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

module.exports = async ({ log, login }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mcd-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  const rec = await login('tieptan_kv1');
  const newPatient = async (full_name, dob, gender, phone) => {
    const r = await rec.post('/api/reception/patients', { full_name, dob, gender, phone, address: '1 Lê Lợi, Hà Nội', consent: true });
    if (r.status !== 200 && r.status !== 201) throw new Error('tạo bệnh nhân: ' + r.status + ' ' + JSON.stringify(r.data));
    return r.data.id ?? r.data.patient?.id;
  };
  const p1 = await newPatient('Nguyễn Thị Một', '1975-04-20', 'female', '0912345611');
  const p2 = await newPatient('Trần Văn Hai', '1962-11-03', 'male', '0912345612');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const doc = one("SELECT id FROM users WHERE username = 'bacsi_kv1'");
  const svc = one("SELECT id FROM services WHERE code = 'CD-CT'")?.id || Number(run("INSERT INTO services(code, name, category, price) VALUES ('CD-CT','CT sọ não có cản quang','imaging',1500000)").lastInsertRowid);
  const mk = (n, pid) => {
    const vid = Number(run("INSERT INTO visits(code, patient_id, branch_id, doctor_id, status, reason) VALUES (?,?,1,?,'examining','Khám')", `LKCD${n}`, pid, doc.id).lastInsertRowid);
    return Number(run('INSERT INTO visit_services(visit_id, service_id, quantity, unit_price, ordered_by) VALUES (?,?,1,1500000,?)', vid, svc, doc.id).lastInsertRowid);
  };
  const vs1 = mk(1, p1), vs2 = mk(2, p2);
  const partner = one("SELECT id FROM ph_partners WHERE code = 'DT-CDHA'");
  if (!partner) throw new Error('thiếu đối tác DT-CDHA trong dữ liệu mẫu');
  db.close();
  const bs = await login('bacsi_kv1');
  const send = async (visit_service_id, extra) => {
    const r = await bs.post('/api/imaging/orders', { visit_service_id, partner_id: partner.id, consent: true, partner_cost: 450000, ...extra });
    if (r.status !== 200) throw new Error('gửi ca: ' + r.status + ' ' + JSON.stringify(r.data));
    return r.data.code;
  };
  const c1 = await send(vs1, { modality: 'MR', body_part: 'Cột sống thắt lưng', priority: 'routine', clinical_info: 'Đau thắt lưng lan xuống chân trái 2 tuần' });
  const c2 = await send(vs2, { modality: 'CT', body_part: 'Sọ não', contrast: true, priority: 'stat', clinical_info: 'Đau đầu dữ dội, nghi xuất huyết', safety_note: 'Dị ứng thuốc cản quang (nổi mẩn lần trước)' });
  log(`(mcd-seed) ca thường ${c1}, ca khẩn ${c2}`);
};
