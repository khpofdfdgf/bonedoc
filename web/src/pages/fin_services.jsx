// Bảng giá dịch vụ: dịch vụ, bảng giá theo đối tượng, gói khám, voucher.
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { ServicesTab, PriceListsTab } from './billing/ServicesTab.jsx';
import { PackagesTab, VouchersTab } from './billing/PackagesTab.jsx';

export default function FinServices() {
  const { hasRole } = useSession();
  const isBook = hasRole('accountant') || hasRole('manager');
  const [tab, setTab] = useState('svc');
  return (
    <div data-page="fin_services">
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'svc', label: 'Dịch vụ', icon: 'list-ordered' },
        { key: 'pl', label: 'Bảng giá theo đối tượng', icon: 'banknote' },
        { key: 'pk', label: 'Gói khám', icon: 'package' },
        { key: 'vc', label: 'Voucher', icon: 'megaphone' },
      ]} />
      {tab === 'svc' && <ServicesTab isBook={isBook} />}
      {tab === 'pl' && <PriceListsTab isBook={isBook} />}
      {tab === 'pk' && <PackagesTab isBook={isBook} />}
      {tab === 'vc' && <VouchersTab isBook={isBook} />}
    </div>
  );
}
