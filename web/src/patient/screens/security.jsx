// Bảo mật: cách đăng nhập (số điện thoại, email, mật khẩu) và thiết bị đang đăng nhập.
// Thêm / đổi SĐT hoặc email: mã gửi tới địa chỉ MỚI. Đổi hoặc bỏ khi đã có thì papi tự hỏi xác nhận lại (mã hoặc mật khẩu).
import { useState } from 'react';
import { papi, toast, usePapi, usePatient } from '../lib.js';
import { Badge, Btn, Field, Input, Item, Load, Screen, Section, ask } from '../ui.jsx';
import ContactAdd from '../ContactAdd.jsx';
import { dtLocal } from '../lk/util.js';
import '../lk/lk.css';

export const tab = 'account';

function PasswordForm({ has, onDone, onCancel }) {
  const [oldPw, setOld] = useState('');
  const [newPw, setNew] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(''); setBusy(true);
    try {
      await papi('/account/password', 'POST', { new_password: newPw, ...(oldPw ? { old_password: oldPw } : {}) }, { quiet: true });
      toast(has ? 'Đã đổi mật khẩu' : 'Đã đặt mật khẩu'); onDone();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="pa-form pa-pw-form" data-form="password">
      {has ? <Field label="Mật khẩu hiện tại" hint="Bỏ trống nếu quên: bạn sẽ xác nhận bằng mã gửi tới số điện thoại hoặc email."><Input name="old-password" type="password" autoComplete="current-password" value={oldPw} onChange={(e) => setOld(e.target.value)} /></Field> : null}
      <Field label="Mật khẩu mới" error={err} hint="Ít nhất 8 ký tự, có chữ và số. Không dùng mật khẩu quá phổ biến (vd. matkhau123) và không chứa số điện thoại hay phần đầu email của bạn."><Input name="new-password" type="password" autoComplete="new-password" value={newPw} onChange={(e) => setNew(e.target.value)} autoFocus /></Field>
      <div className="pa-row-between">
        <Btn kind="ghost" onClick={onCancel}>Hủy</Btn>
        <Btn busy={busy} disabled={newPw.length < 8} onClick={save}>Lưu mật khẩu</Btn>
      </div>
    </div>
  );
}

export default function Security() {
  const st = usePapi('/auth/sessions');
  const { me, reloadMe } = usePatient();
  const acc = me?.account || {};
  const [mode, setMode] = useState(null);      // null | 'phone' | 'email' | 'password'
  const [busy, setBusy] = useState(false);
  const done = () => { setMode(null); reloadMe?.(); st.reload(); };
  const outAll = async () => {
    if (!(await ask('Đăng xuất khỏi mọi thiết bị, kể cả thiết bị này? Lần sau cần đăng nhập lại.', { ok: 'Đăng xuất tất cả', danger: true, title: 'Đăng xuất mọi nơi' }))) return;
    setBusy(true);
    try { await papi('/auth/logout-all', 'POST', {}); location.hash = '#home'; location.reload(); } catch { setBusy(false); }
  };
  const removeContact = async (kind) => {
    const label = kind === 'phone' ? 'số điện thoại' : 'email';
    if (!(await ask(`Bỏ ${label} này khỏi tài khoản? Bạn sẽ đăng nhập bằng ${kind === 'phone' ? 'email' : 'số điện thoại'} còn lại.`, { ok: 'Bỏ', danger: true, title: 'Bỏ ' + label }))) return;
    try { await papi('/account/contact/remove', 'POST', { kind }); toast('Đã bỏ ' + label); done(); } catch { /* papi đã báo */ }
  };
  const removePassword = async () => {
    if (!(await ask('Bỏ mật khẩu? Lần sau bạn đăng nhập bằng mã gửi tới số điện thoại hoặc email.', { ok: 'Bỏ mật khẩu', danger: true, title: 'Bỏ mật khẩu' }))) return;
    try { await papi('/account/password/remove', 'POST', {}); toast('Đã bỏ mật khẩu'); done(); } catch { /* papi đã báo */ }
  };
  const both = !!(acc.phone_masked && acc.email_masked);
  return (
    <Screen title="Bảo mật và thiết bị" back="account">
      <p className="lk-hint">Bạn đăng nhập bằng số điện thoại hoặc email, với mã gửi tới đó hoặc mật khẩu. Nếu thấy thiết bị lạ, hãy đăng xuất mọi nơi rồi đổi mật khẩu.</p>
      <Section title="Cách đăng nhập">
        <div className="pa-list" data-block="sign-in">
          <Item icon="phone" title="Số điện thoại" sub={acc.phone_masked || 'Chưa có. Thêm để đặt khám và nhận mã qua tin nhắn.'}
            right={<span className="pa-row-gap">{acc.phone_masked ? <Badge tone="ok">Đã xác minh</Badge> : null}<Btn kind="secondary" onClick={() => setMode(mode === 'phone' ? null : 'phone')}>{acc.phone_masked ? 'Đổi' : 'Thêm'}</Btn>{both ? <Btn kind="ghost" onClick={() => removeContact('phone')}>Bỏ</Btn> : null}</span>} />
          {mode === 'phone' ? <ContactAdd kind="phone" onDone={done} onCancel={() => setMode(null)} /> : null}
          <Item icon="message" title="Email" sub={acc.email_masked || 'Chưa có. Thêm để nhận mã qua thư.'}
            right={<span className="pa-row-gap">{acc.email_masked ? <Badge tone="ok">Đã xác minh</Badge> : null}<Btn kind="secondary" onClick={() => setMode(mode === 'email' ? null : 'email')}>{acc.email_masked ? 'Đổi' : 'Thêm'}</Btn>{both ? <Btn kind="ghost" onClick={() => removeContact('email')}>Bỏ</Btn> : null}</span>} />
          {mode === 'email' ? <ContactAdd kind="email" onDone={done} onCancel={() => setMode(null)} /> : null}
          <Item icon="key" title="Mật khẩu" sub={acc.has_password ? 'Đã đặt. Quên mật khẩu thì đăng nhập bằng mã rồi đặt mật khẩu mới.' : 'Chưa đặt. Đặt mật khẩu để không phải nhận mã mỗi lần.'}
            right={<span className="pa-row-gap"><Btn kind="secondary" onClick={() => setMode(mode === 'password' ? null : 'password')}>{acc.has_password ? 'Đổi' : 'Đặt'}</Btn>{acc.has_password ? <Btn kind="ghost" onClick={removePassword}>Bỏ</Btn> : null}</span>} />
          {mode === 'password' ? <PasswordForm has={!!acc.has_password} onDone={done} onCancel={() => setMode(null)} /> : null}
        </div>
      </Section>
      <Section title="Thiết bị đang đăng nhập">
        <Load s={st}>
          {(rows) => (
            <div className="pa-list">
              {rows.map((s) => (
                <Item key={s.id} icon="key" title={s.device || 'Thiết bị'} sub={`Đăng nhập ${dtLocal(s.created_at)} · hoạt động ${dtLocal(s.last_seen)}`}
                  right={s.current ? <Badge tone="ok">Thiết bị này</Badge> : null} />
              ))}
            </div>
          )}
        </Load>
      </Section>
      <Btn kind="danger" icon="logout" block busy={busy} onClick={outAll}>Đăng xuất mọi thiết bị</Btn>
    </Screen>
  );
}
