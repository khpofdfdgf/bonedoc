// Thêm hoặc đổi số điện thoại / email của tài khoản: nhập địa chỉ MỚI -> máy chủ gửi mã tới đó -> nhập mã.
// Dùng ở màn Bảo mật và ở bước hoàn tất đăng ký. Việc đổi (đã có sẵn) papi tự hỏi xác nhận lại khi cần.
import { useEffect, useState } from 'react';
import { papi } from './lib.js';
import { Btn, Field, Input, OtpInput } from './ui.jsx';

const TXT = {
  phone: { label: 'Số điện thoại mới', ph: '09xx xxx xxx', mode: 'tel', ac: 'tel', where: 'tin nhắn' },
  email: { label: 'Email mới', ph: 'ten@email.com', mode: 'email', ac: 'email', where: 'thư' },
};

export default function ContactAdd({ kind, onDone, onCancel }) {
  const t = TXT[kind];
  const [value, setValue] = useState('');
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (wait <= 0) return undefined;
    const x = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(x);
  }, [wait]);
  const send = async () => {
    setErr(''); setBusy(true);
    try { const r = await papi('/account/contact/otp', 'POST', { kind, value: value.trim() }, { quiet: true }); setSent(r); setCode(''); setWait(r.resend_in || 60); }
    catch (e) { setErr(e.message); if (e.data?.resend_in) setWait(e.data.resend_in); }
    finally { setBusy(false); }
  };
  const verify = async (c = code) => {
    setErr(''); setBusy(true);
    try { const r = await papi('/account/contact/verify', 'POST', { kind, value: value.trim(), code: c }, { quiet: true }); onDone?.(r); }
    catch (e) { setErr(e.message); setCode(''); }
    finally { setBusy(false); }
  };
  if (!sent) {
    return (
      <div className="pa-form pa-contact-add" data-contact={kind}>
        <Field label={t.label} error={err}>
          <Input name={'new-' + kind} type={kind === 'email' ? 'email' : 'tel'} inputMode={t.mode} autoComplete={t.ac} placeholder={t.ph} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (value.trim().length >= 5) send(); } }} autoFocus />
        </Field>
        <div className="pa-row-between">
          {onCancel ? <Btn kind="ghost" onClick={onCancel}>Để sau</Btn> : <span />}
          <Btn busy={busy} disabled={value.trim().length < 5} onClick={send}>Gửi mã</Btn>
        </div>
      </div>
    );
  }
  return (
    <div className="pa-form pa-contact-add" data-contact={kind}>
      <p className="pa-muted">Mã 6 số đã gửi qua {t.where} tới <b>{sent.id_masked}</b>.</p>
      {sent.dev_code ? <p className="pa-devcode" data-dev-code={sent.dev_code}>Chế độ thử: mã là <b>{sent.dev_code}</b></p> : null}
      <Field label="Mã xác thực" error={err}><OtpInput value={code} onChange={setCode} onDone={(v) => verify(v)} /></Field>
      <div className="pa-row-between">
        <Btn kind="ghost" onClick={() => { setSent(null); setErr(''); }}>Đổi địa chỉ</Btn>
        <Btn kind="ghost" disabled={wait > 0 || busy} onClick={send}>{wait > 0 ? `Gửi lại sau ${wait} giây` : 'Gửi lại mã'}</Btn>
      </div>
      <Btn block busy={busy} disabled={code.length !== 6} onClick={() => verify()}>Xác minh</Btn>
    </div>
  );
}
