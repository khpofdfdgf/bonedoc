import { paths, DEFAULT } from './icons.js';

const has = (n) => Object.prototype.hasOwnProperty.call(paths, n);

// <Icon name="user" size={18} />  Tên lạ -> icon mặc định. Màu theo chữ (currentColor).
export function Icon({ name, size = 18, className = '', title }) {
  const d = has(name) ? paths[name] : paths[DEFAULT] || '';
  const s = Math.max(8, Math.min(96, Number(size) || 18));
  return (
    <svg
      className={'ic' + (className ? ' ' + className : '')}
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
      aria-label={title}
      focusable="false"
      // Chuỗi SVG cố định trong icons.js (không phải dữ liệu người dùng)
      dangerouslySetInnerHTML={{ __html: d }}
    />
  );
}

export const iconExists = has;

// Logo phòng khám (chữ thập trắng trên nền màu thương hiệu)
export function Logo({ size = 40 }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect width="48" height="48" rx="12" fill="var(--brand)" />
      <path d="M20 10h8v10h10v8H28v10h-8V28H10v-8h10z" fill="#fff" />
    </svg>
  );
}
