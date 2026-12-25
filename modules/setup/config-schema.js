// Kiểu, giới hạn và mô tả của các khóa cấu hình chung (adm_config). Dùng chung cho máy chủ (kiểm hợp lệ)
// và giao diện (vẽ đúng ô). Khóa cũ và giá trị cũ giữ nguyên: khóa chưa khai báo ở đây được coi là chữ ngắn (tối đa 500 ký tự).
// Kiểu: text | textarea | phone | email | url | int | time | select | bool.
const PHONE_MOBILE = /^0[35789]\d{8}$/;
const PHONE_ANY = /^0(2\d{9,10}|[35789]\d{8})$/;                       // di động 10 số hoặc cố định 11-12 số (có mã vùng)
const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_MAX = 500;

const tzOk = (v) => { try { new Intl.DateTimeFormat('vi-VN', { timeZone: v }); return true; } catch { return false; } };

const FIELDS = {
  clinic_name: { type: 'text', max: 150, group: 'Thông tin phòng khám', desc: 'Tên in trên phiếu, đơn thuốc và trang web.' },
  clinic_address: { type: 'text', max: 250, group: 'Thông tin phòng khám', desc: 'Địa chỉ in trên mẫu in.' },
  clinic_phone: { type: 'phone', group: 'Thông tin phòng khám', desc: 'Số điện thoại liên hệ, ví dụ 0912345678 hoặc 02838123456.' },
  clinic_email: { type: 'email', max: 120, group: 'Thông tin phòng khám', desc: 'Email liên hệ in trên mẫu in.' },
  clinic_website: { type: 'url', max: 200, group: 'Thông tin phòng khám', desc: 'Địa chỉ web đầy đủ, bắt đầu bằng https://.' },
  clinic_open_time: { type: 'time', group: 'Thông tin phòng khám', desc: 'Giờ mở cửa chung (HH:MM). Chi nhánh có thể ghi đè.' },
  clinic_close_time: { type: 'time', group: 'Thông tin phòng khám', desc: 'Giờ đóng cửa chung (HH:MM).' },
  clinic_lunch_start: { type: 'time', group: 'Thông tin phòng khám', desc: 'Nghỉ trưa chung từ giờ này. Bộ phận có thể đặt giờ riêng ở Bảng lịch bác sĩ.' },
  clinic_lunch_end: { type: 'time', group: 'Thông tin phòng khám', desc: 'Nghỉ trưa chung đến giờ này. Để trống cả hai ô nếu không nghỉ trưa.' },
  kcb_code: { type: 'text', max: 20, pattern: /^[0-9A-Za-z]{0,20}$/, patternMessage: 'Mã chỉ gồm chữ và số, tối đa 20 ký tự', group: 'Thông tin phòng khám', desc: 'Mã cơ sở khám chữa bệnh do cơ quan bảo hiểm cấp (để trống nếu chưa có).' },
  timezone: { type: 'select', options: [['Asia/Ho_Chi_Minh', 'Việt Nam (UTC+7)'], ['Asia/Bangkok', 'Bangkok (UTC+7)'], ['UTC', 'UTC']], check: tzOk, checkMessage: 'Múi giờ không đúng (ví dụ Asia/Ho_Chi_Minh)', group: 'Định dạng', desc: 'Múi giờ dùng cho báo cáo.' },
  currency: { type: 'select', options: [['VND', 'Đồng Việt Nam (VND)'], ['USD', 'Đô la Mỹ (USD)']], pattern: /^[A-Z]{3}$/, patternMessage: 'Mã tiền tệ gồm 3 chữ in hoa (VND)', group: 'Định dạng', desc: 'Đơn vị tiền hiển thị.' },
  rounding: { type: 'text', max: 60, group: 'Định dạng', desc: 'Quy tắc làm tròn tiền, ghi ngắn gọn.' },
  lock_period_days: { type: 'int', min: 0, maxN: 3650, unit: 'ngày', group: 'Kế toán', desc: 'Sau số ngày này, chứng từ không sửa được nữa. 0 là không khóa.' },
  print_header: { type: 'textarea', max: 500, group: 'Mẫu in', desc: 'Đầu trang mẫu in. Dùng được {clinic_name} {clinic_address} {clinic_phone} {clinic_email} {kcb_code} {branch_name} {date}.' },
  print_footer: { type: 'textarea', max: 500, group: 'Mẫu in', desc: 'Chân trang mẫu in, dùng được các thẻ như đầu trang.' },
  alert_email: { type: 'email', max: 120, group: 'Cảnh báo và sao lưu', desc: 'Nơi nhận cảnh báo khi sao lưu lỗi hoặc quá hạn.' },
  alert_zalo_phone: { type: 'phone', mobile: true, group: 'Cảnh báo và sao lưu', desc: 'Số di động Zalo nhận cảnh báo, ví dụ 0912345678.' },
  backup_rpo_hours: { type: 'int', min: 1, maxN: 720, unit: 'giờ', group: 'Cảnh báo và sao lưu', desc: 'Chấp nhận mất tối đa bao nhiêu giờ dữ liệu (khoảng cách giữa hai bản sao lưu).' },
  backup_rto_hours: { type: 'int', min: 1, maxN: 720, unit: 'giờ', group: 'Cảnh báo và sao lưu', desc: 'Khôi phục xong trong tối đa bao nhiêu giờ.' },
  expiry_warn_days: { type: 'int', min: 1, maxN: 730, unit: 'ngày', group: 'Kho thuốc', desc: 'Cảnh báo lô thuốc còn dưới số ngày này là hết hạn.' },
};

const err = (message) => Object.assign(new Error(message), { isConfigError: true });
const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();

// Mô tả của một khóa (khóa lạ: chữ ngắn).
function meta(key, label) {
  const f = FIELDS[key] || {};
  return { key, label: label || key, type: f.type || 'text', max: f.max || DEFAULT_MAX, min: f.min, maxN: f.maxN, unit: f.unit, mobile: !!f.mobile,
    options: f.options, group: f.group || 'Khác', desc: f.desc || '' };
}

// Mô tả mọi khóa cho giao diện (không gồm hàm / biểu thức chính quy).
const describe = (keys) => Object.fromEntries(Object.entries(keys).map(([k, label]) => [k, meta(k, label)]));

// Kiểm và chuẩn hóa MỘT giá trị. Trả chuỗi để lưu ('' = xóa). Lỗi: ném Error có isConfigError, lời tiếng Việt.
function validate(key, raw, labelOf = key) {
  const f = FIELDS[key] || { type: 'text' };
  const name = String(labelOf);
  if (raw !== null && raw !== undefined && typeof raw === 'object') throw err(`${name}: giá trị không hợp lệ`);
  if (f.type === 'bool') {
    if (raw === '' || raw == null) return '';
    if ([true, 1, '1', 'true', 'on'].includes(raw)) return '1';
    if ([false, 0, '0', 'false', 'off'].includes(raw)) return '0';
    throw err(`${name}: chỉ nhận bật hoặc tắt`);
  }
  const s = f.type === 'textarea' ? String(raw ?? '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim() : clean(raw);
  if (s === '') return '';
  const max = f.max || DEFAULT_MAX;
  if (s.length > max) throw err(`${name}: quá dài (tối đa ${max} ký tự)`);
  switch (f.type) {
    case 'phone': {
      let p = s.replace(/[\s.\-()]/g, '');
      if (p.startsWith('+84')) p = '0' + p.slice(3); else if (/^84\d{9,10}$/.test(p)) p = '0' + p.slice(2);
      if (!(f.mobile ? PHONE_MOBILE : PHONE_ANY).test(p)) throw err(`${name}: số điện thoại không đúng${f.mobile ? ' (cần số di động 10 số, ví dụ 0912345678)' : ' (ví dụ 0912345678 hoặc 02838123456)'}`);
      return p;
    }
    case 'email':
      if (!EMAIL_RE.test(s)) throw err(`${name}: email không đúng (ví dụ ten@phongkham.vn)`);
      return s;
    case 'url': {
      let u; try { u = new URL(s); } catch { throw err(`${name}: địa chỉ web không đúng (ví dụ https://phongkham.vn)`); }
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw err(`${name}: chỉ nhận địa chỉ http:// hoặc https:// không kèm tên đăng nhập`);
      return s;
    }
    case 'int': {
      if (!/^-?\d{1,9}$/.test(s)) throw err(`${name}: phải là số nguyên`);
      const n = Number(s);
      if (f.min != null && n < f.min) throw err(`${name}: nhỏ nhất là ${f.min}`);
      if (f.maxN != null && n > f.maxN) throw err(`${name}: lớn nhất là ${f.maxN}`);
      return String(n);
    }
    case 'time':
      if (!TIME_RE.test(s)) throw err(`${name}: giờ phải có dạng HH:MM (ví dụ 07:30)`);
      return s;
    case 'select':
      if (f.options && !f.options.some(([v]) => v === s) && !f.check) throw err(`${name}: giá trị không nằm trong danh sách`);
      break;
    default: break;
  }
  if (f.pattern && !f.pattern.test(s)) throw err(`${name}: ${f.patternMessage || 'định dạng không đúng'}`);
  if (f.check && !f.check(s)) throw err(`${name}: ${f.checkMessage || 'giá trị không đúng'}`);
  return s;
}

// Kiểm chéo giữa các khóa sau khi từng khóa đã hợp lệ. get(key) trả giá trị hiệu lực sau khi lưu. Trả { field, message } hoặc null.
function crossCheck(get) {
  const o = get('clinic_open_time'), c = get('clinic_close_time');
  if (o && c && c <= o) return { field: 'clinic_close_time', message: 'Giờ đóng cửa: phải sau giờ mở cửa' };
  const ls = get('clinic_lunch_start'), le = get('clinic_lunch_end');
  if ((ls && !le) || (!ls && le)) return { field: 'clinic_lunch_start', message: 'Nghỉ trưa: cần đủ giờ bắt đầu và kết thúc (hoặc để trống cả hai)' };
  if (ls && le && le <= ls) return { field: 'clinic_lunch_end', message: 'Giờ kết thúc nghỉ trưa phải sau giờ bắt đầu' };
  return null;
}

module.exports = { FIELDS, DEFAULT_MAX, meta, describe, validate, crossCheck };
