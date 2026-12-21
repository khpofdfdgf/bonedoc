// BHYT & bảo hiểm: lô hồ sơ BHYT (xuất XML 1/2/3, mô phỏng gửi), công nợ bảo hiểm tư nhân, khoản phải thu.
// Vai trò: accountant, manager. Nhà cung cấp cổng giám định BHXH là mô phỏng: xem ghi chú trong từng lô.
import { useState } from 'react';
import { Tabs } from '../ui/index.js';
import { BhytTab } from './finance/claims-bhyt.jsx';
import { InsTab, ReceivablesTab } from './finance/claims-ins.jsx';
import { FilterBar, useFilter, useScope } from './finance/common.jsx';

const TABS = [{ key: 'bh', icon: 'shield', label: 'Hồ sơ BHYT' }, { key: 'ins', icon: 'briefcase', label: 'Bảo hiểm tư nhân' }, { key: 'rv', icon: 'coins', label: 'Khoản phải thu' }];

export default function FinClaims({ params }) {
  const [tab, setTab] = useState(TABS.some((t) => t.key === params?.tab) ? params.tab : 'bh');
  const scope = useScope();
  const flt = useFilter();
  const { region_id, branch_id } = flt.applied;
  const scopeQ = (region_id ? `&region_id=${region_id}` : '') + (branch_id ? `&branch_id=${branch_id}` : '');
  return (
    <div data-page="fin_claims">
      <FilterBar scope={scope} flt={flt} dates={false} hideSingle regionAll="Tất cả khu vực" branchAll="Tất cả chi nhánh" />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'bh' && <BhytTab key={scopeQ} scopeQ={scopeQ} params={params} />}
      {tab === 'ins' && <InsTab key={scopeQ} scopeQ={scopeQ} />}
      {tab === 'rv' && <ReceivablesTab />}
    </div>
  );
}
