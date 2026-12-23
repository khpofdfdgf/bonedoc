// Hộp xác nhận lại trước việc nhạy cảm (bật chia sẻ, duyệt xem hồ sơ đầy đủ, đổi SĐT / email, xóa tài khoản...).
// Chọn: mã gửi tới số điện thoại, mã gửi tới email, hoặc mật khẩu (nếu đã đặt). Mặc định gửi mã tới số điện thoại (hoặc email nếu chưa có số).
// Không gọi trực tiếp: papi() tự mở khi máy chủ trả 403 need_elevation; hoặc gọi requestElevation() từ lib.js.
import { useEffect, useRef, useState } from 'react';
import { papi, setElevateHandler } from './lib.js';
import { Btn, Field, Input, OtpInput, Sheet } from './ui.jsx';

export default function ElevateHost() {
  const [open, setOpen] = useState(false);
  const [acc, setAcc] = useState(null);       // { phone_masked, email_masked, has_password }
  const [method, setMethod] = useState('phone');   // phone | email | password
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const resolver = useRef(null);

  useEffect(() => {
    setElevateHandler(() => new Promise((resolve) => { resolver.current = resolve; setOpen(true); setSent(null); setCode(''); setPw(''); setErr(''); setAcc(null); }));
    return () => setElevateHandler(null);
  }, []);
  const send = async (m = method) => {
    if (m === 'password') return;
    setErr(''); setBusy(true); setSent(null);
    try { setSent(await papi('/auth/elevate/otp', 'POST', { channel: m }, { quiet: true, elevate: false })); } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!open) return;
    papi('/me', 'GET', undefined, { quiet: true, elevate: false }).then((me) => {
      const a = me.account || {}; setAcc(a);
      const m = a.phone_masked ? 'phone' : 'email'; setMethod(m); send(m);
    }, (e) => setErr(e.message));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (m) => { setMethod(m); setCode(''); setErr(''); setSent(null); send(m); };
  const close = (ok) => { setOpen(false); resolver.current?.(ok); resolver.current = null; };
  const verify = async (c = code) => {
    setErr(''); setBusy(true);
    try {
      await papi('/auth/elevate', 'POST', method === 'password' ? { password: pw } : { channel: method, code: c }, { quiet: true, elevate: false });
      close(true);
    } catch (e) { setErr(e.message); setCode(''); setPw(''); }
    finally { setBusy(false); }
  };
  const ready = method === 'password' ? pw.length > 0 : code.length === 6;
  const opts = [acc?.phone_masked && ['phone', 'Mã qua tin nhắn'], acc?.email_masked && ['email', 'Mã qua email'], acc?.has_password && ['password', 'Mật khẩu']].filter(Boolean);
  return (
    <Sheet open={open} title="Xác nhận lại" onClose={() => close(false)}
      footer={<><Btn kind="secondary" onClick={() => close(false)}>Hủy</Btn><Btn busy={busy} disabled={!ready} onClick={() => verify()}>Xác nhận</Btn></>}>
      <p className="pa-muted">Việc này cần xác nhận lại để bảo vệ hồ sơ của bạn.
        {method === 'password' ? ' Nhập mật khẩu của bạn.' : sent ? <> Mã đã gửi{sent.channel === 'zalo' ? ' qua Zalo' : ''} tới <b>{sent.id_masked || sent.phone_masked}</b>.</> : ' Đang gửi mã...'}</p>
      {opts.length > 1 ? (
        <div className="pa-row-between pa-elevate-opts" role="group" aria-label="Cách xác nhận">
          {opts.map(([k, label]) => <Btn key={k} kind={method === k ? 'primary' : 'secondary'} aria-pressed={method === k} disabled={busy} onClick={() => pick(k)}>{label}</Btn>)}
        </div>
      ) : null}
      {method === 'password' ? (
        <Field label="Mật khẩu" error={err}><Input name="elevate-password" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></Field>
      ) : (
        <>
          {sent?.dev_code ? <p className="pa-devcode" data-dev-code={sent.dev_code}>Chế độ thử: mã là <b>{sent.dev_code}</b></p> : null}
          <Field label="Mã xác thực" error={err}><OtpInput value={code} onChange={setCode} onDone={(v) => verify(v)} /></Field>
          <Btn kind="ghost" disabled={busy} onClick={() => send()}>Gửi lại mã</Btn>
        </>
      )}
    </Sheet>
  );
}
