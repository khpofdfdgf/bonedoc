// CRM - Khách hàng: danh sách + chi tiết, nhóm khách, điểm thành viên. Mở chi tiết trực tiếp bằng #crm_customers?id=<mã bệnh nhân>.
import { useEffect, useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import CustomerDetail from './crm/CustomerDetail.jsx';
import CustomerList from './crm/CustomerList.jsx';
import Points from './crm/Points.jsx';
import Segments from './crm/Segments.jsx';

export default function CrmCustomers({ params }) {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const canSeg = isMgr || hasRole('receptionist');
  const [tab, setTab] = useState('customers');
  const [openId, setOpenId] = useState(params?.id ? Number(params.id) || null : null);
  // Đổi tham số id trên địa chỉ (từ trang khác chuyển sang) thì mở đúng khách đó.
  useEffect(() => { if (params?.id) setOpenId(Number(params.id) || null); }, [params?.id]);
  return (
    <div data-page="crm_customers">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'customers', label: 'Khách hàng', icon: 'users' },
          { key: 'segments', label: 'Nhóm khách', icon: 'filter' },
          { key: 'points', label: 'Điểm thành viên', icon: 'heart' },
        ]}
      />
      {tab === 'customers' && <CustomerList canSeg={canSeg} onOpen={setOpenId} />}
      {tab === 'segments' && <Segments isMgr={isMgr} canSeg={canSeg} canExport={canSeg} />}
      {tab === 'points' && <Points isMgr={isMgr} />}
      {openId && <CustomerDetail key={openId} id={openId} onClose={() => setOpenId(null)} canHistory={canSeg} canEarn={isMgr || hasRole('cashier')} />}
    </div>
  );
}
