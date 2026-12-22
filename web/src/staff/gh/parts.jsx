// Thành phần dùng chung của app Giao hàng (thư mục con: không tự đăng ký màn hình).
import './gh.css';
import { ApiError, cx, money, toast, go } from '../lib.js';
import { Badge, Empty, Icon } from '../ui.js';
import { STATUS, whenShort } from './core.js';

// Nhân viên giao hàng (shipper) hoặc đối tác vận chuyển (logistics). Máy chủ vẫn kiểm tra quyền trên từng đơn.
export const canUseGh = (me) => {
  const u = me?.user || {};
  return u.kind === 'partner' ? u.partner_type === 'logistics' : (u.roles || []).includes('shipper');
};
export const NoAccess = () => <Empty icon="lock" title="Không có quyền" text="Màn hình này dành cho người giao hàng và đối tác vận chuyển." />;

// Việc cần mạng (nhận hàng, giao thành công, gửi lại mã, nộp tiền): máy chủ xác nhận từng bước, không lưu tạm trên máy.
export function needNet(what = 'Thao tác này') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { toast(`Cần có mạng: ${what} phải được máy chủ xác nhận, không lưu tạm trên máy được`, true); return false; }
  return true;
}
// Gọi API cần mạng: lỗi API đã có thông báo (api.js); lỗi kết nối đổi thành "Cần có mạng". Trả undefined khi lỗi.
export async function netCall(fn, what) {
  if (!needNet(what)) return undefined;
  try { return await fn(); } catch (e) {
    if (!(e instanceof ApiError)) toast(`Cần có mạng: ${what} chưa gửi được, thử lại khi có mạng`, true);
    return undefined;
  }
}

export const StatusBadge = ({ status }) => <Badge tone={STATUS[status]?.tone || 'muted'}>{STATUS[status]?.label || status}</Badge>;

// Một dòng đơn trong danh sách. o = normalizeOrder().
export function OrderCard({ o }) {
  return (
    <button type="button" className={cx('gh-card tap', o.cold && 'cold', o.overdue && 'late')} data-gh-order={o.id} onClick={() => go('gh_order', { id: o.id })}>
      <span className="gh-row">
        <span className="gh-code">{o.code}</span>
        <span className="gh-flags">
          <StatusBadge status={o.status} />
          {o.cold ? <Badge tone="info">Giữ lạnh</Badge> : null}
          {o.overdue ? <Badge tone="bad">Quá hạn</Badge> : null}
        </span>
      </span>
      <span className="gh-name">{o.recipient || '(chưa có tên người nhận)'}</span>
      <span className="gh-sub"><Icon name="map-pin" size={16} />{o.address || '(chưa có địa chỉ)'}</span>
      <span className="gh-row">
        <span className="gh-sub">{o.scheduled ? <><Icon name="clock" size={16} />Hẹn {whenShort(o.scheduled)}</> : 'Không hẹn giờ'}</span>
        {o.cod ? <span className="gh-cod">Thu {money(o.cod)}</span> : <span className="gh-sub">Không thu tiền</span>}
      </span>
    </button>
  );
}
