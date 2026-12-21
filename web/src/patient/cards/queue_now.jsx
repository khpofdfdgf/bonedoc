// Thẻ trang chủ: số thứ tự hôm nay (chỉ hiện khi đang có lượt khám chưa xong). Tự cập nhật khi trang chủ đang hiện.
import { usePapi, useInterval } from '../lib.js';
import { Card } from '../ui.jsx';
import { QUEUE_LIVE } from '../dk/common.jsx';

export const order = 5;

export default function QueueNow({ profile }) {
  const st = usePapi(profile ? `/queue?profile_id=${profile.id}` : null);
  useInterval(st.reload, document.visibilityState === 'hidden' ? null : 30000);
  const v = (st.data?.items || []).find((x) => QUEUE_LIVE.has(x.state));
  if (!v) return null;
  const text = v.state === 'called' ? 'Đến lượt bạn, mời vào phòng khám' : v.state === 'examining' ? 'Đang khám' : v.state === 'waiting' ? `Còn ${v.ahead} người trước bạn` : 'Đang chờ kết quả cận lâm sàng';
  return (
    <Card tone="brand" onClick={() => { location.hash = '#queue'; }} aria-label={`Số thứ tự của bạn ${v.display_no}. ${text}`}>
      <div className="dk-card-row">
        <div className="dk-card-no">{v.display_no}</div>
        <div className="dk-grow"><b>Số thứ tự hôm nay</b><div>{text}</div><div className="pa-muted">{v.tenant_name}{v.room ? ` · Phòng ${v.room}` : ''}</div></div>
      </div>
    </Card>
  );
}
