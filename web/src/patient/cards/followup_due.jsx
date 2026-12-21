// Thẻ trang chủ: tái khám đã quá hạn hoặc sắp đến hạn (trong 7 ngày) mà chưa đặt lịch.
import { usePapi } from '../lib.js';
import { Card } from '../ui.jsx';
import { dueBadge } from '../dk/common.jsx';

export const order = 30;

export default function FollowupDue({ profile }) {
  const st = usePapi(profile ? `/followups?profile_id=${profile.id}` : null);
  const f = (st.data?.items || []).find((x) => x.status === 'pending' && x.days_left <= 7);
  if (!f) return null;
  return (
    <Card tone="warn" onClick={() => { location.hash = '#followups'; }}>
      <div className="pa-row-between"><b>Đến hạn tái khám</b>{dueBadge(f)}</div>
      <p className="pa-muted" style={{ marginTop: 4 }}>Tại {f.tenant_name}. Bấm để đặt lịch tái khám.</p>
    </Card>
  );
}
