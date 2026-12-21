// Kiểm tra khoảng sinh hiệu trên máy: SAO ĐÚNG ngưỡng của máy chủ (modules/clinical.js: checkVitals, derive).
// Máy chủ là nguồn sự thật; tests/m-dd.test.js so sánh hàm này với máy chủ (đổi ngưỡng ở máy chủ thì kiểm thử báo lệch).
// Khi mất mạng, hàm này cho phép hỏi xác nhận ngay trên máy trước khi xếp hàng gửi (hộp thư đi).

// [thấp, cao, đơn vị] — ngoài khoảng này máy chủ trả needs_confirmation (phải xác nhận mới lưu)
export const RANGES = {
  temp: [30, 45, '°C'], pulse: [20, 250, 'lần/phút'], bp_sys: [50, 300, 'mmHg'], bp_dia: [20, 200, 'mmHg'], resp: [5, 80, 'lần/phút'],
  spo2: [50, 100, '%'], weight: [0.3, 500, 'kg'], height: [20, 250, 'cm'], waist: [20, 250, 'cm'], glucose: [0.5, 60, 'mmol/L'],
};
export const KEYS = Object.keys(RANGES);

// Nhãn tiếng Việt của từng chỉ số
export const LABELS = {
  temp: 'Nhiệt độ', pulse: 'Mạch', bp_sys: 'Huyết áp tâm thu', bp_dia: 'Huyết áp tâm trương', resp: 'Nhịp thở',
  spo2: 'SpO2', weight: 'Cân nặng', height: 'Chiều cao', waist: 'Vòng eo', glucose: 'Đường huyết',
};

// Giống hệt checkVitals của máy chủ: trả mảng chuỗi lỗi (rỗng = hợp lý). v: { temp: 36.8, ... } (số hoặc null)
export function checkVitals(v) {
  const issues = [];
  for (const [k, [lo, hi, u]] of Object.entries(RANGES)) {
    if (v[k] == null) continue;
    if (typeof v[k] !== 'number' || !isFinite(v[k])) issues.push(`${k}: không phải số`);
    else if (v[k] < lo || v[k] > hi) issues.push(`${k}=${v[k]} ngoài khoảng hợp lý ${lo}-${hi} ${u}`);
  }
  if (v.bp_sys != null && v.bp_dia != null && v.bp_dia >= v.bp_sys) issues.push('huyết áp tâm trương không thể ≥ tâm thu');
  return issues;
}

// Chữ dễ đọc cho điều dưỡng từ chuỗi lỗi của máy chủ/ hàm trên: "temp=50 ngoài khoảng hợp lý 30-45 °C" -> "Nhiệt độ 50: ngoài khoảng 30-45 °C"
export function issueText(s) {
  let m = /^(\w+)=(\S+) ngoài khoảng hợp lý (\S+) (.*)$/.exec(String(s));
  if (m && LABELS[m[1]]) return `${LABELS[m[1]]} ${m[2]}: ngoài khoảng ${m[3]} ${m[4]}`;
  m = /^(\w+): không phải số$/.exec(String(s));
  if (m && LABELS[m[1]]) return `${LABELS[m[1]]}: không phải số`;
  return String(s).replace(/^./, (c) => c.toUpperCase());
}

// Giống derive của máy chủ (BMI, phân loại huyết áp, cờ bất thường nhẹ). Chỉ để HIỂN THỊ; máy chủ tính lại khi lưu.
export function derive(v) {
  const o = { ...v };
  if (o.weight > 0 && o.height > 0) o.bmi = Math.round(o.weight / ((o.height / 100) ** 2) * 10) / 10;
  if (o.bp_sys != null && o.bp_dia != null) {
    o.bp_class = (o.bp_sys >= 180 || o.bp_dia >= 120) ? 'crisis' : (o.bp_sys >= 140 || o.bp_dia >= 90) ? 'high' : (o.bp_sys >= 120 || o.bp_dia >= 80) ? 'elevated' : 'normal';
  }
  const flags = [];
  if (o.temp != null && (o.temp >= 37.5 || o.temp < 35.5)) flags.push('temp');
  if (o.spo2 != null && o.spo2 < 94) flags.push('spo2');
  if (o.pulse != null && (o.pulse > 100 || o.pulse < 50)) flags.push('pulse');
  if (o.bp_class === 'high' || o.bp_class === 'crisis') flags.push('bp');
  o.flags = flags;
  return o;
}

// Đổi chữ người dùng gõ ("36,8" hoặc "36.8") thành số; rỗng -> null; không phải số -> NaN (checkVitals báo "không phải số").
export function parseNum(s) {
  const t = String(s ?? '').trim().replace(',', '.');
  if (t === '') return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

// Từ các ô nhập (chuỗi) sang { key: số|null }, chỉ lấy khóa hợp lệ.
export function fromForm(form) {
  const o = {};
  for (const k of KEYS) { const n = parseNum(form[k]); if (n !== null) o[k] = n; }
  return o;
}
