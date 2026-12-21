// Điều khoản sử dụng và thông báo xử lý dữ liệu cá nhân (nội dung do máy chủ cấp, có phiên bản).
import { usePapi } from '../lib.js';
import { Load, Screen } from '../ui.jsx';
import { dmyLocal } from '../lk/util.js';
import '../lk/lk.css';

export const tab = 'account';

export default function Terms({ me }) {
  const st = usePapi('/terms');
  return (
    <Screen title="Điều khoản sử dụng" back="account">
      <Load s={st}>
        {(t) => (
          <>
            <p className="pa-muted">{t.title} · phiên bản {t.version}{me.account?.terms_at ? ` · bạn đồng ý ngày ${dmyLocal(me.account.terms_at)}` : ''}</p>
            <div className="lk-scroll" tabIndex={0} aria-label="Nội dung điều khoản">{t.text}</div>
          </>
        )}
      </Load>
    </Screen>
  );
}
