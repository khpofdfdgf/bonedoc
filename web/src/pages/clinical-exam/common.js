// Hằng số và hàm dùng chung của màn hình khám bệnh (clin_exam).
import { useEffect, useRef } from 'react';

export const A = '/api/clinical';
export const DISP = { '': '— chọn —', discharge: 'Cho về', followup: 'Hẹn tái khám', refer: 'Chuyển tuyến', admit: 'Nhập viện' };
export const GENDER = { male: 'Nam', female: 'Nữ', other: 'Khác', M: 'Nam', F: 'Nữ' };
export const VITALS = [['temp', 'Nhiệt độ (°C)'], ['pulse', 'Mạch (lần/phút)'], ['bp_sys', 'HA tâm thu (mmHg)'], ['bp_dia', 'HA tâm trương (mmHg)'], ['resp', 'Nhịp thở (lần/phút)'],
  ['spo2', 'SpO₂ (%)'], ['weight', 'Cân nặng (kg)'], ['height', 'Chiều cao (cm)'], ['glucose', 'Đường huyết (mmol/L)']];
export const BP_CLASS = { normal: 'bình thường', elevated: 'cao nhẹ', high: 'tăng huyết áp', crisis: 'cơn tăng HA' };
export const VITAL_FLAG = { temp: 'sốt/hạ nhiệt', spo2: 'SpO₂ thấp', pulse: 'mạch bất thường', bp: 'HA cao' };

// v: số hoặc chuỗi số; trống = không bất thường
export const vitalBad = (k, v) => {
  if (v === '' || v == null) return false;
  const n = Number(v);
  return ({ temp: n >= 37.5 || n < 35.5, pulse: n > 100 || n < 50, bp_sys: n >= 140, bp_dia: n >= 90, spo2: n < 94 }[k]) || false;
};
export const ageText = (m) => (m == null ? '' : m < 36 ? `${m} tháng` : `${Math.floor(m / 12)} tuổi`);
export const numOrNull = (s) => (s === '' || s == null ? null : Number(s));
export const bmiOf = (w, h) => (Number(w) > 0 && Number(h) > 0 ? Math.round(Number(w) / ((Number(h) / 100) ** 2) * 10) / 10 : null);

// Giá trị trễ cho hộp tìm kiếm; gọi fn(q) khi q đổi (q rỗng -> fn('')).
export function useSearch(q, fn, ms = 250) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const t = setTimeout(() => ref.current(q), ms);
    return () => clearTimeout(t);
  }, [q, ms]);
}

// ---- Dòng thuốc trong đơn ----
export const rxRowOf = (d, extra = {}) => ({
  drug_id: d.id ?? d.drug_id, name: d.name ?? d.drug_name, ai: d.active_ingredient, strength: d.strength, unit: d.unit, stock: d.stock ?? null,
  inactive: !!d.inactive, out_of_stock: !!d.out_of_stock, per_dose: '', times_per_day: '', days: '', route: d.route || 'uống', instructions: '', mg_per_kg: '', ...extra,
});
export const rxItem = (r) => ({
  drug_id: r.drug_id, per_dose: r.per_dose === '' ? undefined : Number(r.per_dose), times_per_day: Number(r.times_per_day), days: Number(r.days), route: r.route || undefined,
  instructions: r.instructions || undefined, mg_per_kg: r.per_dose === '' && r.mg_per_kg !== '' ? Number(r.mg_per_kg) : undefined,
});
export const rxReady = (r) => r.drug_id && !r.inactive && (r.per_dose !== '' || r.mg_per_kg !== '') && Number(r.times_per_day) > 0 && Number(r.days) > 0;
export const rxQty = (r) => (r.per_dose !== '' && r.times_per_day && r.days ? Math.ceil(Number(r.per_dose) * Number(r.times_per_day) * Number(r.days)) : '');

export const draftKey = (id) => `clin.draft.${id}`;
