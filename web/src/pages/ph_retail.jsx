// Bán lẻ & trả thuốc tại quầy: bán lẻ, trả thuốc về kho, chờ hủy, doanh thu quầy. Dược sĩ và quản lý.
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { PendingTab, RevenueTab, ReturnTab, SaleTab } from './pharmacy/retail.jsx';

const TABS = [
  { key: 'sale', label: 'Bán lẻ tại quầy' },
  { key: 'ret', label: 'Trả thuốc về kho' },
  { key: 'pend', label: 'Chờ hủy' },
  { key: 'rep', label: 'Doanh thu quầy' },
];

export default function PhRetail() {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const [tab, setTab] = useState('sale');
  const [cart, setCart] = useState([]); // giỏ hàng giữ khi đổi thẻ
  return (
    <div data-page="ph_retail">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'sale' && <SaleTab cart={cart} setCart={setCart} isMgr={isMgr} />}
      {tab === 'ret' && <ReturnTab />}
      {tab === 'pend' && <PendingTab isMgr={isMgr} />}
      {tab === 'rep' && <RevenueTab />}
    </div>
  );
}
