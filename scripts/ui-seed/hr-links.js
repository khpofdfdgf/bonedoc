// Dữ liệu mẫu cho kiểm tra giao diện: hồ sơ nhân viên liên kết với các tài khoản mẫu Khu vực 1 (PK001),
// để trang tự phục vụ của nhân viên (chấm công, lương, đào tạo, KPI) có dữ liệu thay vì báo "chưa liên kết hồ sơ".
// scripts/ui-check.js tự chạy mọi tệp trong scripts/ui-seed/ khi dựng máy chủ tạm. Chạy lại không tạo trùng.
const USERS = [
  ['chu_pk', 'Giám đốc'], ['admin_kv1', 'Quản trị hệ thống'], ['quanly_kv1', 'Quản lý phòng khám'], ['bacsi_kv1', 'Bác sĩ'],
  ['dieuduong_kv1', 'Điều dưỡng'], ['ktv_kv1', 'Kỹ thuật viên'], ['tieptan_kv1', 'Lễ tân'], ['duocsi_kv1', 'Dược sĩ'],
  ['thungan_kv1', 'Thu ngân'], ['ketoan_kv1', 'Kế toán'], ['nhansu_kv1', 'Nhân sự'], ['giaohang_kv1', 'Nhân viên giao hàng'],
];

module.exports = async ({ login, log }) => {
  const hr = await login('nhansu_kv1');
  let made = 0;
  for (const [i, [username, position]] of USERS.entries()) {
    let me;
    try { me = (await (await login(username)).get('/api/me')).data; } catch { continue; }
    const r = await hr.post('/api/hr/employees', {
      user_id: me.user.id, full_name: me.user.full_name, dob: `19${80 + i}-0${(i % 9) + 1}-15`, gender: i % 2 ? 'female' : 'male',
      national_id: '0010' + String(90000000 + i).padStart(8, '0'), join_date: '2025-01-02', position, branch_id: 1,
      phone: '09' + String(10000000 + i).padStart(8, '0'),
    });
    if (r.status === 200) made++;
    else if (r.status !== 409) log(`  (hr-links) ${username}: ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
  }
  log(`  (hr-links) đã tạo ${made} hồ sơ nhân viên liên kết tài khoản`);
};
