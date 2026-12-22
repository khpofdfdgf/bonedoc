// Bảng của module Trang web phòng khám (tiền tố site_).
//   site_content   một dòng (id = 1): bản nháp và bản đã xuất bản, kèm số phiên bản, người sửa, giờ sửa
//   site_versions  mỗi lần xuất bản giữ một bản (chỉ thêm), để xem lại ai đăng gì, khi nào
//   site_media     ảnh (logo, ảnh bìa, ảnh người hành nghề, ảnh khác): PNG/JPEG/WebP, <= 1 MB
function migrate(db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS site_content(
    id INTEGER PRIMARY KEY CHECK (id = 1),
    draft TEXT NOT NULL, draft_version INTEGER NOT NULL DEFAULT 0, draft_by INTEGER, draft_by_name TEXT, draft_at TEXT,
    published TEXT, published_version INTEGER NOT NULL DEFAULT 0, published_by INTEGER, published_by_name TEXT, published_at TEXT,
    status TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('none','published','unpublished')));
  CREATE TABLE IF NOT EXISTS site_versions(
    id INTEGER PRIMARY KEY, version INTEGER NOT NULL, content TEXT NOT NULL, by_user INTEGER, by_name TEXT, at TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS site_versions_no_update BEFORE UPDATE ON site_versions BEGIN SELECT RAISE(ABORT, 'site_versions is append-only'); END;
  CREATE TABLE IF NOT EXISTS site_media(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('logo','cover','photo','other')),
    name TEXT, alt TEXT, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_by INTEGER, created_at TEXT NOT NULL);
  `);
}
module.exports = { migrate };
