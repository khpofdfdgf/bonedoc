// Bộ thành phần giao diện app bệnh nhân (điện thoại trước, ngón tay dễ bấm: nút cao ≥ 44 px).
//   import { Screen, Section, Card, Item, Btn, Badge, Empty, Load, Sheet, Field, Input, Select, Check, Chips, OtpInput, Svg, ask, Icon } from '../ui.jsx';
// Màu theo biến CSS trong patient.css (cùng màu thương hiệu với phần mềm phòng khám).
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon.jsx';
import { cx } from '../lib/format.js';
import { safeSvg } from './svgsafe.mjs';

export { Icon };

// Khung một màn hình: thanh tiêu đề (nút quay lại nếu back) + nội dung.
//   back: true = quay lại trang trước; chuỗi = về màn hình đó (#khóa)
export function Screen({ title, back, actions, children, className }) {
  const goBack = () => { if (typeof back === 'string') location.hash = '#' + back; else if (history.length > 1) history.back(); else location.hash = '#home'; };
  return (
    <div className={cx('pa-screen', className)}>
      <header className="pa-head">
        {back ? <button type="button" className="pa-back" aria-label="Quay lại" onClick={goBack}><Icon name="arrow-left" size={22} /></button> : null}
        <h1>{title}</h1>
        <div className="pa-head-act">{actions}</div>
      </header>
      <div className="pa-body">{children}</div>
    </div>
  );
}

export function Section({ title, action, children, className }) {
  return (
    <section className={cx('pa-sec', className)}>
      {(title || action) && <div className="pa-sec-head"><h2>{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

// Thẻ. onClick thì bấm được cả thẻ. tone: 'brand' | 'warn' | 'bad' | 'ok'
export function Card({ children, onClick, tone, className, ...rest }) {
  const C = onClick ? 'button' : 'div';
  return <C type={onClick ? 'button' : undefined} className={cx('pa-card', tone && 'tone-' + tone, onClick && 'tap', className)} onClick={onClick} {...rest}>{children}</C>;
}

// Dòng danh sách: icon, tiêu đề, dòng phụ, phần phải (chữ/Badge), mũi tên khi bấm được.
export function Item({ icon, title, sub, right, onClick, href, danger, className }) {
  const inner = (
    <>
      {icon ? <span className="pa-item-ic"><Icon name={icon} size={20} /></span> : null}
      <span className="pa-item-tx"><span className="pa-item-t">{title}</span>{sub ? <span className="pa-item-s">{sub}</span> : null}</span>
      {right != null ? <span className="pa-item-r">{right}</span> : null}
      {(onClick || href) ? <Icon name="chevron-right" size={18} className="pa-item-go" /> : null}
    </>
  );
  if (href) return <a className={cx('pa-item tap', danger && 'danger', className)} href={href}>{inner}</a>;
  if (onClick) return <button type="button" className={cx('pa-item tap', danger && 'danger', className)} onClick={onClick}>{inner}</button>;
  return <div className={cx('pa-item', className)}>{inner}</div>;
}

// Nút. kind: primary | secondary | ghost | danger. block: rộng hết dòng. busy: đang xử lý (khóa nút).
export function Btn({ kind = 'primary', block, busy, icon, children, className, disabled, type = 'button', ...rest }) {
  return (
    <button type={type} className={cx('pa-btn', 'k-' + kind, block && 'block', className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="pa-spin sm" aria-hidden="true" /> : icon ? <Icon name={icon} size={18} /> : null}
      {children ? <span>{children}</span> : null}
    </button>
  );
}

// Nhãn nhỏ. tone: ok | warn | bad | info | muted | brand
export const Badge = ({ tone = 'muted', children }) => <span className={'pa-badge t-' + tone}>{children}</span>;

export function Empty({ icon = 'inbox', title, text, action }) {
  return (
    <div className="pa-empty">
      <Icon name={icon} size={40} />
      {title ? <b>{title}</b> : null}
      {text ? <p>{text}</p> : null}
      {action}
    </div>
  );
}

export const Spinner = ({ label = 'Đang tải...' }) => <div className="pa-loading" role="status"><span className="pa-spin" aria-hidden="true" /><span>{label}</span></div>;

export function ErrorView({ error, retry }) {
  return (
    <div className="pa-error" role="alert">
      <Icon name="alert-triangle" size={28} />
      <p>{error?.message || 'Có lỗi xảy ra'}</p>
      {retry ? <Btn kind="secondary" onClick={retry}>Thử lại</Btn> : null}
    </div>
  );
}

// Hiện dữ liệu từ usePapi: <Load s={st}>{(data) => ...}</Load>. empty(data) đúng -> hiện emptyView.
export function Load({ s, children, empty, emptyView }) {
  if (s.error && s.data === undefined) return <ErrorView error={s.error} retry={s.reload} />;
  if (s.data === undefined) return <Spinner />;
  if (empty && empty(s.data)) return emptyView || <Empty title="Chưa có dữ liệu" />;
  return children(s.data);
}

// Bảng trượt từ dưới lên (hộp thoại trên điện thoại). Đóng khi bấm nền mờ hoặc phím Esc.
export function Sheet({ open, onClose, title, children, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', k);
    const t = setTimeout(() => ref.current?.querySelector('input,select,textarea,button')?.focus(), 30);
    return () => { window.removeEventListener('keydown', k); clearTimeout(t); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="pa-sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="pa-sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="pa-sheet-head"><b>{title}</b>{onClose ? <button type="button" className="pa-x" aria-label="Đóng" onClick={onClose}><Icon name="x" size={20} /></button> : null}</div>
        <div className="pa-sheet-body">{children}</div>
        {footer ? <div className="pa-sheet-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

// Ô nhập có nhãn. error: chuỗi lỗi hiện dưới ô.
export function Field({ label, hint, error, children, className }) {
  return (
    <label className={cx('pa-field', error && 'has-err', className)}>
      {label ? <span className="pa-label">{label}</span> : null}
      {children}
      {error ? <span className="pa-err">{error}</span> : hint ? <span className="pa-hint">{hint}</span> : null}
    </label>
  );
}
export const Input = (p) => <input className="pa-input" {...p} />;
export const Textarea = (p) => <textarea className="pa-input" rows={3} {...p} />;
// options: [{ value, label }] hoặc [[value, label]]
export function Select({ options = [], placeholder, ...p }) {
  return (
    <select className="pa-input" {...p}>
      {placeholder ? <option value="">{placeholder}</option> : null}
      {options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o.value, o.label]; return <option key={String(v)} value={v}>{l}</option>; })}
    </select>
  );
}
export function Check({ checked, onChange, children, disabled }) {
  return (
    <label className={cx('pa-check', disabled && 'off')}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
// Công tắc bật/tắt
export function Toggle({ checked, onChange, label, sub, disabled }) {
  return (
    <label className={cx('pa-toggle', disabled && 'off')}>
      <span className="pa-item-tx"><span className="pa-item-t">{label}</span>{sub ? <span className="pa-item-s">{sub}</span> : null}</span>
      <input type="checkbox" role="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <span className="pa-switch" aria-hidden="true" />
    </label>
  );
}

// Chọn một trong nhiều (ngày, giờ, phòng khám...). options: [{ value, label, sub, disabled }]
export function Chips({ options = [], value, onChange, wrap = true, label }) {
  return (
    <div className={cx('pa-chips', wrap && 'wrap')} role="listbox" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={String(o.value)} role="option" aria-selected={o.value === value} disabled={o.disabled}
          className={cx('pa-chip', o.value === value && 'on')} onClick={() => onChange?.(o.value)}>
          <span>{o.label}</span>{o.sub ? <small>{o.sub}</small> : null}
        </button>
      ))}
    </div>
  );
}

// Ô nhập mã OTP 6 số (tự điền từ SMS trên điện thoại nhờ autocomplete="one-time-code").
export function OtpInput({ value, onChange, onDone, autoFocus = true }) {
  return (
    <input className="pa-input pa-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} autoFocus={autoFocus}
      aria-label="Mã xác thực 6 số" placeholder="••••••" value={value}
      onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); onChange?.(v); if (v.length === 6) onDone?.(v); }} />
  );
}

// Ảnh SVG do máy chủ tạo (mã QR: check-in lịch, mã của tôi). CHỈ truyền chuỗi từ máy chủ, không bao giờ chuỗi người dùng nhập.
// Lọc chặt trong svgsafe.mjs (không script, foreignObject, on*, javascript:, href ngoài #); không hợp lệ thì không vẽ.
export function Svg({ html, className, label }) {
  if (!safeSvg(html)) return null;
  return <div className={cx('pa-svg', className)} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />;
}

// Hỏi xác nhận bằng bảng trượt: if (await ask('Hủy lịch hẹn này?', { ok: 'Hủy lịch', danger: true })) ...
let askSet = null;
export function ask(text, { title = 'Xác nhận', ok = 'Đồng ý', cancel = 'Không', danger = false } = {}) {
  return new Promise((resolve) => { if (!askSet) { resolve(window.confirm(text)); return; } askSet({ text, title, ok, cancel, danger, resolve }); });
}
export function AskHost() {
  const [a, setA] = useState(null);
  useEffect(() => { askSet = setA; return () => { askSet = null; }; }, []);
  if (!a) return null;
  const done = (v) => { setA(null); a.resolve(v); };
  return (
    <Sheet open title={a.title} onClose={() => done(false)}
      footer={<><Btn kind="secondary" onClick={() => done(false)}>{a.cancel}</Btn><Btn kind={a.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{a.ok}</Btn></>}>
      <p className="pa-ask">{a.text}</p>
    </Sheet>
  );
}
