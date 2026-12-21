// Bảo mật: thiết bị đang đăng nhập, đăng xuất mọi nơi. Đăng nhập chỉ bằng OTP gửi tới số điện thoại, không có mật khẩu để lộ.
import { useState } from 'react';
import { papi, usePapi } from '../lib.js';
import { Badge, Btn, Item, Load, Screen, ask } from '../ui.jsx';
import { dtLocal } from '../lk/util.js';
import '../lk/lk.css';

export const tab = 'account';

export default function Security() {
  const st = usePapi('/auth/sessions');
  const [busy, setBusy] = useState(false);
  const outAll = async () => {
    if (!(await ask('Đăng xuất khỏi mọi thiết bị, kể cả thiết bị này? Lần sau cần nhập lại mã OTP.', { ok: 'Đăng xuất tất cả', danger: true, title: 'Đăng xuất mọi nơi' }))) return;
    setBusy(true);
    try { await papi('/auth/logout-all', 'POST', {}); location.hash = '#home'; location.reload(); } catch { setBusy(false); }
  };
  return (
    <Screen title="Bảo mật và thiết bị" back="account">
      <p className="lk-hint">Bạn đăng nhập bằng mã OTP gửi tới số điện thoại. Nếu thấy thiết bị lạ, hãy đăng xuất mọi nơi rồi đăng nhập lại.</p>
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
      <Btn kind="danger" icon="logout" block busy={busy} onClick={outAll}>Đăng xuất mọi thiết bị</Btn>
    </Screen>
  );
}
