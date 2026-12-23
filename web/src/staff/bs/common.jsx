// Thành phần dùng chung của app Bác sĩ (không phải màn hình: thư mục con không tự đăng ký).
// Dữ liệu bệnh nhân chỉ nằm trong bộ nhớ của màn hình đang mở (không ghi ra máy, không ghi nhật ký).
import { useInterval, ageOf, tsMs } from '../lib.js';
import './bs.css';

// Tự làm mới khi màn hình đang hiện (tab trình duyệt ẩn thì bỏ qua).
export function useLive(fn, ms = 20000) {
  useInterval(() => { if (document.visibilityState === 'visible') fn(); }, ms);
}

const GENDER = { male: 'Nam', female: 'Nữ', other: 'Khác', m: 'Nam', f: 'Nữ', nam: 'Nam', nu: 'Nữ', 'nữ': 'Nữ' };
export const genderText = (g) => GENDER[String(g || '').toLowerCase()] || '';
export const yearOf = (dob) => (dob ? String(dob).slice(0, 4) : '');
export function ageText(dob) {
  if (!dob) return '';
  const a = ageOf(dob);
  return Number.isFinite(a) && a >= 0 ? (a < 1 ? 'dưới 1 tuổi' : `${a} tuổi`) : '';
}
// Giờ UTC của SQLite ('YYYY-MM-DD HH:MM:SS', vd. clinical_alerts.created_at) và giờ địa phương 'YYYY-MM-DDTHH:mm': xem tsMs ở staff/lib.js.
const parseTs = tsMs;
export function waitText(since) {
  const t = parseTs(since);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`;
}
export const hm = (s) => { const t = parseTs(s); return Number.isFinite(t) ? new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''; };
export const dmyHm = (s) => { const t = parseTs(s); return Number.isFinite(t) ? new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };

// Nhận diện người bệnh bằng 2 yếu tố trở lên (họ tên + năm sinh/tuổi + mã bệnh nhân), cỡ chữ lớn.
export function PatientHead({ name, dob, birthYear, gender, code, stt, room, children }) {
  const year = birthYear || yearOf(dob);
  const age = ageText(dob), g = genderText(gender);
  return (
    <div className="bs-pt" role="group" aria-label="Nhận diện người bệnh" data-role="bs-patient">
      <div className="bs-pt-name">{name || '(không rõ tên)'}</div>
      <div className="bs-pt-meta">
        <span>Sinh {year || '—'}{age ? ` · ${age}` : ''}{g ? ` · ${g}` : ''}</span>
        <span>Mã {code || '—'}</span>
        {stt != null && stt !== '' ? <span>STT {stt}</span> : null}
        {room ? <span>Phòng {room}</span> : null}
      </div>
      {children ? <div className="bs-pt-extra">{children}</div> : null}
    </div>
  );
}

export function AllergyBanner({ text }) {
  const t = String(text || '').trim();
  return t
    ? <div className="bs-allergy" role="alert" data-role="bs-allergy"><div><b>Dị ứng</b><span>{t}</span></div></div>
    : <div className="bs-allergy none" data-role="bs-allergy"><span>Chưa ghi nhận dị ứng</span></div>;
}

const VITALS = [['temp', 'Nhiệt độ', '°C'], ['pulse', 'Mạch', 'l/p'], ['bp', 'Huyết áp', 'mmHg'], ['resp', 'Nhịp thở', 'l/p'], ['spo2', 'SpO2', '%'],
  ['weight', 'Cân nặng', 'kg'], ['height', 'Chiều cao', 'cm'], ['bmi', 'BMI', ''], ['glucose', 'Đường huyết', 'mmol/L']];
export function VitalsGrid({ vitals }) {
  const v = vitals || {};
  const flags = Array.isArray(v.flags) ? v.flags : [];
  const has = (x) => x !== undefined && x !== null && x !== '';
  const cells = VITALS.map(([k, label, unit]) => {
    if (k === 'bp') return has(v.bp_sys) || has(v.bp_dia) ? { k, label, unit, val: `${v.bp_sys ?? '?'}/${v.bp_dia ?? '?'}`, abn: flags.some((f) => String(f).startsWith('bp')) || (v.bp_class && !['normal', 'optimal'].includes(v.bp_class)) } : null;
    return has(v[k]) ? { k, label, unit, val: v[k], abn: flags.includes(k) } : null;
  }).filter(Boolean);
  if (!cells.length) return <p className="pa-muted" data-role="bs-vitals-empty">Điều dưỡng chưa ghi sinh hiệu.</p>;
  return (
    <ul className="bs-vitals" data-role="bs-vitals">
      {cells.map((c) => <li key={c.k} className={c.abn ? 'abn' : undefined}><small>{c.label}</small><b>{c.val}</b>{c.unit ? <em>{c.unit}</em> : null}</li>)}
    </ul>
  );
}

// Liên kết sang bản đầy đủ (máy tính) cho việc phức tạp: khám, kê đơn, kết thúc khám, truy cập khẩn cấp.
export function FullLink({ page = 'clin_exam', children = 'Khám trên máy tính' }) {
  return <a className="pa-btn k-secondary" href={`/quan-ly#${page}`} data-role="bs-full">{children}</a>;
}
