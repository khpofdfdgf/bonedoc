// Đăng nhập app người bệnh: MỘT ô "Số điện thoại hoặc email" (có @ là email).
// "Nhận mã": SĐT -> tin nhắn, email -> thư, rồi nhập mã 6 số. "Đăng nhập bằng mật khẩu": nếu đã đặt mật khẩu.
// Chế độ thử (nhà cung cấp mô phỏng, máy chủ không chạy thật): máy chủ trả dev_code, hiện ngay dưới ô nhập.
import { useEffect, useState } from 'react';
import { papi } from './lib.js';
import { Btn, Field, Input, OtpInput } from './ui.jsx';
import { Logo } from '../ui/Icon.jsx';

const isMail = (s) => String(s).includes('@');

export default function Login({ onDone }) {
  const [step, setStep] = useState('id');      // id | password | code
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);       // { id_masked, channel, expires_in, resend_in, dev_code? }
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ok = isMail(id) ? id.trim().length >= 5 : id.replace(/\D/g, '').length >= 10;

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async () => {
    setErr(''); setBusy(true);
    try {
      const r = await papi('/auth/otp', 'POST', { id: id.trim() }, { quiet: true });
      setSent(r); setStep('code'); setCode(''); setWait(r.resend_in || 60);
    } catch (e) { setErr(e.message); if (e.data?.resend_in) { setWait(e.data.resend_in); if (sent) setStep('code'); } }
    finally { setBusy(false); }
  };
  const verify = async (c = code) => {
    if (c.length !== 6) { setErr('Nhập đủ 6 số'); return; }
    setErr(''); setBusy(true);
    try { const r = await papi('/auth/verify', 'POST', { id: id.trim(), code: c }, { quiet: true }); onDone?.(r); }
    catch (e) { setErr(e.message); setCode(''); }
    finally { setBusy(false); }
  };
  const withPassword = async () => {
    setErr(''); setBusy(true);
    try { const r = await papi('/auth/password', 'POST', { id: id.trim(), password: pw }, { quiet: true }); onDone?.(r); }
    catch (e) { setErr(e.message); setPw(''); }
    finally { setBusy(false); }
  };

  const idField = (
    <Field label="Số điện thoại hoặc email" error={step === 'id' ? err : ''} hint="Mã xác thực gửi qua tin nhắn (số điện thoại) hoặc thư (email)">
      <Input name="id" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder="09xx xxx xxx hoặc ten@email.com" value={id} onChange={(e) => setId(e.target.value)} autoFocus />
    </Field>
  );

  return (
    <div className="pa-login">
      <div className="pa-login-brand"><Logo size={56} /><h1>Bonedoc</h1><p>Đặt khám, xem kết quả, đơn thuốc và nhắc tái khám</p></div>
      {step === 'id' && (
        <form className="pa-login-box" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {idField}
          <Btn type="submit" block busy={busy} disabled={!ok}>Nhận mã xác thực</Btn>
          <Btn kind="secondary" block disabled={!ok || busy} onClick={() => { setErr(''); setStep('password'); }} data-act="password-login">Đăng nhập bằng mật khẩu</Btn>
        </form>
      )}
      {step === 'password' && (
        <form className="pa-login-box" onSubmit={(e) => { e.preventDefault(); withPassword(); }}>
          <p className="pa-muted">Đăng nhập: <b>{id.trim()}</b></p>
          <Field label="Mật khẩu" error={err}>
            <Input name="password" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
          </Field>
          <Btn type="submit" block busy={busy} disabled={pw.length < 1}>Đăng nhập</Btn>
          <p className="pa-fine pa-forgot">Quên mật khẩu? Đăng nhập bằng mã rồi đặt mật khẩu mới</p>
          <div className="pa-row-between">
            <Btn kind="ghost" onClick={() => { setStep('id'); setErr(''); setPw(''); }}>Đổi số điện thoại / email</Btn>
            <Btn kind="ghost" disabled={busy} onClick={send}>Nhận mã thay vì mật khẩu</Btn>
          </div>
        </form>
      )}
      {step === 'code' && (
        <form className="pa-login-box" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <p className="pa-muted">Mã 6 số đã gửi {sent?.kind === 'email' ? 'qua thư tới' : sent?.channel === 'zalo' ? 'qua Zalo tới' : 'tới'} <b>{sent?.id_masked || sent?.phone_masked}</b>. Mã hết hạn sau {Math.round((sent?.expires_in || 300) / 60)} phút.</p>
          {sent?.dev_code ? <p className="pa-devcode" data-dev-code={sent.dev_code}>Chế độ thử: mã là <b>{sent.dev_code}</b> (khi chạy thật mã chỉ gửi qua tin nhắn hoặc thư)</p> : null}
          <Field label="Mã xác thực" error={err}>
            <OtpInput value={code} onChange={setCode} onDone={(v) => verify(v)} />
          </Field>
          <Btn type="submit" block busy={busy} disabled={code.length !== 6}>Đăng nhập</Btn>
          <div className="pa-row-between">
            <Btn kind="ghost" onClick={() => { setStep('id'); setErr(''); }}>Đổi số điện thoại / email</Btn>
            <Btn kind="ghost" disabled={wait > 0 || busy} onClick={send}>{wait > 0 ? `Gửi lại sau ${wait} giây` : 'Gửi lại mã'}</Btn>
          </div>
        </form>
      )}
      <p className="pa-fine">Không chia sẻ mã xác thực hoặc mật khẩu cho bất kỳ ai, kể cả nhân viên phòng khám.</p>
    </div>
  );
}
