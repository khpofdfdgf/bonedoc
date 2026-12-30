// Tích hợp (chủ phòng khám): thẻ BHYT + hồ sơ giám định, máy xét nghiệm, API và Webhook, ngôn ngữ.
import { useState } from 'react';
import { Tabs } from '../ui/index.js';
import { ApiHooks, Bhyt, Lang, Lis } from './admin-reports/integrations.jsx';
import LiveConnectors from './integrations/LiveConnectors.jsx';

const TABS = [
  { key: 'live', label: 'Kết nối thật' },
  { key: 'bhyt', label: 'Thẻ BHYT' },
  { key: 'lis', label: 'Máy xét nghiệm' },
  { key: 'api', label: 'API và Webhook' },
  { key: 'lang', label: 'Ngôn ngữ' },
];

export default function AdmIntegrations() {
  const [tab, setTab] = useState('live');
  return (
    <div data-page="adm_integrations">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'live' && <LiveConnectors />}
      {tab === 'bhyt' && <Bhyt />}
      {tab === 'lis' && <Lis />}
      {tab === 'api' && <ApiHooks />}
      {tab === 'lang' && <Lang />}
    </div>
  );
}
