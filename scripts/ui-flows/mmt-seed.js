// Dữ liệu riêng cho kịch bản mmt.js (app Mua thuốc, đối tác doitac_nhathuoc): ghi thẳng vào CSDL của máy chủ tạm (chỉ trong thư mục --out).
//  - kho bán buôn (chi nhánh riêng + giấy phép bán buôn + GDP còn hạn), bật cổng bán buôn; quản lý + dược sĩ làm việc tại kho đó
//  - 3 thuốc đủ điều kiện niêm yết: Paracetamol (giá nhóm + chiết khấu từ 50), Amoxicillin, 1 thuốc bảo quản lạnh; mỗi thuốc có lô còn hạn
//  - hồ sơ đối tác DT-NTMA: loại mua thuốc, giấy chứng nhận còn hạn, hạn mức 5.000.000 ₫, kỳ hạn 15 ngày, nhóm giá "Nhà thuốc lẻ" giảm 10%
// Kết quả cho kịch bản: global.__mt = { mgr, ph (client API node), sql(fn), drugs, partnerId }.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const month = (n) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

module.exports = async ({ log, login }) => {
  const i = process.argv.indexOf('--out');
  if (i < 0) throw new Error('mmt-seed cần --out để tìm CSDL của máy chủ tạm');
  const file = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  if (!fs.existsSync(file)) throw new Error('không thấy ' + file);
  // Mở CSDL ngắn gọn mỗi lần dùng (máy chủ cũng ghi vào cùng tệp).
  const sql = (fn) => {
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      db.function('enc_field', (v) => v);
      return fn({ one: (s, ...a) => db.prepare(s).get(...a), run: (s, ...a) => Number(db.prepare(s).run(...a).lastInsertRowid) });
    } finally { db.close(); }
  };
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };

  const out = sql(({ one, run }) => {
    const kho = run("INSERT INTO branches(code, name) VALUES ('KBMT', 'Kho bán buôn (mẫu MT)')");
    for (const u of ['quanly_kv1', 'duocsi_kv1']) run('UPDATE users SET branch_id = ? WHERE username = ?', kho, u);
    run("UPDATE users SET practice_license_no = 'CCHN-MT-DS' WHERE username = 'duocsi_kv1'");
    const drug = (like) => one('SELECT id FROM drugs WHERE name LIKE ? AND active = 1', like + '%');
    const para = drug('Paracetamol'), amox = drug('Amoxicillin'), cold = drug('Insulin') || drug('Vắc') || one("SELECT id FROM drugs WHERE active = 1 AND control_class = 'normal' AND id NOT IN (?, ?) ORDER BY id LIMIT 1", para.id, amox.id);
    if (!para || !amox || !cold) throw new Error('danh mục thuốc mẫu thiếu thuốc cần thiết');
    for (const [d, price] of [[para.id, 1000], [amox.id, 3000], [cold.id, 50000]]) {
      run("UPDATE drugs SET registration_no = 'VD-MT-' || id, sale_price = ?, control_class = 'normal', active = 1 WHERE id = ?", price, d);
      run('INSERT INTO ph_batches(drug_id, branch_id, batch_no, expiry_date, qty_on_hand, unit_cost) VALUES (?,?,?,?,?,500)', d, kho, 'MT-L' + d, month(24), 500);
    }
    run("INSERT INTO ph_drug_ext(drug_id, kind, storage) VALUES (?, 'drug', 'Bảo quản lạnh 2-8°C') ON CONFLICT(drug_id) DO UPDATE SET storage = excluded.storage", cold.id);
    const g = run("INSERT INTO ph_price_groups(name, default_discount_pct) VALUES ('Nhà thuốc lẻ (mẫu MT)', 10)");
    run('INSERT INTO ph_volume_discounts(group_id, drug_id, min_qty, discount_pct) VALUES (NULL, ?, 50, 5)', para.id);
    const p = one("SELECT id FROM ph_partners WHERE code = 'DT-NTMA'");
    if (!p) throw new Error('thiếu đối tác mẫu DT-NTMA (doitac_nhathuoc)');
    run(`UPDATE ph_partners SET types = 'buyer', facility_type = 'retail_pharmacy', license_no = 'GCN-NTMA-1', license_expiry = ?, license_address = '12 Đường Thuốc, Quận 1',
      license_copy_ref = 'scan/gcn-ntma.pdf', credit_limit = 5000000, payment_days = 15, group_id = ?, contact = 'Chủ nhà thuốc', phone = '0901234567' WHERE id = ?`, month(24), g, p.id);
    return { kho, partnerId: p.id, drugs: { para: para.id, amox: amox.id, cold: cold.id } };
  });

  const mgr = await login('quanly_kv1'), ph = await login('duocsi_kv1');
  must(await mgr.post('/api/ph/warehouses', { branch_id: out.kho, address: '1 Kho Bán Buôn, Quận 7', license_no: 'GCN-BB-MT', license_scope: 'wholesale', license_expiry: month(24),
    gdp_no: 'GDP-MT', gdp_expiry: month(24), responsible_name: 'DS Phụ trách kho', responsible_license: 'CCHN-PT-MT' }), 'tạo kho bán buôn');
  must(await mgr.put('/api/ph/b2b/config', { enabled: true }), 'bật cổng bán buôn');
  global.__mt = { ...out, mgr, ph, sql };
  log(`  (mmt-seed) kho ${out.kho}, đối tác ${out.partnerId}, thuốc ${JSON.stringify(out.drugs)}`);
};
