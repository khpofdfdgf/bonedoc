// Thành phần cơ bản, dùng đúng lớp CSS của styles/base.css (giống giao diện cũ).
import { Icon } from './Icon.jsx';
import { cx, money } from '../lib/format.js';

// <Button variant="pri" icon="save" type="submit" busy={saving}>Lưu</Button>
// variant: 'pri' | 'danger' | 'ghost' | undefined. iconOnly: nút vuông chỉ có icon (bắt buộc title).
export function Button({ variant, icon, iconSize = 16, iconOnly, busy, block, className, type = 'button', children, disabled, title, ...rest }) {
  return (
    <button
      type={type}
      className={cx(variant, iconOnly && 'btn-icon', block && 'block', className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      title={title}
      aria-label={iconOnly ? title : rest['aria-label']}
      {...rest}
    >
      {icon && <Icon name={busy ? 'refresh' : icon} size={iconSize} />}
      {!iconOnly && children}
    </button>
  );
}

// Thẻ nội dung. title/icon/actions tạo dòng tiêu đề.
export function Card({ title, icon, actions, className, children, ...rest }) {
  return (
    <div className={cx('card', className)} {...rest}>
      {(title || actions) && (
        <div className="toolbar">
          {title && <h3 className="grow inline" style={{ margin: 0 }}>{icon && <Icon name={icon} />}{title}</h3>}
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

export const Toolbar = ({ className, children, ...rest }) => <div className={cx('toolbar', className)} {...rest}>{children}</div>;
export const Row = ({ className, children, ...rest }) => <div className={cx('row', className)} {...rest}>{children}</div>;
export const FormGrid = ({ className, children, ...rest }) => <div className={cx('form-grid', className)} {...rest}>{children}</div>;
export const Muted = ({ children, className, ...rest }) => <p className={cx('muted', className)} {...rest}>{children}</p>;

// Ô nhập có nhãn: <Field label="Họ tên"><input name="full_name" required /></Field>
// Đặt trong <Row>, <FormGrid> hoặc <Toolbar> để có bố cục đúng.
export function Field({ label, hint, error, className, children, ...rest }) {
  return (
    <label className={className} {...rest}>
      {label}
      {children}
      {hint && <span className="muted">{hint}</span>}
      {error && <span className="field-err">{error}</span>}
    </label>
  );
}

// <Select name="role" options={[['doctor', 'Bác sĩ'], ...]} placeholder="Tất cả" />
// options: [[value, label]] | [{ value, label }] | ['a', 'b'] | { value: label }
export function Select({ options = [], placeholder, ...rest }) {
  const list = Array.isArray(options)
    ? options.map((o) => (Array.isArray(o) ? o : typeof o === 'object' && o !== null ? [o.value ?? o.id, o.label ?? o.name] : [o, o]))
    : Object.entries(options);
  return (
    <select {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {list.map(([v, l]) => <option key={String(v)} value={v}>{l}</option>)}
    </select>
  );
}

// Nhãn trạng thái: <Tag tone="ok">Đã duyệt</Tag>  tone: ok | warn | bad
export const Tag = ({ tone, className, children, ...rest }) => <span className={cx('tag', tone, className)} {...rest}>{children}</span>;

export function Empty({ text = 'Không có dữ liệu', icon = 'inbox', children }) {
  return <div className="empty"><Icon name={icon} size={32} /><p>{text}</p>{children}</div>;
}

export const Loading = ({ text = 'Đang tải…' }) => <div className="loading" role="status">{text}</div>;

// Lỗi tải dữ liệu, có nút thử lại
export function ErrorBox({ error, retry }) {
  if (!error) return null;
  return (
    <div className="card warn" role="alert">
      <div className="inline"><Icon name="alert-triangle" /> {error.message || String(error)}</div>
      {retry && <div style={{ marginTop: 8 }}><Button icon="refresh" onClick={retry}>Thử lại</Button></div>}
    </div>
  );
}

// Ô số liệu: <Stats><Stat label="Doanh thu" value={money(x)} /></Stats>
export const Stats = ({ children, className }) => <div className={cx('stats', className)}>{children}</div>;
export function Stat({ label, value, icon, hint, tone, onClick }) {
  return (
    <div className={cx('stat', tone)} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e); } } : undefined}>
      <div className="label inline">{icon && <Icon name={icon} size={14} />}{label}</div>
      <div className="value">{value}</div>
      {hint && <div className="muted">{hint}</div>}
    </div>
  );
}

export const Money = ({ value, className }) => <span className={cx('nowrap', className)}>{money(value)}</span>;
