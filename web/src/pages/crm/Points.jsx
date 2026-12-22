// Tab "Điểm thành viên": điểm sắp hết hạn, thông báo, trừ điểm quá hạn, xét lại hạng.
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Table, Toolbar, confirmBox } from '../../ui/index.js';

export default function Points({ isMgr }) {
  const soon = useApi('/api/crm/points/expiring');
  const [notice, n1] = useAction(() => api('/api/crm/points/expiry-notice', 'POST'), { ok: (r) => `Đã xếp ${r.queued} thông báo; bỏ qua ${r.no_consent} khách chưa đồng ý nhận tiếp thị, đã từ chối hoặc trong danh sách không liên hệ` });
  const [expire, n2] = useAction(() => api('/api/crm/points/expire', 'POST'), { ok: (r) => `Đã trừ ${r.points} điểm của ${r.patients} khách`, after: soon.reload });
  const [review, n3] = useAction(() => api('/api/crm/members/review', 'POST'), { ok: (r) => `Xét ${r.reviewed} thẻ, đổi hạng ${r.changed}` });
  const doExpire = async () => {
    if (await confirmBox('Trừ các điểm đã quá hạn khỏi sổ điểm?', { danger: true, okText: 'Trừ điểm' })) expire();
  };
  return (
    <>
      {isMgr && (
        <Toolbar>
          <Button variant="ghost" icon="bell" onClick={notice} busy={n1}>Gửi thông báo điểm sắp hết hạn</Button>
          <Button variant="danger" icon="timer" onClick={doExpire} busy={n2}>Trừ điểm đã hết hạn</Button>
          <Button variant="ghost" icon="refresh" onClick={review} busy={n3}>Xét lại hạng thẻ</Button>
        </Toolbar>
      )}
      <Card title="Điểm sắp hết hạn trong 30 ngày" icon="heart">
        <Async state={soon}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(r, i) => r.code ?? i}
              empty="Không có điểm sắp hết hạn"
              emptyIcon="heart"
              columns={[
                { key: 'code', label: 'Mã' },
                { key: 'full_name', label: 'Khách' },
                { key: 'points_expiring', label: 'Điểm sắp hết hạn', num: true },
                { key: 'balance', label: 'Số dư', num: true },
              ]}
            />
          )}
        </Async>
        <p className="muted">Điểm hết hạn sau 12 tháng kể từ ngày tích; điểm cũ được trừ trước khi đổi (FIFO). Sổ điểm chỉ ghi thêm.</p>
        <p className="muted">Thông báo điểm sắp hết hạn được coi là tin khuyến mãi: chỉ gửi khách đã đồng ý nhận tiếp thị, chưa từ chối và không nằm trong danh sách không liên hệ; tin có nhãn QC, chỉ gửi trong khung 07:00-22:00.</p>
      </Card>
    </>
  );
}
