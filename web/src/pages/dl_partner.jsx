// Cổng đối tác vận chuyển (tài khoản đối tác, partner_type = logistics): chỉ thấy đơn giao cho đối tác của mình.
import { useSession } from '../lib/session.js';
import { Card, Empty } from '../ui/index.js';
import Mobile from './delivery/mobile.jsx';

export default function DlPartner() {
  const { user } = useSession();
  if (user.partner_type && user.partner_type !== 'logistics') {
    return <div data-page="dl_partner"><Card><Empty text="Cổng này chỉ dành cho đối tác vận chuyển" icon="truck" /></Card></div>;
  }
  return <div data-page="dl_partner"><Mobile listUrl="/api/delivery/portal/orders" /></div>;
}
