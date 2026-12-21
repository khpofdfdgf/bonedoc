// Thẻ trang chủ "Cần chú ý": yêu cầu liên kết đang chờ, thông báo chưa đọc, gợi ý nhận hồ sơ khi hồ sơ này chưa liên kết phòng khám nào.
// Dùng dữ liệu /me (đã tải sẵn), chỉ gọi thêm /notifications khi có thông báo chưa đọc.
import { usePapi } from '../lib.js';
import { Card, Icon } from '../ui.jsx';
import '../lk/lk.css';

export const order = 10;

export default function Notices({ me, profile }) {
  const pending = me.pending_link_requests || 0, unread = me.unread_notifications || 0;
  const st = usePapi(unread ? '/notifications?unread=1' : null);
  const linked = (me.links || []).some((l) => l.profile_id === profile?.id);
  const first = st.data?.items?.[0];
  if (!pending && !unread && linked) return null;
  return (
    <div className="pa-stack">
      {pending > 0 && (
        <Card tone="warn" onClick={() => { location.hash = '#link_requests'; }}>
          <div className="pa-row"><Icon name="inbox" size={22} /><div><h3>Có {pending} yêu cầu liên kết hồ sơ</h3><p className="pa-muted">Phòng khám đang chờ bạn đồng ý. Bấm để xem.</p></div></div>
        </Card>
      )}
      {unread > 0 && (
        <Card onClick={() => { location.hash = '#notifications'; }}>
          <div className="pa-row"><Icon name="bell" size={22} /><div><h3>{unread} thông báo chưa đọc</h3>{first ? <p className="pa-muted">{first.title}</p> : null}</div></div>
        </Card>
      )}
      {!linked && (
        <Card onClick={() => { location.hash = '#link_claim'; }}>
          <div className="pa-row"><Icon name="link" size={22} /><div><h3>Nhận hồ sơ khám từ phòng khám</h3><p className="pa-muted">Nhập hoặc quét mã trên phiếu, đơn thuốc để xem lịch khám, đơn thuốc, kết quả trong app.</p></div></div>
        </Card>
      )}
    </div>
  );
}
