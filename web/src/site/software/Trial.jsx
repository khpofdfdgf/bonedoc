// Đăng ký dùng thử. Gửi POST /api/platform/public/trial (bẫy bot 'website', đồng ý có phiên bản). Báo lỗi theo từng ô.
import { useRef, useState } from 'react';
import { Section, Loading, ErrorBox } from '../common/Layout.jsx';
import { useJSON, postJSON } from '../common/api.js';
import { softwarePath, GETAPP_PATH } from '../common/route.js';
import { Frame, SAMPLE_CLINIC } from './frame.jsx';

const EMPTY = { full_name: '', clinic_name: '', phone: '', email: '', province: '', branches: '1', message: '', consent: false, website: '' };
const PHONE = /^(\+84|84|0)(3|5|7|8|9)\d{8}$/;
const MAIL = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;   // giống EMAIL_RE ở platform/modules/marketing.js

function check(v) {
  const e = {};
  if (v.full_name.trim().length < 2) e.full_name = 'Vui lòng nhập họ tên.';
  if (v.clinic_name.trim().length < 2) e.clinic_name = 'Vui lòng nhập tên phòng khám.';
  if (!PHONE.test(v.phone.replace(/[\s.\-()]/g, ''))) e.phone = 'Số điện thoại chưa đúng. Nhập số di động 10 số, ví dụ 0901234567.';
  if (!MAIL.test(v.email.trim())) e.email = 'Email chưa đúng định dạng, ví dụ ten@phongkham.vn.';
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

function Form({ cv, org }) {
  const [v, setV] = useState(EMPTY);
  const [err, setErr] = useState({});
  const [top, setTop] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const ref = useRef(null);
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const aria = (k) => ({ 'aria-invalid': err[k] ? 'true' : undefined, 'aria-describedby': err[k] ? k + '-e' : undefined });

  async function submit(ev) {
    ev.preventDefault();
    if (busy) return;
    setTop('');
    const e = check(v);
    setErr(e);
    const first = Object.keys(e)[0];
    if (first) { ref.current?.querySelector('#' + first)?.focus(); return; }
    setBusy(true);
    try {
      await postJSON('/api/platform/public/trial', { ...v, branches: Number(v.branches), consent_version: cv });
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
            {data && <Form cv={data.consent_version} org={data.name} />}
          </div>
          <aside className="sx-card" aria-label="Điều cần biết">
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
