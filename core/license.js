// Kiểm tra điều kiện hành nghề dùng chung (clinical, pharmacy...).
// Hợp lệ khi users.practice_license_no có giá trị VÀ (nếu module hr có bảng hr_licenses và nhân viên có bản ghi)
// có ít nhất một giấy phép status='active' chưa hết hạn. Trả { ok, reason, license_no, expires_at }.
function checkLicense(db, userId, onDate = new Date().toISOString().slice(0, 10)) {
  const u = db.get('SELECT practice_license_no FROM users WHERE id = ?', userId);
  if (!u || !u.practice_license_no) return { ok: false, reason: 'Chưa có số chứng chỉ/giấy phép hành nghề' };
  const hasHr = db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_licenses'")
    && db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_employees'");
  if (!hasHr) return { ok: true, license_no: u.practice_license_no };
  const emp = db.get('SELECT id FROM hr_employees WHERE user_id = ?', userId);
  if (!emp) return { ok: true, license_no: u.practice_license_no, note: 'Chưa có hồ sơ nhân sự để kiểm tra hạn' };
  const all = db.all('SELECT number, status, expires_at FROM hr_licenses WHERE employee_id = ?', emp.id);
  if (!all.length) return { ok: true, license_no: u.practice_license_no, note: 'Hồ sơ nhân sự chưa nhập giấy phép' };
  const valid = all.find(l => (l.status || 'active') === 'active' && (!l.expires_at || l.expires_at >= onDate));
  if (!valid) return { ok: false, reason: 'Giấy phép hành nghề đã hết hạn hoặc bị thu hồi' };
  return { ok: true, license_no: valid.number || u.practice_license_no, expires_at: valid.expires_at };
}
module.exports = { checkLicense };
