// Báo cáo tài chính: doanh thu, lãi/lỗ, công nợ, giảm giá, cảnh báo bất thường, thu hộ COD, xuất BHYT mô phỏng.
// Vai trò: accountant, manager, owner. Công nợ người bệnh (/debts) chỉ kế toán/quản lý: chủ phòng khám thấy ghi chú thay vì lỗi 403.
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { FilterBar, rangeQs, useFilter, useScope } from './finance/common.jsx';
import { Alerts, Bhyt, Cod, Debts, Discounts, Profit, Revenue } from './finance/reports-tabs.jsx';

const TABS = [
  { key: 'rev', icon: 'chart', label: 'Doanh thu' }, { key: 'pf', icon: 'banknote', label: 'Lãi/lỗ' }, { key: 'db', icon: 'clock', label: 'Công nợ' },
  { key: 'ds', icon: 'megaphone', label: 'Giảm giá' }, { key: 'al', icon: 'alert-triangle', label: 'Cảnh báo' }, { key: 'cod', icon: 'truck', label: 'Thu hộ COD' },
  { key: 'bh', icon: 'shield', label: 'Xuất BHYT' },
];

export default function FinReports({ params }) {
  const { hasRole } = useSession();
  const canBook = hasRole('accountant') || hasRole('manager');
  const [tab, setTab] = useState(TABS.some((t) => t.key === params?.tab) ? params.tab : 'rev');
  const scope = useScope();
  const flt = useFilter();
  const q = rangeQs(flt.applied);
  const key = flt.n;   // bấm "Xem" -> tải lại thẻ đang mở
  return (
    <div data-page="fin_reports">
      <FilterBar scope={scope} flt={flt} hideSingle regionAll="Tất cả khu vực" branchAll="Tất cả chi nhánh" />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'rev' && <Revenue key={key} q={q} />}
      {tab === 'pf' && <Profit key={key} q={q} />}
      {tab === 'db' && <Debts key={key} canBook={canBook} />}
      {tab === 'ds' && <Discounts key={key} q={q} />}
      {tab === 'al' && <Alerts key={key} q={q} />}
      {tab === 'cod' && <Cod key={key} q={q} />}
      {tab === 'bh' && <Bhyt key={key} q={q} />}
    </div>
  );
}
