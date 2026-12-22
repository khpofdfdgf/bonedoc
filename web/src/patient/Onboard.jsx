// Hoàn tất đăng ký lần đầu (hoặc khi điều khoản đổi phiên bản): họ tên, ngày sinh, giới tính của bản thân + đồng ý điều khoản.
// Không bắt buộc: thêm SĐT / email còn thiếu (có mã xác minh), đặt mật khẩu để lần sau không phải nhận mã.
import { useState } from 'react';
import { papi, usePapi } from './lib.js';
import { Btn, Check, Field, Input, Load, Screen, Select } from './ui.jsx';
import ContactAdd from './ContactAdd.jsx';

export default function Onboard({ me, onDone, onLogout }) {
  const self = (me?.profiles || []).find((p) => p.is_self);
  const terms = usePapi('/terms');
  const [f, setF] = useState({ full_name: self?.full_name || '', dob: self?.dob || '', gender: self?.gender || '' });
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const acc = me?.account || {};
  const [added, setAdded] = useState([]);          // loại đã thêm trong bước này: 'phone' | 'email'
  const [adding, setAdding] = useState(null);      // loại đang thêm
  const [pw, setPw] = useState('');
  const missing = [!acc.phone_masked && !added.includes('phone') && 'phone', !acc.email_masked && !added.includes('email') && 'email'].filter(Boolean);
  const L = { phone: 'số điện thoại', email: 'email' };

  const submit = async (e) => {
    e.preventDefault();
    setErr({}); setBusy(true);
    try {
      if (pw && !acc.has_password) await papi('/account/password', 'POST', { new_password: pw }, { quiet: true });
      await papi('/onboard', 'POST', { ...(self ? {} : f), accept_terms: agree, terms_version: terms.data?.version }, { quiet: true });
      onDone?.();
    } catch (x) { setErr({ [x.data?.field === 'new_password' ? 'pw' : x.data?.field || '_']: x.message }); if (x.status === 409) terms.reload(); }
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
        <div className="pa-card pa-signin-extra">
          <b>Đăng nhập lần sau (không bắt buộc)</b>
          {adding ? <ContactAdd kind={adding} onCancel={() => setAdding(null)} onDone={() => { setAdded((a) => [...a, adding]); setAdding(null); }} /> : (
            <>
              {added.map((k) => <p key={k} className="pa-muted">Đã thêm {L[k]}.</p>)}
              {missing.map((k) => <Btn key={k} kind="secondary" block onClick={() => setAdding(k)}>Thêm {L[k]}</Btn>)}
            </>
          )}
          {!acc.has_password ? <Field label="Mật khẩu (nếu muốn)" error={err.pw} hint="Ít nhất 8 ký tự, có chữ và số. Bỏ trống thì lần sau nhận mã gửi tới số điện thoại hoặc email."><Input name="new-password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field> : null}
        </div>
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
