// Màn hình xác thực dùng chung cho app phòng khám và cổng nền tảng (/platform).
// Chỉ lo giao diện + kiểm tra phía trình duyệt; việc gọi API do nơi dùng truyền vào (props on*).
// Mỗi on* trả Promise<{ error?, field?, ... }>: có error thì hiện ngay dưới form, đúng ô (field).
import { useEffect, useRef, useState } from 'react';
import { Button, Icon, Logo } from '../../ui/index.js';
import { cx } from '../../lib/format.js';

export function AuthCard({ brand = 'Phòng khám', inline = false, children }) {
  if (inline) return <div className="auth auth-inline">{children}</div>;
  return (
    <div className="auth">
      <div className="auth-brand"><Logo size={48} /><div><div className="auth-name">{brand}</div></div></div>
      {children}
    </div>
  );
}

const Err = ({ id, children }) => <div id={id} className="warn pf-err" role="alert">{children}</div>;

// Đăng nhập. withClinic: thêm ô mã phòng khám. onSubmit({ clinic, username, password }) -> { error, field }
export function LoginForm({ title = 'Đăng nhập', icon, withClinic, defaultClinic = '', onSubmit, footer }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const f = useRef(null);
  useEffect(() => { f.current?.elements[withClinic && !defaultClinic ? 'clinic' : 'username']?.focus(); }, [withClinic, defaultClinic]);
  const submit = async (e) => {
    e.preventDefault();
    const el = f.current.elements;
    const o = { clinic: withClinic ? String(el.clinic.value || '').trim().toUpperCase() : '', username: el.username.value.trim(), password: el.password.value };
    if (!o.username || !o.password) { setErr(withClinic ? 'Nhập tên đăng nhập (hoặc email, số điện thoại) và mật khẩu' : 'Nhập tên đăng nhập và mật khẩu'); (o.username ? el.password : el.username).focus(); return; }
    setBusy(true); setErr('');
    try {
      const r = (await onSubmit(o)) || {};
      if (r.error) { setErr(r.error); el[r.field || 'password']?.focus(); }
    } finally { setBusy(false); }
  };
  return (
    <form ref={f} className="card login" id="lf" noValidate onSubmit={submit}>
      <h3 className="inline">{icon && <Icon name={icon} />}{title}</h3>
      {withClinic && <>
        <label htmlFor="lf_c">Mã phòng khám</label>
        <input id="lf_c" name="clinic" defaultValue={defaultClinic} placeholder="VD: PK001" autoComplete="organization" autoCapitalize="characters" spellCheck="false" />
      </>}
      <label htmlFor="lf_u">{withClinic ? 'Tên đăng nhập, email hoặc số điện thoại' : 'Tên đăng nhập'}</label>
      <input id="lf_u" name="username" autoComplete="username" autoCapitalize="none" spellCheck="false" required />
      <label htmlFor="lf_p">Mật khẩu</label>
      <input id="lf_p" name="password" type="password" autoComplete="current-password" required />
      <Err id="lf_err">{err}</Err>
      <Button variant="pri" block type="submit" icon="user" busy={busy}>Đăng nhập</Button>
      {footer}
    </form>
  );
}

// Bước 2 khi bật 2FA. onSubmit(code) -> { error, restart } (restart: phiên đăng nhập hết hạn, về bước 1)
export function OtpForm({ onSubmit, onBack, hint = 'Mở ứng dụng xác thực (Google Authenticator, Microsoft Authenticator) và nhập mã 6 số. Mất điện thoại thì nhập một mã dự phòng.' }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const inp = useRef(null);
  useEffect(() => { inp.current?.focus(); }, []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = (await onSubmit(inp.current.value.trim())) || {};
      if (r.error) { setErr(r.error); inp.current?.select(); if (r.restart) setTimeout(onBack, 1500); }
    } finally { setBusy(false); }
  };
  return (
    <form className="card login" id="of" noValidate onSubmit={submit}>
      <h3 className="inline"><Icon name="shield" /> Xác thực 2 lớp</h3>
      <p className="muted">{hint}</p>
      <label htmlFor="of_c">Mã xác thực</label>
      <input ref={inp} id="of_c" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={11} />
      <Err id="of_err">{err}</Err>
      <Button variant="pri" block type="submit" icon="check" busy={busy}>Xác nhận</Button>
      <Button block className="gap-top" icon="arrow-left" onClick={onBack} id="of_back">Đăng nhập lại</Button>
    </form>
  );
}

// Luật mật khẩu: giống máy chủ (core/app.js /api/auth/password). [đạt?, dòng hiển thị, câu báo lỗi, ô cần sửa]
export const passwordRules = (o, username) => [
  [o.new_password.length >= 10, 'Ít nhất 10 ký tự', 'Mật khẩu mới cần ít nhất 10 ký tự', 'new_password'],
  [/[a-z]/i.test(o.new_password) && /\d/.test(o.new_password), 'Có cả chữ và số', 'Mật khẩu mới cần có cả chữ và số', 'new_password'],
  [!!o.new_password && o.new_password !== o.old_password, 'Khác mật khẩu hiện tại', 'Mật khẩu mới phải khác mật khẩu hiện tại', 'new_password'],
  [!username || !o.new_password.toLowerCase().includes(String(username).toLowerCase()), 'Không chứa tên đăng nhập', 'Mật khẩu mới không được chứa tên đăng nhập', 'new_password'],
  [!!o.new_password && o.new_password === o.confirm, 'Hai lần nhập mật khẩu mới giống nhau', 'Hai lần nhập mật khẩu mới chưa giống nhau', 'confirm'],
];

// Đổi mật khẩu. forced: lần đầu đăng nhập / sau khi bị đặt lại (nút Thoát thay cho Hủy).
// onSubmit(old, new) -> { error, field }. Thành công: nơi dùng tự chuyển màn hình.
export function PasswordForm({ forced, username, onSubmit, onCancel, showRules = true }) {
  const [o, setO] = useState({ old_password: '', new_password: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [err, setErr] = useState({ field: null, msg: '' });
  const [busy, setBusy] = useState(false);
  const f = useRef(null);
  useEffect(() => { f.current?.elements.old_password.focus(); }, []);
  const rules = passwordRules(o, username);
  const mark = (field, msg) => { setErr({ field, msg }); if (field) f.current?.elements[field]?.focus(); };
  const set = (e) => { setO({ ...o, [e.target.name]: e.target.value }); setErr({ field: null, msg: '' }); };
  const submit = async (e) => {
    e.preventDefault();
    if (!o.old_password) return mark('old_password', 'Nhập mật khẩu hiện tại');
    const bad = rules.find(([ok]) => !ok);
    if (bad) return mark(bad[3], bad[2]);
    setBusy(true);
    try {
      const r = (await onSubmit(o.old_password, o.new_password)) || {};
      if (r.error) mark(r.field || 'old_password', r.error);
    } finally { setBusy(false); }
  };
  const type = show ? 'text' : 'password';
  const inv = (n) => cx(err.field === n && 'invalid');
  return (
    <form ref={f} className="card login" id="pf" noValidate onSubmit={submit}>
      <h3>Đổi mật khẩu</h3>
      {forced && <p className="muted">Bạn cần đặt mật khẩu mới trước khi dùng phần mềm.</p>}
      <label htmlFor="pf_old">Mật khẩu hiện tại{forced ? ' (mật khẩu vừa dùng để đăng nhập)' : ''}</label>
      <input id="pf_old" name="old_password" type={type} autoComplete="current-password" value={o.old_password} onChange={set} className={inv('old_password')} />
      <label htmlFor="pf_new">Mật khẩu mới</label>
      <input id="pf_new" name="new_password" type={type} autoComplete="new-password" value={o.new_password} onChange={set} className={inv('new_password')} />
      <label htmlFor="pf_new2">Nhập lại mật khẩu mới</label>
      <input id="pf_new2" name="confirm" type={type} autoComplete="new-password" value={o.confirm} onChange={set} className={inv('confirm')} />
      <label className="check"><input type="checkbox" id="pf_show" checked={show} onChange={(e) => setShow(e.target.checked)} /> Hiện mật khẩu</label>
      {showRules && (
        <ul className="rules" id="pf_rules">
          {rules.map(([ok, t]) => <li key={t} className={ok ? 'ok' : undefined}><Icon name={ok ? 'check' : 'chevron-right'} size={14} /> {t}</li>)}
        </ul>
      )}
      <Err id="pf_err">{err.msg}</Err>
      <Button variant="pri" block type="submit" icon="save" busy={busy}>Lưu mật khẩu mới</Button>
      {onCancel && <Button block className="gap-top" icon={forced ? 'logout' : 'x'} onClick={onCancel} id="pf_cancel">{forced ? 'Thoát' : 'Hủy'}</Button>}
    </form>
  );
}

// Email / SĐT dùng để đăng nhập (thay cho tên đăng nhập). Đổi cần mật khẩu hiện tại.
// initial = { email, phone }; onSubmit({ email, phone, password }) -> { error, field }. Để trống = bỏ.
export function ContactForm({ initial, onSubmit, onCancel }) {
  const [o, setO] = useState({ email: initial?.email || '', phone: initial?.phone || '', password: '' });
  const [err, setErr] = useState({ field: null, msg: '' });
  const [busy, setBusy] = useState(false);
  const f = useRef(null);
  useEffect(() => { f.current?.elements.email.focus(); }, []);
  const mark = (field, msg) => { setErr({ field, msg }); if (field) f.current?.elements[field]?.focus(); };
  const set = (e) => { setO({ ...o, [e.target.name]: e.target.value }); setErr({ field: null, msg: '' }); };
  const submit = async (e) => {
    e.preventDefault();
    const email = o.email.trim(), phone = o.phone.trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return mark('email', 'Email chưa đúng (vd. ten@phongkham.vn)');
    if (phone && !/^(0|\+?84)[35789]\d{8}$/.test(phone.replace(/[\s.()-]/g, ''))) return mark('phone', 'Số di động chưa đúng (vd. 0912345678)');
    if (!o.password) return mark('password', 'Nhập mật khẩu hiện tại');
    setBusy(true);
    try {
      const r = (await onSubmit({ email, phone, password: o.password })) || {};
      if (r.error) mark(r.field || 'password', r.error);
    } finally { setBusy(false); }
  };
  const inv = (n) => cx(err.field === n && 'invalid');
  return (
    <form ref={f} className="card login" id="cf" noValidate onSubmit={submit}>
      <h3 className="inline"><Icon name="id-card" /> Email, số điện thoại đăng nhập</h3>
      <p className="muted">Đăng nhập được bằng tên đăng nhập, email hoặc số điện thoại này. Vẫn cần mã phòng khám và mật khẩu. Để trống để bỏ.</p>
      <label htmlFor="cf_e">Email</label>
      <input id="cf_e" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck="false" value={o.email} onChange={set} className={inv('email')} />
      <label htmlFor="cf_p">Số điện thoại di động</label>
      <input id="cf_p" name="phone" type="tel" inputMode="tel" autoComplete="tel" value={o.phone} onChange={set} className={inv('phone')} />
      <label htmlFor="cf_pw">Mật khẩu hiện tại</label>
      <input id="cf_pw" name="password" type="password" autoComplete="current-password" value={o.password} onChange={set} className={inv('password')} />
      <Err id="cf_err">{err.msg}</Err>
      <Button variant="pri" block type="submit" icon="save" busy={busy}>Lưu</Button>
      {onCancel && <Button block className="gap-top" icon="x" onClick={onCancel} id="cf_cancel">Hủy</Button>}
    </form>
  );
}

// Bật 2FA: hiện QR (SVG do máy chủ tạo từ core/qr.js) + khóa, nhập mã 6 số. onEnable(code) -> { error } | { backup_codes }
export function TotpSetup({ forced, setup, onEnable, onBack, forcedNote = 'Tài khoản này bắt buộc dùng xác thực 2 lớp trước khi làm việc.' }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const inp = useRef(null);
  useEffect(() => { inp.current?.focus(); }, []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { const r = (await onEnable(inp.current.value.trim())) || {}; if (r.error) { setErr(r.error); inp.current?.select(); } } finally { setBusy(false); }
  };
  return (
    <form className="card login" id="tf" noValidate onSubmit={submit}>
      <h3 className="inline"><Icon name="shield" /> Bật xác thực 2 lớp</h3>
      {forced && <p className="muted">{forcedNote}</p>}
      <ol className="muted steps">
        <li>Cài ứng dụng Google Authenticator hoặc Microsoft Authenticator trên điện thoại.</li>
        <li>Quét mã QR dưới đây, hoặc nhập khóa bằng tay.</li>
        <li>Nhập mã 6 số ứng dụng hiện ra.</li>
      </ol>
      {/* SVG do máy chủ tạo (core/qr.js), không chứa dữ liệu người dùng nhập */}
      <div className="qr" dangerouslySetInnerHTML={{ __html: setup.qr_svg }} />
      <p className="muted">Khóa: <code className="secret">{String(setup.secret || '').replace(/(.{4})/g, '$1 ').trim()}</code></p>
      <label htmlFor="tf_c">Mã 6 số</label>
      <input ref={inp} id="tf_c" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
      <Err id="tf_err">{err}</Err>
      <Button variant="pri" block type="submit" icon="check" busy={busy}>Bật 2FA</Button>
      {onBack && <Button block className="gap-top" icon={forced ? 'logout' : 'arrow-left'} onClick={onBack} id="tf_back">{forced ? 'Thoát' : 'Quay lại'}</Button>}
    </form>
  );
}

// 2FA đang bật: tạo lại mã dự phòng, tắt 2FA (khi không bắt buộc).
// onRegenerate(code) -> { error } | { backup_codes };  onDisable(code, password) -> { error }
export function TotpManage({ status, onRegenerate, onDisable, onBack }) {
  const [err, setErr] = useState('');
  const code = useRef(null);
  const pw = useRef(null);
  const run = async (fn) => { setErr(''); const r = (await fn()) || {}; if (r.error) setErr(r.error); };
  return (
    <form className="card login" id="tf" noValidate onSubmit={(e) => e.preventDefault()}>
      <h3 className="inline"><Icon name="shield" /> Xác thực 2 lớp đang bật</h3>
      <p className="muted">Còn {status.backup_left} mã dự phòng.{status.required ? ' Tài khoản này bắt buộc dùng 2FA.' : ''}</p>
      <label htmlFor="tf_c">Mã xác thực hiện tại</label>
      <input ref={code} id="tf_c" name="code" inputMode="numeric" maxLength={11} />
      {!status.required && onDisable && <>
        <label htmlFor="tf_p">Mật khẩu (để tắt 2FA)</label>
        <input ref={pw} id="tf_p" name="password" type="password" autoComplete="current-password" />
      </>}
      <Err id="tf_err">{err}</Err>
      {onRegenerate && <Button block icon="refresh" id="tf_new" onClick={() => run(() => onRegenerate(code.current.value.trim()))}>Tạo lại mã dự phòng</Button>}
      {!status.required && onDisable && <Button variant="danger" block className="gap-top" icon="x" id="tf_off" onClick={() => run(() => onDisable(code.current.value.trim(), pw.current.value))}>Tắt 2FA</Button>}
      {onBack && <Button variant="ghost" block className="gap-top" icon="arrow-left" id="tf_back" onClick={onBack}>Quay lại</Button>}
    </form>
  );
}

// Mã dự phòng: chỉ hiện một lần.
export function BackupCodes({ codes, onDone }) {
  return (
    <div className="card login">
      <h3 className="inline"><Icon name="key" /> Mã dự phòng</h3>
      <p>Mỗi mã dùng được một lần khi không có điện thoại. Lưu ở nơi an toàn. Mã chỉ hiện lần này.</p>
      <ul className="codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      <Button block icon="printer" id="bc_print" onClick={() => window.print()}>In</Button>
      <Button variant="pri" block className="gap-top" icon="check" id="bc_ok" onClick={onDone}>Tôi đã lưu mã</Button>
    </div>
  );
}
