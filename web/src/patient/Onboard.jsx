// Hoàn tất đăng ký lần đầu (hoặc khi điều khoản đổi phiên bản): họ tên, ngày sinh, giới tính của bản thân + đồng ý điều khoản.
import { useState } from 'react';
import { papi, usePapi } from './lib.js';
import { Btn, Check, Field, Input, Load, Screen, Select } from './ui.jsx';

export default function Onboard({ me, onDone, onLogout }) {
  const self = (me?.profiles || []).find((p) => p.is_self);
  const terms = usePapi('/terms');
  const [f, setF] = useState({ full_name: self?.full_name || '', dob: self?.dob || '', gender: self?.gender || '' });
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setErr({}); setBusy(true);
    try {
      await papi('/onboard', 'POST', { ...(self ? {} : f), accept_terms: agree, terms_version: terms.data?.version }, { quiet: true });
      onDone?.();
    } catch (x) { setErr({ [x.data?.field || '_']: x.message }); if (x.status === 409) terms.reload(); }
    finally { setBusy(false); }
  };

  return (
    <Screen title={self ? 'Điều khoản đã cập nhật' : 'Hoàn tất đăng ký'} actions={<Btn kind="ghost" onClick={onLogout}>Thoát</Btn>}>
      <form className="pa-form" onSubmit={submit}>
        {!self && (
          <>
            <p className="pa-muted">Thông tin của chính bạn. Hồ sơ của con hoặc người nhà thêm sau ở mục Tài khoản.</p>
            <Field label="Họ và tên" error={err.full_name}><Input value={f.full_name} onChange={set('full_name')} autoComplete="name" placeholder="Nguyễn Văn An" /></Field>
            <Field label="Ngày sinh" error={err.dob}><Input type="date" value={f.dob} onChange={set('dob')} max={new Date().toLocaleDateString('sv-SE')} /></Field>
            <Field label="Giới tính" error={err.gender}><Select value={f.gender} onChange={set('gender')} placeholder="Chọn" options={[['female', 'Nữ'], ['male', 'Nam'], ['other', 'Khác']]} /></Field>
          </>
        )}
        <Load s={terms}>{(t) => (
          <div className="pa-terms" tabIndex={0} aria-label={t.title}>
            <b>{t.title}</b> <small>(phiên bản {t.version})</small>
            <div className="pa-terms-text">{t.text}</div>
          </div>
        )}</Load>
        <Field error={err.accept_terms || err._}>
          <Check checked={agree} onChange={setAgree}>Tôi đã đọc và đồng ý Điều khoản sử dụng và xử lý dữ liệu cá nhân</Check>
        </Field>
        <Btn type="submit" block busy={busy} disabled={!agree || !terms.data}>Tiếp tục</Btn>
      </form>
    </Screen>
  );
}
