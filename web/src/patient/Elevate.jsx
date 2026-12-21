// Hộp xác nhận lại bằng OTP trước việc nhạy cảm (bật chia sẻ, duyệt xem hồ sơ đầy đủ, xóa tài khoản...).
// Không gọi trực tiếp: papi() tự mở khi máy chủ trả 403 need_elevation; hoặc gọi requestElevation() từ lib.js.
import { useEffect, useRef, useState } from 'react';
import { papi, setElevateHandler } from './lib.js';
import { Btn, Field, OtpInput, Sheet } from './ui.jsx';

export default function ElevateHost() {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const resolver = useRef(null);

  useEffect(() => {
    setElevateHandler(() => new Promise((resolve) => { resolver.current = resolve; setOpen(true); setSent(null); setCode(''); setErr(''); }));
    return () => setElevateHandler(null);
  }, []);
  const send = async () => {
    setErr(''); setBusy(true);
    try { setSent(await papi('/auth/elevate/otp', 'POST', {}, { quiet: true, elevate: false })); } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (open && !sent) send(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = (ok) => { setOpen(false); resolver.current?.(ok); resolver.current = null; };
  const verify = async (c = code) => {
    setErr(''); setBusy(true);
    try { await papi('/auth/elevate', 'POST', { code: c }, { quiet: true, elevate: false }); close(true); }
    catch (e) { setErr(e.message); setCode(''); }
    finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title="Xác nhận lại bằng mã OTP" onClose={() => close(false)}
      footer={<><Btn kind="secondary" onClick={() => close(false)}>Hủy</Btn><Btn busy={busy} disabled={code.length !== 6} onClick={() => verify()}>Xác nhận</Btn></>}>
      <p className="pa-muted">Việc này cần xác nhận lại để bảo vệ hồ sơ của bạn. {sent ? <>Mã đã gửi tới <b>{sent.phone_masked}</b>.</> : 'Đang gửi mã...'}</p>
      {sent?.dev_code ? <p className="pa-devcode" data-dev-code={sent.dev_code}>Chế độ thử: mã là <b>{sent.dev_code}</b></p> : null}
      <Field label="Mã xác thực" error={err}><OtpInput value={code} onChange={setCode} onDone={(v) => verify(v)} /></Field>
      <Btn kind="ghost" disabled={busy} onClick={send}>Gửi lại mã</Btn>
    </Sheet>
  );
}
