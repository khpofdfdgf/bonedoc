#!/usr/bin/env node
// Dữ liệu MẪU nhóm CT (Đợt 9): khai báo phạm vi hành nghề (loại ca được đọc/ký) cho bác sĩ đọc phim đối tác mẫu bsdoc_cdha.
//   node scripts/seed-ct-demo.js        (chạy SAU seed-platform-demo.js; chạy được khi máy chủ đang chạy hoặc đã dừng; chạy lại không tạo trùng)
// Không có phạm vi thì bác sĩ đọc phim đối tác không ký được (Đợt 9). Ngoài môi trường thử, quản trị nhập ở API PUT /api/imaging/reader-scopes/:id.
const path = require('node:path');
if (process.env.NODE_ENV === 'production') { console.error('Không tạo dữ liệu mẫu khi NODE_ENV=production'); process.exit(1); }
const { createPlatform } = require('../core/platform');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const p = createPlatform({ dataDir, log: () => {} });
p.tenants.withTenantDb('PK001', (db) => {
  db.exec(`CREATE TABLE IF NOT EXISTS img_reader_scopes(
    user_id INTEGER PRIMARY KEY REFERENCES users(id), modalities TEXT NOT NULL, note TEXT, updated_by INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
  const u = db.get("SELECT id FROM users WHERE username = 'bsdoc_cdha'");
  if (!u) { console.log('Chưa có bsdoc_cdha: chạy scripts/seed-platform-demo.js trước'); return; }
  db.run("INSERT OR IGNORE INTO img_reader_scopes(user_id, modalities, note) VALUES (?, 'CT,MR,XR,US,MG', 'Mẫu: CCHN chẩn đoán hình ảnh')", u.id);
  console.log('Đã khai báo phạm vi CT, MRI, X-quang, siêu âm, nhũ ảnh cho bsdoc_cdha');
});