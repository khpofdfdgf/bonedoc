// Danh sách việc "Thiết lập phòng khám" và cách tính trạng thái từ dữ liệu thật (chỉ đọc, kiểm bảng có tồn tại trước).
// Trạng thái: done (xong) | todo (chưa làm) | vendor (cần nhà cung cấp / cơ quan bên ngoài, phần mềm chưa làm thay được).
// roles / perm: ai mở được trang đích (giống khai báo menu của module; test tests/setup.test.js so với menu thật để không lệch).
// feature: tính năng của gói thuê bao (việc ẩn nếu gói không có).

const GROUPS = [
  ['basic', 'Thông tin cơ bản'], ['people', 'Tài khoản và ca làm việc'], ['catalog', 'Dịch vụ, thuốc và giá'],
  ['patient', 'Người bệnh'], ['safety', 'An toàn dữ liệu'], ['external', 'Kết nối bên ngoài'],
];

const has = (db, name) => !!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name);
const count = (db, table, where = '1 = 1', ...args) => (has(db, table) ? db.get(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`, ...args).n : 0);
const cfg = (db, key) => (has(db, 'adm_config') ? String(db.get('SELECT value FROM adm_config WHERE key = ?', key)?.value ?? '').trim() : '');
const setting = (db, key) => (has(db, 'settings') ? db.get('SELECT value FROM settings WHERE key = ?', key)?.value ?? null : null);
const done = (detail) => ({ status: 'done', detail });
const todo = (detail) => ({ status: 'todo', detail });
const vendor = (detail) => ({ status: 'vendor', detail });
const missing = (pairs) => pairs.filter(([, v]) => !v).map(([n]) => n);

const TASKS = [
  { key: 'clinic_info', group: 'basic', title: 'Thông tin phòng khám', menu: 'adm_settings', roles: ['owner'], tab: 'cfg',
    desc: 'Tên, địa chỉ, điện thoại và email in trên phiếu, đơn thuốc và trang web.',
    check: ({ db }) => {
      const m = missing([['tên', cfg(db, 'clinic_name')], ['địa chỉ', cfg(db, 'clinic_address')], ['điện thoại', cfg(db, 'clinic_phone')]]);
      return m.length ? todo(`Còn thiếu: ${m.join(', ')}.`) : done('Đã có tên, địa chỉ và điện thoại.');
    } },
  { key: 'branches', group: 'basic', title: 'Chi nhánh', menu: 'adm_branches', roles: ['admin', 'manager'],
    desc: 'Mỗi chi nhánh đang hoạt động cần có địa chỉ và điện thoại.',
    check: ({ db }) => {
      const n = count(db, 'branches', 'active = 1');
      const ok = count(db, 'branches', "active = 1 AND TRIM(COALESCE(address, '')) <> '' AND TRIM(COALESCE(phone, '')) <> ''");
      if (!n) return todo('Chưa có chi nhánh nào đang hoạt động.');
      return ok === n ? done(`${n} chi nhánh đủ địa chỉ và điện thoại.`) : todo(`${ok}/${n} chi nhánh đủ địa chỉ và điện thoại.`);
    } },
  { key: 'hours', group: 'basic', title: 'Giờ mở cửa', menu: 'adm_settings', roles: ['owner'], tab: 'cfg',
    desc: 'Giờ mở cửa và đóng cửa chung của phòng khám.',
    check: ({ db }) => {
      const o = cfg(db, 'clinic_open_time'), c = cfg(db, 'clinic_close_time');
      return o && c ? done(`Mở ${o}, đóng ${c}.`) : todo('Chưa đặt giờ mở cửa và đóng cửa.');
    } },
  { key: 'print', group: 'basic', title: 'Mẫu in', menu: 'adm_settings', roles: ['owner'], tab: 'cfg',
    desc: 'Đầu trang và chân trang trên phiếu thu, đơn thuốc, giấy tờ in.',
    check: ({ db }) => {
      const m = missing([['đầu trang', cfg(db, 'print_header')], ['chân trang', cfg(db, 'print_footer')]]);
      return m.length ? todo(`Còn thiếu: ${m.join(', ')}.`) : done('Đã có đầu trang và chân trang.');
    } },
  { key: 'staff', group: 'people', title: 'Tài khoản nhân viên', menu: 'adm_users', roles: ['admin'],
    desc: 'Tạo tài khoản cho bác sĩ, tiếp tân, thu ngân... và gán vai trò.',
    check: ({ db }) => {
      const n = count(db, 'users', "active = 1 AND kind = 'staff'");
      return n ? done(`${n} tài khoản nhân viên đang dùng.`) : todo('Chưa có tài khoản nhân viên nào ngoài chủ phòng khám.');
    } },
  { key: 'owner_2fa', group: 'safety', title: 'Xác thực 2 lớp (2FA) cho chủ phòng khám', menu: 'adm_security', roles: ['admin'],
    desc: 'Chủ phòng khám bật 2FA ở nút tài khoản trên thanh trên cùng.',
    check: ({ db }) => {
      const total = count(db, 'users', "active = 1 AND kind = 'owner'");
      const on = count(db, 'users', "active = 1 AND kind = 'owner' AND totp_enabled = 1");
      if (!total) return todo('Chưa có tài khoản chủ phòng khám.');
      return on === total ? done('Chủ phòng khám đã bật 2FA.') : todo('Chủ phòng khám chưa bật 2FA.');
    } },
  { key: 'services', group: 'catalog', title: 'Bảng giá dịch vụ', menu: 'fin_services', roles: ['accountant', 'manager', 'cashier'],
    desc: 'Danh sách dịch vụ khám, xét nghiệm, thủ thuật và giá.',
    check: ({ db }) => {
      const n = count(db, 'services', 'active = 1 AND price > 0');
      return n ? done(`${n} dịch vụ có giá.`) : todo('Chưa có dịch vụ nào có giá.');
    } },
  { key: 'drugs', group: 'catalog', title: 'Danh mục thuốc', menu: 'ph_drugs', roles: ['pharmacist', 'manager', 'doctor'],
    desc: 'Danh mục thuốc, đơn vị tính và giá bán.',
    check: ({ db }) => {
      const n = count(db, 'drugs', 'active = 1');
      return n ? done(`${n} thuốc đang dùng.`) : todo('Chưa có thuốc nào trong danh mục.');
    } },
  { key: 'stock', group: 'catalog', title: 'Tồn đầu kho thuốc', menu: 'ph_stock', roles: ['pharmacist', 'manager', 'accountant'],
    desc: 'Nhập kho các lô thuốc đang có (số lô, hạn dùng, số lượng) để bán và kê đơn.',
    check: ({ db }) => {
      const n = count(db, 'ph_batches', 'qty_on_hand > 0');
      return n ? done(`${n} lô thuốc còn tồn.`) : todo('Chưa có lô thuốc nào còn tồn.');
    } },
  { key: 'rooms', group: 'patient', title: 'Phòng khám và hàng chờ', menu: 'queue_rooms', roles: ['manager'],
    desc: 'Khai báo phòng khám, quầy, thiết bị để cấp số thứ tự.',
    check: ({ db }) => {
      const n = count(db, 'reception_rooms', 'active = 1');
      return n ? done(`${n} phòng đang dùng.`) : todo('Chưa có phòng nào.');
    } },
  { key: 'notify', group: 'patient', title: 'Kênh thông báo cho người bệnh', menu: 'followups', roles: ['receptionist', 'nurse', 'manager', 'doctor'],
    desc: 'Chọn gửi nhắc lịch qua app trước rồi SMS, chỉ app hoặc chỉ SMS (nút Kênh thông báo ở trang Tái khám).',
    check: ({ db }) => {
      const v = setting(db, 'reception.patient_channel');
      return v ? done('Đã chọn kênh thông báo.') : todo('Đang dùng mặc định (app trước, SMS sau). Chọn lại để xác nhận.');
    } },
  { key: 'website', group: 'patient', title: 'Trang web phòng khám', menu: 'site_editor', perm: 'site.manage',
    desc: 'Soạn và xuất bản trang giới thiệu, dịch vụ, người hành nghề.',
    check: ({ db }) => (count(db, 'site_content', "status = 'published'") ? done('Trang web đã xuất bản.') : todo('Chưa xuất bản trang web.')) },
  { key: 'app_qr', group: 'patient', title: 'Mã QR nhận hồ sơ trên app người bệnh', menu: 'pa_settings', roles: ['admin', 'manager'], feature: 'patient_app',
    desc: 'In mã QR nhận hồ sơ trên phiếu và đơn thuốc để người bệnh liên kết app.',
    check: ({ db }) => {
      const n = count(db, 'pa_claim_tokens');
      return n ? done(`Đã tạo ${n} mã nhận hồ sơ.`) : todo('Chưa có mã nhận hồ sơ nào được tạo.');
    } },
  { key: 'backup', group: 'safety', title: 'Sao lưu dữ liệu', menu: 'adm_backup', roles: ['owner'],
    desc: 'Tạo bản sao lưu mã hóa và chép sang ổ hoặc máy khác.',
    check: ({ db }) => {
      const last = has(db, 'adm_backups') ? db.get('SELECT created_at FROM adm_backups ORDER BY id DESC LIMIT 1')?.created_at : null;
      return last ? done(`Bản gần nhất: ${String(last).slice(0, 16).replace('T', ' ')}.`) : todo('Chưa có bản sao lưu nào.');
    } },
  { key: 'dpo', group: 'safety', title: 'Người phụ trách bảo vệ dữ liệu cá nhân', menu: 'adm_privacy', roles: ['admin', 'manager', 'receptionist'],
    desc: 'Ghi người phụ trách bảo vệ dữ liệu cá nhân (tab "DPIA, phụ trách, chuyển dữ liệu").',
    check: ({ db }) => (count(db, 'adm_dpo') ? done('Đã ghi người phụ trách.') : todo('Chưa ghi người phụ trách.')) },
  { key: 'einvoice', group: 'external', title: 'Hóa đơn điện tử', menu: 'fin_invoices', roles: ['cashier', 'accountant', 'manager'], feature: 'einvoice',
    desc: 'Phát hành hóa đơn điện tử thật cần hợp đồng với nhà cung cấp hóa đơn và đăng ký với cơ quan thuế.',
    check: () => vendor('Đang ở chế độ mô phỏng. Cần nhà cung cấp hóa đơn điện tử (chưa kết nối).') },
  { key: 'bhyt', group: 'external', title: 'Bảo hiểm y tế (cổng giám định)', menu: 'fin_claims', roles: ['accountant', 'manager'],
    desc: 'Gửi hồ sơ lên cổng BHXH cần mã cơ sở khám chữa bệnh, tài khoản cổng và chứng thư số.',
    check: ({ db }) => {
      const kcb = cfg(db, 'kcb_code');
      if (cfg(db, 'bhyt_mode') === 'live') return done('Đã bật cổng thật.');
      return vendor(kcb ? 'Đã có mã cơ sở KCB. Cần tài khoản cổng giám định và chứng thư số của cơ quan BHXH.' : 'Chưa có mã cơ sở KCB. Cần đăng ký với cơ quan BHXH.');
    } },
  { key: 'sms', group: 'external', title: 'SMS thật', menu: null, roles: ['admin'],
    desc: 'Gửi SMS thật cần nhà cung cấp SMS và đăng ký tên thương hiệu. Quản trị hệ thống cài đặt, phòng khám không tự làm được.',
    check: ({ platform }) => (platform?.services?.sms?.live?.() ? done('Cổng SMS đang gửi thật.') : vendor('Đang mô phỏng. Cần nhà cung cấp SMS (quản trị hệ thống cài đặt).')) },
  { key: 'email', group: 'external', title: 'Email thật', menu: null, roles: ['admin'],
    desc: 'Gửi email thật cần máy chủ thư SMTP hoặc dịch vụ gửi thư. Quản trị hệ thống cài đặt.',
    check: ({ platform }) => (platform?.services?.email?.live?.() ? done('Cổng email đang gửi thật.') : vendor('Đang mô phỏng. Cần tài khoản SMTP hoặc dịch vụ gửi thư (quản trị hệ thống cài đặt).')) },
  { key: 'zalo', group: 'external', title: 'Zalo OA', menu: 'zalo_bot', roles: ['manager', 'receptionist'], feature: 'patient_app',
    desc: 'Chatbot Zalo thật cần tài khoản Zalo Official Account đã duyệt và mẫu tin được duyệt.',
    check: ({ db }) => {
      const live = has(db, 'zb_settings') && db.get("SELECT value FROM zb_settings WHERE key = 'mode'")?.value === 'live';
      return live ? done('Chatbot Zalo đang chạy thật.') : vendor('Đang mô phỏng. Cần Zalo Official Account và mẫu tin được duyệt.');
    } },
];

// Ai thấy việc nào: có quyền mở trang đích (theo khai báo menu) và gói có tính năng đó.
const visibleTo = (t, user, hasFeature) => {
  if (t.feature && !hasFeature(t.feature)) return false;
  const list = t.perm ? ['perm:' + t.perm] : t.roles;
  return !list || user.allowed(list);
};

const publicTask = (t, r, hidden) => ({ key: t.key, group: t.group, title: t.title, desc: t.desc, menu: t.menu, tab: t.tab ?? null,
  status: r.status, detail: r.detail, hidden });

// Tính mọi việc người xem thấy. env: { db, platform, user, hasFeature }.
function compute(env) {
  let hiddenKeys = [];
  try { hiddenKeys = JSON.parse(setting(env.db, 'setup.hidden') || '[]').filter((k) => typeof k === 'string'); } catch { hiddenKeys = []; }
  const tasks = [];
  for (const t of TASKS) {
    if (!visibleTo(t, env.user, env.hasFeature)) continue;
    let r;
    try { r = t.check(env); } catch { r = todo('Chưa kiểm tra được.'); }
    tasks.push(publicTask(t, r, hiddenKeys.includes(t.key)));
  }
  const shown = tasks.filter((t) => !t.hidden);
  const summary = { total: shown.length, done: shown.filter((t) => t.status === 'done').length, todo: shown.filter((t) => t.status === 'todo').length,
    vendor: shown.filter((t) => t.status === 'vendor').length, hidden: tasks.length - shown.length };
  summary.open = summary.todo;
  return { tasks, summary };
}

module.exports = { GROUPS, TASKS, compute, visibleTo, has };
