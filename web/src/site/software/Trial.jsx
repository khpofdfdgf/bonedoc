// Đăng ký dùng thử. Gửi POST /api/platform/public/trial (bẫy bot 'website', đồng ý có phiên bản). Báo lỗi theo từng ô.
import { useEffect, useRef, useState } from 'react';
import { Loading, ErrorBox } from '../common/Layout.jsx';
import { useJSON, postJSON } from '../common/api.js';
import { softwarePath, GETAPP_PATH } from '../common/route.js';
import { H1Section as Section } from './content.jsx';
import { Frame, SAMPLE_CLINIC } from './frame.jsx';

const EMPTY = { full_name: '', clinic_name: '', phone: '', email: '', province: '', branches: '1', message: '', otp: '', consent: false, website: '' };
const PHONE = /^(\+84|84|0)(3|5|7|8|9)\d{8}$/;
const MAIL = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;   // giống EMAIL_RE ở platform/modules/marketing.js

function check(v, otpRequired) {
  const e = {};
  if (v.full_name.trim().length < 2) e.full_name = 'Vui lòng nhập họ tên.';
  if (v.clinic_name.trim().length < 2) e.clinic_name = 'Vui lòng nhập tên phòng khám.';
  if (!PHONE.test(v.phone.replace(/[\s.\-()]/g, ''))) e.phone = 'Số điện thoại chưa đúng. Nhập số di động 10 số, ví dụ 0901234567.';
  if (!MAIL.test(v.email.trim())) e.email = 'Email chưa đúng định dạng, ví dụ ten@phongkham.vn.';
  if (otpRequired && !/^\d{6}$/.test(v.otp.trim())) e.otp = 'Nhập mã 6 số gửi về điện thoại của bạn. Chưa có mã thì bấm Gửi mã.';
  if (v.province.trim().length < 2) e.province = 'Vui lòng nhập tỉnh/thành.';
  const n = Number(v.branches);
  if (!Number.isInteger(n) || n < 1 || n > 500) e.branches = 'Số cơ sở là số nguyên từ 1 trở lên.';
  if (!v.consent) e.consent = 'Bạn cần đồng ý để chúng tôi liên hệ.';
  return e;
}

function Field({ id, label, error, hint, required = true, children }) {
  return (
    <div className={'sx-field' + (error ? ' sw-field-err' : '')}>
      <label htmlFor={id}>{label}{required && <span className="sw-req" aria-hidden="true"> *</span>}</label>
      {children}
      {hint && !error && <span className="sx-hint" id={id + '-h'}>{hint}</span>}
      {error && <span className="sx-err" id={id + '-e'} role="alert">{error}</span>}
    </div>
  );
}

function Form({ cv, org, otpRequired }) {
  const [v, setV] = useState(EMPTY);
  const [err, setErr] = useState({});
  const [top, setTop] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const ref = useRef(null);
  const [sent, setSent] = useState(null);     // { masked, dev } sau khi gửi mã
  const [wait, setWait] = useState(0);        // giây còn lại trước khi gửi lại được
  const [sending, setSending] = useState(false);
  useEffect(() => { if (wait <= 0) return undefined; const t = setTimeout(() => setWait((n) => n - 1), 1000); return () => clearTimeout(t); }, [wait]);
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const aria = (k) => ({ 'aria-invalid': err[k] ? 'true' : undefined, 'aria-describedby': err[k] ? k + '-e' : undefined });

  async function sendCode() {
    if (sending || wait > 0) return;
    setTop('');
    if (!PHONE.test(v.phone.replace(/[\s.\-()]/g, ''))) { setErr((o) => ({ ...o, phone: check(v, false).phone })); ref.current?.querySelector('#phone')?.focus(); return; }
    setSending(true);
    try {
      const r = await postJSON('/api/platform/public/trial/otp', { phone: v.phone });
      setErr((o) => ({ ...o, phone: undefined, otp: undefined }));
      setSent({ masked: r.phone_masked, dev: r.dev_code || null, zalo: r.channel === 'zalo' });
      setWait(r.resend_in || 60);
      ref.current?.querySelector('#otp')?.focus();
    } catch (x) {
      if (x.data?.resend_in) setWait(x.data.resend_in);
      if (x.data?.field === 'phone') setErr((o) => ({ ...o, phone: x.message })); else setErr((o) => ({ ...o, otp: x.message }));
    } finally { setSending(false); }
  }

  async function submit(ev) {
    ev.preventDefault();
    if (busy) return;
    setTop('');
    const e = check(v, otpRequired);
    setErr(e);
    const first = Object.keys(e)[0];
    if (first) { ref.current?.querySelector('#' + first)?.focus(); return; }
    setBusy(true);
    try {
      await postJSON('/api/platform/public/trial', { ...v, otp: v.otp.trim(), branches: Number(v.branches), consent_version: cv });
      setDone(true);
    } catch (x) {
      if (x.data?.field && x.data.field in EMPTY) { setErr({ [x.data.field]: x.message }); ref.current?.querySelector('#' + x.data.field)?.focus(); }
      else setTop(x.message);
    } finally { setBusy(false); }
  }

  if (done) {
    return (
      <div className="sx-ok sw-done" role="status" data-state="done">
        <h2>Đã nhận đăng ký của bạn</h2>
        <p>Cảm ơn bạn. Chúng tôi sẽ liên hệ qua số điện thoại hoặc email bạn đã để lại, thường trong vài ngày làm việc, để tạo phòng khám dùng thử.</p>
        <p>Trong lúc chờ, bạn có thể xem <a href={SAMPLE_CLINIC}>trang phòng khám mẫu</a> hoặc <a href={GETAPP_PATH}>cài thử app người bệnh</a>.</p>
      </div>
    );
  }
  return (
    <form className="sx-form" ref={ref} onSubmit={submit} noValidate aria-label="Đăng ký dùng thử" data-state="form">
      {top && <div className="sx-alert" role="alert" style={{ margin: 0 }}><p>{top}</p></div>}
      <div className="sw-two">
        <Field id="full_name" label="Họ tên" error={err.full_name}><input id="full_name" name="full_name" autoComplete="name" maxLength={100} value={v.full_name} onChange={set('full_name')} {...aria('full_name')} /></Field>
        <Field id="phone" label="Số điện thoại" error={err.phone}><input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={v.phone} onChange={set('phone')} {...aria('phone')} /></Field>
      </div>
      {otpRequired && (
        <Field id="otp" label="Mã xác nhận" error={err.otp} hint={sent ? `Đã gửi mã${sent.zalo ? ' qua Zalo' : ''} tới ${sent.masked}. Mã có hiệu lực 5 phút.` : 'Bấm Gửi mã, chúng tôi gửi mã 6 số qua Zalo hoặc tin nhắn tới số điện thoại ở trên.'}>
          <div className="sw-otp" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input id="otp" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6 số" style={{ maxWidth: 140 }} value={v.otp} onChange={set('otp')} {...aria('otp')} />
            <button type="button" className="sx-btn" id="otp-send" disabled={sending || wait > 0} onClick={sendCode}>{sending ? 'Đang gửi…' : wait > 0 ? `Gửi lại sau ${wait} giây` : sent ? 'Gửi lại mã' : 'Gửi mã'}</button>
          </div>
          {sent?.dev && <span className="sx-hint" data-sw="dev-code">Chế độ thử (chưa gửi tin thật): mã là {sent.dev}</span>}
        </Field>
      )}
      <Field id="email" label="Email" error={err.email}><input id="email" name="email" type="email" autoComplete="email" maxLength={254} value={v.email} onChange={set('email')} {...aria('email')} /></Field>
      <Field id="clinic_name" label="Tên phòng khám" error={err.clinic_name}><input id="clinic_name" name="clinic_name" autoComplete="organization" maxLength={150} value={v.clinic_name} onChange={set('clinic_name')} {...aria('clinic_name')} /></Field>
      <div className="sw-two">
        <Field id="province" label="Tỉnh/thành" error={err.province}><input id="province" name="province" autoComplete="address-level1" maxLength={60} value={v.province} onChange={set('province')} {...aria('province')} /></Field>
        <Field id="branches" label="Số cơ sở" error={err.branches}><input id="branches" name="branches" type="number" inputMode="numeric" min="1" max="500" value={v.branches} onChange={set('branches')} {...aria('branches')} /></Field>
      </div>
      <Field id="message" label="Lời nhắn" required={false} hint="Không bắt buộc. Cho chúng tôi biết bạn cần gì (tối đa 1000 ký tự)."><textarea id="message" name="message" maxLength={1000} value={v.message} onChange={set('message')} /></Field>
      {/* bẫy bot: người dùng không thấy, bot điền vào thì máy chủ từ chối */}
      <div className="sx-hp" aria-hidden="true"><label>Website <input name="website" tabIndex={-1} autoComplete="off" value={v.website} onChange={set('website')} /></label></div>
      <div className={'sx-field' + (err.consent ? ' sw-field-err' : '')}>
        <div className="sx-check">
          <input id="consent" name="consent" type="checkbox" checked={v.consent} onChange={set('consent')} {...aria('consent')} />
          <label htmlFor="consent">Tôi đồng ý để Bonedoc xử lý họ tên, số điện thoại, email và thông tin phòng khám ở trên nhằm liên hệ và tạo phòng khám dùng thử, theo <a href={softwarePath('bao-mat')} target="_blank" rel="noopener noreferrer">chính sách xử lý dữ liệu cá nhân</a> (bản nháp, chờ luật sư duyệt).</label>
        </div>
        <span className="sx-hint" data-sw="controller">Đơn vị xử lý dữ liệu: {org || 'đang cập nhật'}.</span>
        {err.consent && <span className="sx-err" id="consent-e" role="alert">{err.consent}</span>}
      </div>
      <div><button className="sx-btn sx-btn-pri" type="submit" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi đăng ký'}</button></div>
    </form>
  );
}

export default function Trial() {
  const { data, error, loading, reload } = useJSON('/api/platform/public/company');
  return (
    <Frame current="dung-thu" title="Đăng ký dùng thử - Bonedoc">
      <Section id="dung-thu" title="Đăng ký dùng thử" lead="Để lại thông tin, chúng tôi liên hệ và tạo phòng khám dùng thử 30 ngày cho bạn. Không cần thẻ thanh toán.">
        <div className="sw-trial">
          <div>
            {loading && <Loading />}
            {error && <ErrorBox error={error} onRetry={reload} />}
            {data && <Form cv={data.consent_version} org={data.name} otpRequired={!!data.otp_required} />}
          </div>
          <aside className="sx-card" aria-label="Điều cần biết">
            <img className="sw-aside-img" src="/site/img/hero.svg" width="640" height="400" loading="lazy" decoding="async" alt="Bonedoc trên máy tính và điện thoại" />
            <h3>Điều cần biết</h3>
            <ul className="sw-list">
              <li>Dùng thử 30 ngày, miễn phí.</li>
              <li>Chúng tôi tạo tài khoản cho bạn sau khi liên hệ, không tự tạo ngay trên trang này.</li>
              <li>Thông tin của bạn được mã hóa. Nếu không trở thành khách hàng, chúng tôi xóa đăng ký sau {data?.retention_days || 90} ngày.</li>
              <li>Chưa chắc chắn? Xem <a href={softwarePath('bang-gia')}>bảng giá</a> hoặc <a href={SAMPLE_CLINIC}>trang phòng khám mẫu</a>.</li>
            </ul>
          </aside>
        </div>
      </Section>
    </Frame>
  );
}
