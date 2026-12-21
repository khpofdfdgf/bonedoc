// Nhận hồ sơ từ phòng khám bằng mã in trên phiếu/đơn thuốc (cách A): nhập hoặc quét mã -> ngày sinh + mã xác thực (OTP gửi tới
// số điện thoại phòng khám đang lưu) -> liên kết. ?c= điền sẵn mã (từ mã QR). Máy chủ tự lấy hồ sơ phòng khám từ mã, app không gửi mã hồ sơ.
import { useEffect, useState } from 'react';
import { papi } from '../lib.js';
import { Btn, Field, Icon, Input, OtpInput, Screen, Select } from '../ui.jsx';
import QrCam from '../lk/QrCam.jsx';
import { claimFromText } from '../lk/util.js';
import '../lk/lk.css';

export const tab = 'account';

export default function LinkClaim({ params, me, profile, reloadMe }) {
  const [code, setCode] = useState(() => claimFromText(params.c || ''));
  const [pid, setPid] = useState(profile?.id);
  const [step, setStep] = useState('code');   // code | verify | done
  const [info, setInfo] = useState(null);
  const [dob, setDob] = useState('');
  const [otp, setOtp] = useState('');
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const profiles = me.profiles || [];

  useEffect(() => { if (params.c) setCode(claimFromText(params.c)); }, [params.c]);
  useEffect(() => { if (wait <= 0) return undefined; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const start = async (e) => {
    e?.preventDefault();
    setErr(''); setBusy(true);
    try {
      const r = await papi('/links/claim/start', 'POST', { code, profile_id: pid }, { quiet: true });
      setInfo(r); setStep('verify'); setDob(''); setOtp(''); setWait(r.resend_in || 0);
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const resend = async () => {
    setErr(''); setBusy(true);
    try { const r = await papi('/links/claim/resend', 'POST', { claim_id: info.claim_id }, { quiet: true }); setInfo((o) => ({ ...o, dev_code: r.dev_code })); setWait(r.resend_in || 60); setOtp(''); }
    catch (x) { setErr(x.message); if (x.data?.resend_in) setWait(x.data.resend_in); } finally { setBusy(false); }
  };
  const finish = async (e) => {
    e?.preventDefault();
    setErr(''); setBusy(true);
    try {
      const r = await papi('/links/claim/finish', 'POST', { claim_id: info.claim_id, dob, otp }, { quiet: true });
      setDone(r); setStep('done'); reloadMe();
    } catch (x) {
      setErr(x.message);
      if (x.data?.locked || x.status === 410 || x.status === 404 || x.status === 409) { setStep('code'); setInfo(null); }
      else if (x.data?.expired) setOtp('');
    } finally { setBusy(false); }
  };

  if (step === 'done') {
    return (
      <Screen title="Nhận hồ sơ" back="account">
        <div className="lk-done" role="status">
          <Icon name="circle-check" size={56} />
          <b>Đã liên kết hồ sơ với {done?.clinic?.name}</b>
          <p className="pa-muted">Lịch khám, đơn thuốc, kết quả của phòng khám này sẽ hiện trong app.</p>
          <Btn block onClick={() => { location.hash = '#links'; }}>Xem phòng khám đã liên kết</Btn>
          <Btn kind="ghost" block onClick={() => { location.hash = '#home'; }}>Về trang chủ</Btn>
        </div>
      </Screen>
    );
  }
  return (
    <Screen title="Nhận hồ sơ" back="account">
      <ol className="lk-steps" aria-hidden="true"><li className="on" /><li className={step === 'verify' ? 'on' : ''} /></ol>
      {step === 'code' ? (
        <form className="pa-form" onSubmit={start}>
          <p className="pa-muted">Nhập mã in trên phiếu nhận hồ sơ hoặc đơn thuốc của phòng khám, hoặc quét mã QR trên đó.</p>
          <QrCam label="Quét mã QR trên phiếu" onText={(t) => { setCode(claimFromText(t)); setErr(''); }} />
          <Field label="Mã nhận hồ sơ" hint="Ví dụ PK001-ABCD2345WXYZ" error={err}>
            <Input value={code} onChange={(e) => setCode(claimFromText(e.target.value))} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="PK001-XXXXXXXXXXXX" aria-label="Mã nhận hồ sơ" />
          </Field>
          {profiles.length > 1 && (
            <Field label="Hồ sơ khám này của ai?">
              <Select value={pid} onChange={(e) => setPid(Number(e.target.value))} options={profiles.map((p) => [p.id, `${p.full_name} (${p.relation_label})`])} />
            </Field>
          )}
          <Btn type="submit" block busy={busy} disabled={code.length < 14}>Tiếp tục</Btn>
        </form>
      ) : (
        <form className="pa-form" onSubmit={finish}>
          <p className="lk-who">Hồ sơ tại {info.clinic.name}<b>{info.patient_hint}</b></p>
          <p className="lk-hint">Để chắc chắn đúng người, nhập ngày sinh của người bệnh{info.need_otp ? ` và mã xác thực vừa gửi tới số điện thoại ${info.phone_masked} mà phòng khám đang lưu` : ''}.</p>
          <Field label="Ngày sinh của người bệnh" hint="dd/mm/yyyy (nếu phòng khám chỉ lưu năm sinh, nhập năm)" error={err}>
            <Input value={dob} onChange={(e) => setDob(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="dd/mm/yyyy" aria-label="Ngày sinh" />
          </Field>
          {info.need_otp && (
            <Field label="Mã xác thực 6 số">
              <OtpInput value={otp} onChange={setOtp} autoFocus={false} />
              {info.dev_code ? <small className="lk-dev" data-dev-code={info.dev_code}>Chế độ thử (không gửi tin thật): mã là {info.dev_code}</small> : null}
            </Field>
          )}
          <Btn type="submit" block busy={busy} disabled={!dob || (info.need_otp && otp.length !== 6)}>Liên kết hồ sơ</Btn>
          <div className="pa-row-between">
            {info.need_otp ? <Btn kind="ghost" onClick={resend} disabled={wait > 0 || busy}>{wait > 0 ? `Gửi lại mã sau ${wait} giây` : 'Gửi lại mã'}</Btn> : <span />}
            <Btn kind="ghost" onClick={() => { setStep('code'); setInfo(null); setErr(''); }}>Đổi mã khác</Btn>
          </div>
        </form>
      )}
    </Screen>
  );
}
