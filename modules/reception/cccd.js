'use strict';
// Đọc chuỗi QR trên CCCD gắn chip:
//   "số CCCD|số CMND cũ|họ tên|ngày sinh ddmmyyyy|giới tính|địa chỉ thường trú|ngày cấp ddmmyyyy"
// Chỉ phân tích chuỗi (không gọi mạng, không lưu). Việc kiểm tra số CCCD (mã tỉnh, thế kỷ/giới tính) do checkId của module.
const isoDate = (s) => {
  if (!/^\d{8}$/.test(s)) return null;
  const d = +s.slice(0, 2), m = +s.slice(2, 4), y = +s.slice(4, 8);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

function parseCccdQr(text, { today, checkId, genderOf }) {
  const raw = String(text ?? '').trim();
  if (raw.length > 600) return { ok: false, errors: ['Chuỗi QR quá dài'] };
  const p = raw.split('|').map(s => s.trim());
  if (p.length < 7) return { ok: false, errors: ['Chuỗi QR CCCD cần 7 phần ngăn bằng dấu | (số CCCD|CMND cũ|họ tên|ngày sinh|giới tính|địa chỉ|ngày cấp)'] };
  const [num, oldId, name, dobRaw, genderRaw, address, issuedRaw] = p;
  const errors = [], warnings = [];
  const dob = isoDate(dobRaw), issued = isoDate(issuedRaw), gender = genderOf(genderRaw);
  if (!name) errors.push('Thiếu họ tên');
  if (!dob) errors.push('Ngày sinh không hợp lệ (ddmmyyyy)'); else if (dob > today) errors.push('Ngày sinh ở tương lai');
  if (!gender || gender === 'other') errors.push('Giới tính không nhận ra (Nam/Nữ)');
  if (!issued) errors.push('Ngày cấp không hợp lệ (ddmmyyyy)'); else if (issued > today) errors.push('Ngày cấp ở tương lai');
  if (dob && issued && issued < dob) errors.push('Ngày cấp trước ngày sinh');
  const chk = checkId('cccd', num, gender, dob);
  if (chk.err) errors.push(chk.err); else warnings.push(...chk.warnings);
  if (oldId && !/^\d{9}$|^\d{12}$/.test(oldId)) warnings.push('Số CMND cũ không đúng 9 chữ số');
  return {
    ok: !errors.length, errors, warnings,
    fields: { id_type: 'cccd', id_number: chk.number, old_id_number: oldId || null, full_name: name, dob, gender, address: address || null, id_issued_date: issued },
  };
}

module.exports = { parseCccdQr, isoDate };
