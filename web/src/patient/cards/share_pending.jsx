// Thẻ trang chủ: phòng khám đang xin xem hồ sơ (chia sẻ liên phòng khám). Không có yêu cầu thì không hiện.
import { usePapi } from '../lib.js';
import { Card, Icon, Badge } from '../ui.jsx';
import '../cs/cs.css';

export const order = 8;

export default function SharePending({ profile }) {
  const st = usePapi(profile ? `/share-requests?profile_id=${profile.id}&status=pending` : null);
  const items = st.data?.items;
  if (!items?.length) return null;
  const r = items[0];
  return (
    <Card tone="warn" onClick={() => { location.hash = '#share_requests'; }}>
      <div className="pa-row-between">
        <b><Icon name="shield" size={18} /> {r.viewer_clinic} xin xem hồ sơ của bạn</b>
        <Badge tone="warn">{items.length}</Badge>
      </div>
      <p className="pa-muted">{r.scope_label}. Bấm để duyệt hoặc từ chối.</p>
    </Card>
  );
}
