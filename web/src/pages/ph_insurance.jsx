// Bảo hiểm (KT-24): gói bảo hiểm, tính phần bảo hiểm/bệnh nhân, hồ sơ thanh toán theo kỳ, công nợ phải thu.
// Thu ngân chỉ dùng thẻ "Tính bảo hiểm"; kế toán và quản lý có thêm hồ sơ thanh toán và gói bảo hiểm.
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { CalcTab, ClaimsTab, PlansTab } from './pharmacy/insurance.jsx';

export default function PhInsurance() {
  const { hasRole } = useSession();
  const canClaim = hasRole('accountant') || hasRole('manager');
  const tabs = [{ key: 'calc', label: 'Tính bảo hiểm' }, ...(canClaim ? [{ key: 'claims', label: 'Hồ sơ thanh toán' }, { key: 'plans', label: 'Gói bảo hiểm' }] : [])];
  const [tab, setTab] = useState('calc');
  return (
    <div data-page="ph_insurance">
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'calc' && <CalcTab />}
      {tab === 'claims' && canClaim && <ClaimsTab />}
      {tab === 'plans' && canClaim && <PlansTab />}
    </div>
  );
}
