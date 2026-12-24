// CRM - Chiến dịch: SMS/Zalo/Email (chỉ gửi khi khách đồng ý), khuyến mãi + voucher, người giới thiệu, Zalo và hộp thư, báo cáo đồng ý nhận tin.
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import Campaigns from './crm/Campaigns.jsx';
import ConsentReport from './crm/ConsentReport.jsx';
import Promotions from './crm/Promotions.jsx';
import Referrals from './crm/Referrals.jsx';
import Zalo from './crm/Zalo.jsx';

export default function CrmCampaigns() {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const [tab, setTab] = useState('camp');
  return (
    <div data-page="crm_campaigns">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'camp', label: 'Chiến dịch', icon: 'megaphone' },
          { key: 'promo', label: 'Khuyến mãi và voucher', icon: 'receipt' },
          { key: 'ref', label: 'Người giới thiệu', icon: 'handshake' },
          { key: 'zalo', label: 'Zalo và hộp thư', icon: 'message' },
          { key: 'consent', label: 'Đồng ý nhận tin', icon: 'check' },
        ]}
      />
      {tab === 'camp' && <Campaigns isMgr={isMgr} />}
      {tab === 'promo' && <Promotions isMgr={isMgr} />}
      {tab === 'ref' && <Referrals isMgr={isMgr} />}
      {tab === 'zalo' && <Zalo isMgr={isMgr} />}
      {tab === 'consent' && <ConsentReport />}
    </div>
  );
}
