// Đăng nhập app bệnh nhân: số điện thoại -> mã OTP 6 số. Không mật khẩu.
// Chế độ thử (nhà cung cấp OTP mô phỏng, máy chủ không chạy thật): máy chủ trả dev_code, hiện ngay dưới ô nhập.
import { useEffect, useState } from 'react';
import { papi } from './lib.js';
import { Btn, Field, Input, OtpInput } from './ui.jsx';
import { Logo } from '../ui/Icon.jsx';

export default function Login({ onDone }) {
  const [step, setStep] = useState('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);       // { phone_masked, expires_in, resend_in, dev_code? }
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async () => {
    setErr(''); setBusy(true);
    try {
      const r = await papi('/auth/otp', 'POST', { phone }, { quiet: true });
      setSent(r); setStep('code'); setCode(''); setWait(r.resend_in || 60);
    } catch (e) { setErr(e.message); if (e.data?.resend_in) { setWait(e.data.resend_in); if (sent) setStep('code'); } }
    finally { setBusy(false); }
  };
  const verify = async (c = code) => {
    if (c.length !== 6) { setErr('Nhập đủ 6 số'); return; }
    setErr(''); setBusy(true);
    try { const r = await papi('/auth/verify', 'POST', { phone, code: c }, { quiet: true }); onDone?.(r); }
    catch (e) { setErr(e.message); setCode(''); }
    finally { setBusy(false); }
  };

  return (
    <div className="pa-login">
      <div className="pa-login-brand"><Logo size={56} /><h1>Bonedoc</h1><p>Đặt khám, xem kết quả, đơn thuốc và nhắc tái khám</p></div>
      {step === 'phone' ? (
        <form className="pa-login-box" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <Field label="Số điện thoại" error={err} hint="Mã xác thực gửi qua tin nhắn tới số này">
            <Input type="tel" inputMode="tel" autoComplete="tel" placeholder="09xx xxx xxx" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
          </Field>
          <Btn type="submit" block busy={busy} disabled={phone.replace(/\D/g, '').length < 10}>Nhận mã xác thực</Btn>
        </form>
      ) : (
        <form className="pa-login-box" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <p className="pa-muted">Mã 6 số đã gửi tới <b>{sent?.phone_masked}</b>. Mã hết hạn sau {Math.round((sent?.expires_in || 300) / 60)} phút.</p>
          {sent?.dev_code ? <p className="pa-devcode" data-dev-code={sent.dev_code}>Chế độ thử: mã là <b>{sent.dev_code}</b> (khi chạy thật mã chỉ gửi qua tin nhắn)</p> : null}
          <Field label="Mã xác thực" error={err}>
            <OtpInput value={code} onChange={setCode} onDone={(v) => verify(v)} />
          </Field>
          <Btn type="submit" block busy={busy} disabled={code.length !== 6}>Đăng nhập</Btn>
          <div className="pa-row-between">
            <Btn kind="ghost" onClick={() => { setStep('phone'); setErr(''); }}>Đổi số điện thoại</Btn>
            <Btn kind="ghost" disabled={wait > 0 || busy} onClick={send}>{wait > 0 ? `Gửi lại sau ${wait} giây` : 'Gửi lại mã'}</Btn>
          </div>
        </form>
      )}
      <p className="pa-fine">Không chia sẻ mã xác thực cho bất kỳ ai, kể cả nhân viên phòng khám.</p>
    </div>
  );
}
