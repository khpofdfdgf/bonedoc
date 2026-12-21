// Màn hình người giao hàng (vai trò shipper), tối ưu điện thoại 390 px. Phần giao diện dùng chung ở delivery/mobile.jsx.
import Mobile from './delivery/mobile.jsx';

export default function DlShip() {
  return <div data-page="dl_ship"><Mobile listUrl="/api/delivery/mine" /></div>;
}
