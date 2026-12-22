#!/usr/bin/env node
// Dữ liệu MẪU cho nền tảng nhiều phòng khám (chạy thử). KHÔNG dùng khi chạy thật.
//   node scripts/seed-platform-demo.js        (dừng máy chủ trước khi chạy; chạy lại không tạo trùng)
// Tạo:
//   - Admin hệ thống: sysadmin (cổng /platform)
//   - PK001 (phòng khám hiện có, data/clinic.db): chủ chu_pk; khu vực KV1-KV3, mỗi khu vực 1 chi nhánh,
//     admin_kv1..3, nhân viên từng khu vực; liên khu vực mẫu 1-2 (bệnh nhân, bệnh án) và 2-3 (kho thuốc);
//     đối tác: doitac_nhathuoc (mua thuốc), doitac_vanchuyen (vận chuyển), doitac_cdha (CĐHA: tiếp nhận, KTV chụp), bsdoc_cdha (CĐHA: bác sĩ đọc phim)
//   - PK002: phòng khám thứ hai (gói Chuẩn), chủ chu_pk2, để thử tách dữ liệu
// Mật khẩu chung: Demo@12345 (đổi bằng DEMO_PASSWORD).
const path = require('node:path');
const fs = require('node:fs');
if (process.env.NODE_ENV === 'production') { console.error('Không tạo dữ liệu mẫu khi NODE_ENV=production'); process.exit(1); }
const C = require('../core/crypto');
const { createPlatform } = require('../core/platform');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PW = process.env.DEMO_PASSWORD || 'Demo@12345';
const p = createPlatform({ dataDir, log: (...a) => console.log(...a) });
const HASH = C.hashPassword(PW);
const out = [];

// Admin hệ thống: chỉ đặt mật khẩu mẫu nếu chưa từng đăng nhập (còn mật khẩu tạm).
const sa = p.pdb.get("SELECT * FROM platform_admins WHERE username = 'sysadmin'");
if (sa && sa.must_change_password) {
  p.pdb.run('UPDATE platform_admins SET password_hash = ?, must_change_password = 0 WHERE id = ?', HASH, sa.id);
  try { fs.rmSync(path.join(dataDir, 'sysadmin-initial-password.txt'), { force: true }); } catch { /* bỏ qua */ }
}
out.push(['Nền tảng', 'sysadmin', 'Admin hệ thống']);

if (!p.tenants.rowOf('PK001')) p.createTenant({ code: 'PK001', name: 'Phòng khám Đa khoa Mẫu', plan_code: 'pro', owner_username: 'chu_pk', owner_password: PW });

// Dịch vụ CT, MRI mẫu (gửi trung tâm CĐHA đối tác). Giá tự trả là giá mẫu; giá BHYT để trống, phòng khám tự nhập theo quy định.
function imagingServices(db) {
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'services'")) return;
  for (const [code, name, price] of [['CT01', 'Chụp CT sọ não không cản quang', 900000], ['CT02', 'Chụp CT ngực liều thấp', 1200000],
    ['MR01', 'Chụp MRI cột sống thắt lưng', 2500000], ['MR02', 'Chụp MRI khớp gối', 2300000]])
    if (!db.get('SELECT 1 FROM services WHERE code = ?', code)) db.run("INSERT INTO services(code, name, category, price) VALUES (?, ?, 'imaging', ?)", code, name, price);
}

function seedClinic(code, build) {
  p.tenants.withTenantDb(code, (db) => {
    const user = (username, full_name, roles, branch_id = 1, extra = {}) => {
      if (db.get('SELECT 1 FROM users WHERE username = ?', username)) return db.get('SELECT id FROM users WHERE username = ?', username).id;
      const id = db.run(`INSERT INTO users(username, full_name, password_hash, roles, branch_id, practice_license_no, kind, partner_type, partner_id, partner_role, must_change_password)
        VALUES (?,?,?,?,?,?,?,?,?,?,0)`, username, full_name, HASH, roles, branch_id, extra.license || null, extra.kind || 'staff', extra.partner_type || null, extra.partner_id || null, extra.partner_role || null).id;
      db.run("INSERT INTO audit_log(action, entity, entity_id, detail) VALUES ('seed_demo_user', 'user', ?, ?)", String(id), JSON.stringify({ username }));
      return id;
    };
    build(db, user);
  });
}

seedClinic('PK001', (db, user) => {
  if (!db.get("SELECT 1 FROM users WHERE kind = 'owner'")) {
    db.run("INSERT INTO users(username, full_name, password_hash, roles, kind, branch_id, must_change_password) VALUES ('chu_pk', 'Chủ phòng khám (mẫu)', ?, 'owner,admin', 'owner', 1, 0)", HASH);
  }
  out.push(['PK001', db.get("SELECT username FROM users WHERE kind = 'owner'").username, 'Chủ phòng khám']);
  const region = (id, code, name) => { if (!db.get('SELECT 1 FROM regions WHERE id = ?', id)) db.run('INSERT INTO regions(id, code, name) VALUES (?,?,?)', id, code, name); };
  region(1, 'KV1', 'Khu vực 1'); region(2, 'KV2', 'Khu vực 2'); region(3, 'KV3', 'Khu vực 3');
  const branch = (code, name, rid) => {
    const b = db.get('SELECT id FROM branches WHERE code = ?', code);
    if (b) { db.run('UPDATE branches SET region_id = ? WHERE id = ?', rid, b.id); return b.id; }
    return db.run('INSERT INTO branches(code, name, region_id) VALUES (?,?,?)', code, name, rid).id;
  };
  const br = { 1: 1, 2: branch('CN02', 'Chi nhánh Khu vực 2', 2), 3: branch('CN03', 'Chi nhánh Khu vực 3', 3) };
  db.run('UPDATE branches SET region_id = 1 WHERE id = 1');
  for (const k of [1, 2, 3]) {
    user(`admin_kv${k}`, `Quản trị Khu vực ${k}`, 'admin', br[k]); out.push(['PK001', `admin_kv${k}`, `Quản trị Khu vực ${k}`]);
    user(`bacsi_kv${k}`, `BS. Khu vực ${k}`, 'doctor', br[k], { license: `CCHN-KV${k}-001` });
    user(`tieptan_kv${k}`, `Tiếp tân Khu vực ${k}`, 'receptionist', br[k]);
    user(`duocsi_kv${k}`, `DS. Khu vực ${k}`, 'pharmacist', br[k], { license: `CCHN-DS-KV${k}` });
    user(`thungan_kv${k}`, `Thu ngân Khu vực ${k}`, 'cashier', br[k]);
    user(`giaohang_kv${k}`, `Giao hàng Khu vực ${k}`, 'shipper', br[k]);
    out.push(['PK001', `bacsi_kv${k}, tieptan_kv${k}, duocsi_kv${k}, thungan_kv${k}, giaohang_kv${k}`, `Nhân viên Khu vực ${k}`]);
  }
  // Đợt 8: email + SĐT mẫu để thử đăng nhập bằng email / số điện thoại (chỉ điền khi còn trống; SĐT tự mã hóa nhờ trigger của lõi)
  for (const [username, email, phone] of [['chu_pk', 'chu_pk@bonedoc.vn', '0900000001'], ['bacsi_kv1', 'bacsi_kv1@bonedoc.vn', '0900000002']])
    db.run('UPDATE users SET email = ?, phone_enc = ? WHERE username = ? AND email IS NULL AND phone_enc IS NULL', email, phone, username);
  out.push(['PK001', 'đăng nhập bằng email / SĐT', 'chu_pk@bonedoc.vn hoặc 0900000001 (chủ); bacsi_kv1@bonedoc.vn hoặc 0900000002 (BS. KV1)']);
  user('ktv_kv1', 'KTV. Khu vực 1', 'technician', 1, { license: 'CCHN-KTV-KV1' });
  user('dieuduong_kv1', 'ĐD. Khu vực 1', 'nurse', 1, { license: 'CCHN-DD-KV1' });
  user('quanly_kv1', 'Quản lý Khu vực 1', 'manager', 1);
  user('ketoan_kv1', 'Kế toán Khu vực 1', 'accountant', 1);
  user('nhansu_kv1', 'Nhân sự Khu vực 1', 'hr', 1);
  out.push(['PK001', 'ktv_kv1, dieuduong_kv1, quanly_kv1, ketoan_kv1, nhansu_kv1', 'KTV, điều dưỡng, quản lý, kế toán, nhân sự (Khu vực 1)']);
  const link = (name, regions, scopes) => {
    if (db.get('SELECT 1 FROM region_links WHERE name = ?', name)) return;
    const id = db.run('INSERT INTO region_links(name, scopes) VALUES (?,?)', name, scopes).id;
    for (const r of regions) db.run('INSERT INTO region_link_members(link_id, region_id) VALUES (?,?)', id, r);
  };
  link('Liên khu vực 1-2', [1, 2], 'patients,records');
  link('Liên khu vực 2-3', [2, 3], 'pharmacy');
  const partnerRow = (code, name, note, types = 'other') => {  // types phải chứa loại của tài khoản đối tác gắn vào (core/accounts.js checkPartnerLink)
    if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ph_partners'")) return null;
    const r = db.get('SELECT id FROM ph_partners WHERE code = ?', code);
    if (r) { db.run('UPDATE ph_partners SET types = ? WHERE id = ?', types, r.id); return r.id; }
    return db.run('INSERT INTO ph_partners(code, name, types, notes) VALUES (?,?,?,?)', code, name, types, note).id;
  };
  user('doitac_nhathuoc', 'Nhà thuốc Minh An (mẫu)', 'partner', 1, { kind: 'partner', partner_type: 'buyer', partner_id: partnerRow('DT-NTMA', 'Nhà thuốc Minh An (mẫu)', 'Đối tác mua thuốc (mẫu)', 'buyer') });
  user('doitac_vanchuyen', 'Giao hàng Nhanh (mẫu)', 'partner', 1, { kind: 'partner', partner_type: 'logistics', partner_id: partnerRow('DT-GHN', 'Giao hàng Nhanh (mẫu)', 'Đối tác vận chuyển (mẫu)', 'logistics') });
  // Trung tâm chẩn đoán hình ảnh: nhận ca chụp CT/MRI do phòng khám gửi, tải ảnh DICOM và kết quả đọc lên cổng đối tác.
  const cdha = partnerRow('DT-CDHA', 'Trung tâm CĐHA Hòa Bình (mẫu)', 'Đối tác chẩn đoán hình ảnh: CT, MRI (mẫu)');
  if (cdha) db.run("UPDATE ph_partners SET types = 'imaging', address = COALESCE(address, '25 Lý Thường Kiệt, Hà Nội'), phone = COALESCE(phone, '0243000111') WHERE id = ?", cdha);
  // Hai vị trí của đối tác CĐHA: tiếp nhận/KTV chụp (tải ảnh) và bác sĩ đọc phim (đọc ảnh, ký báo cáo; cần CCHN).
  user('doitac_cdha', 'Trung tâm CĐHA Hòa Bình (mẫu)', 'partner', 1, { kind: 'partner', partner_type: 'imaging', partner_id: cdha, partner_role: 'staff' });
  db.run("UPDATE users SET partner_role = 'staff' WHERE username = 'doitac_cdha' AND partner_role IS NULL");   // dữ liệu mẫu cũ
  user('bsdoc_cdha', 'BS. Đọc phim CĐHA Hòa Bình (mẫu)', 'partner', 1, { kind: 'partner', partner_type: 'imaging', partner_id: cdha, partner_role: 'doctor', license: 'CCHN-CDHA-0001' });
  imagingServices(db);
  out.push(['PK001', 'doitac_nhathuoc', 'Đối tác mua thuốc'], ['PK001', 'doitac_vanchuyen', 'Đối tác vận chuyển'], ['PK001', 'doitac_cdha', 'Đối tác CĐHA: tiếp nhận, KTV chụp'], ['PK001', 'bsdoc_cdha', 'Đối tác CĐHA: bác sĩ đọc phim']);
});

// Trang web công khai mẫu của PK001 (/pk/PK001): đã xuất bản, để có nội dung thật khi thử. Chạy lại không ghi đè nội dung đã sửa.
// Không có khối tin / ưu đãi (cần số giấy xác nhận quảng cáo thật). Không đăng ảnh nhân viên (cần họ đồng ý).
p.tenants.withTenantDb('PK001', (db) => {
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'site_content'") || db.get('SELECT 1 FROM site_content WHERE id = 1 AND published IS NOT NULL')) return;
  const SL = require('../modules/site/lib');
  const demoBranch = { 1: ['12 Nguyễn Trãi, Quận 1, TP. Hồ Chí Minh', '02838000001'], 2: ['45 Lê Lợi, Quận Hải Châu, Đà Nẵng', '02363000002'], 3: ['8 Trần Phú, Quận Ba Đình, Hà Nội', '02437000003'] };
  for (const b of db.all('SELECT id FROM branches WHERE active = 1')) {
    const d = demoBranch[b.id]; if (d) db.run('UPDATE branches SET address = COALESCE(address, ?), phone = COALESCE(phone, ?) WHERE id = ?', d[0], d[1], b.id);
  }
  const doctors = db.all("SELECT id, username FROM users WHERE username IN ('bacsi_kv1','bacsi_kv2','bacsi_kv3') ORDER BY username");
  const spec = { bacsi_kv1: 'Nội tổng quát', bacsi_kv2: 'Nhi khoa', bacsi_kv3: 'Tai mũi họng' };
  const hours = [{ from_day: 1, to_day: 6, open: '07:30', close: '17:00' }, { from_day: 7, to_day: 7, open: '08:00', close: '11:30' }];
  const content = SL.sanitize({
    name: 'Phòng khám Đa khoa Mẫu', tagline: 'Khám bệnh, xét nghiệm, chẩn đoán hình ảnh và nhà thuốc trong cùng một nơi',
    about: 'Phòng khám Đa khoa Mẫu có ba cơ sở, nhận khám ngoại trú các chuyên khoa nội, nhi, tai mũi họng; làm xét nghiệm, siêu âm, X-quang và có nhà thuốc tại chỗ.\n\nBạn có thể đặt lịch khám online hoặc cài app để xem kết quả và nhắc tái khám. Đây là trang mẫu để thử phần mềm.',
    booking: true, contact_email: '', branches: db.all('SELECT id FROM branches WHERE active = 1').map((b) => ({ id: b.id, show: true, hours })),
    services: { hide_categories: ['package'], hide_ids: [] },
    people: doctors.map((u) => ({ user_id: u.id, show: true, title: 'Bác sĩ', specialty: spec[u.username] || '', bio: '', photo: null, photo_consent: false })),
    news: { enabled: false, ad_cert_no: '', ad_cert_date: '', items: [] },
  }, SL.limitsOf(null), () => true);
  const json = JSON.stringify(content), at = SL.nowLocal();
  db.run("INSERT OR REPLACE INTO site_content(id, draft, draft_version, draft_by_name, draft_at, published, published_version, published_by_name, published_at, status) VALUES (1,?,1,'Dữ liệu mẫu',?,?,1,'Dữ liệu mẫu',?,'published')", json, at, json, at);
  db.run("INSERT INTO site_versions(version, content, by_name, at) VALUES (1,?,'Dữ liệu mẫu',?)", json, at);
  out.push(['PK001', '/pk/PK001', 'Trang web công khai mẫu (đã xuất bản)']);
});

if (!p.tenants.rowOf('PK002')) p.createTenant({ code: 'PK002', name: 'Phòng khám Mẫu 2', plan_code: 'standard', owner_username: 'chu_pk2', owner_password: PW });
seedClinic('PK002', (db, user) => {
  user('bacsi_pk2', 'BS. Phòng khám 2', 'doctor', 1, { license: 'CCHN-PK2-001' });
  user('tieptan_pk2', 'Tiếp tân Phòng khám 2', 'receptionist', 1);
  imagingServices(db);
  out.push(['PK002', 'chu_pk2', 'Chủ phòng khám'], ['PK002', 'bacsi_pk2, tieptan_pk2', 'Nhân viên']);
});

// Dữ liệu mẫu: chủ phòng khám mẫu chấp nhận Thỏa thuận xử lý dữ liệu (DPA) để nhập được dữ liệu thử.
// Khi chạy thật, chủ phòng khám tự đọc và chấp nhận ở trang Thuê bao & thanh toán.
const doc = (() => { try { return JSON.parse(p.pdb.get("SELECT value FROM bill_config WHERE key = 'dpa_doc'")?.value || 'null'); } catch { return null; } })();
if (doc && p.pdb.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'platform_dpa_acceptances'")) {
  for (const [code, owner] of [['PK001', 'chu_pk'], ['PK002', 'chu_pk2']]) {
    if (p.pdb.get('SELECT 1 FROM platform_dpa_acceptances WHERE tenant_code = ? AND version = ?', code, doc.version)) continue;
    p.pdb.run('INSERT INTO platform_dpa_acceptances(tenant_code, version, doc_hash, accepted_by, accepted_by_name) VALUES (?,?,?,?,?)', code, doc.version, doc.hash, owner, 'Dữ liệu mẫu');
  }
}

p.close();

// Đợt 9: bác sĩ đọc phim đối tác mẫu (bsdoc_cdha) cần phạm vi hành nghề mới ký được. Cùng việc với scripts/seed-ct-demo.js.
require('node:child_process').execFileSync(process.execPath, ['--no-warnings', path.join(__dirname, 'seed-ct-demo.js')], { stdio: 'inherit', env: process.env });

console.log('\nTài khoản mẫu (mật khẩu chung: ' + PW + '):');
for (const [c, u, r] of out) console.log(`  ${c.padEnd(8)} ${u.padEnd(60)} ${r}`);
