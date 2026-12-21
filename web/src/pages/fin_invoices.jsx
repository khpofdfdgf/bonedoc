// Hóa đơn điện tử: hóa đơn, hợp đồng công ty, bảo hiểm tư nhân. Nhà cung cấp HĐĐT là MOCK: chưa có giá trị pháp lý.
// Vai trò: cashier, accountant, manager. Thay thế/điều chỉnh/hủy, lập hợp đồng, bảng kê CSV: chỉ kế toán/quản lý (như máy chủ).
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { ContractsTab, PoliciesTab } from './finance/invoices-ct.jsx';
import { InvoicesTab } from './finance/invoices-inv.jsx';

const TABS = [{ key: 'inv', icon: 'invoice', label: 'Hóa đơn' }, { key: 'ct', icon: 'briefcase', label: 'Hợp đồng công ty' }, { key: 'pol', icon: 'shield', label: 'Bảo hiểm tư nhân' }];

export default function FinInvoices({ params }) {
  const { hasRole } = useSession();
  const canFix = hasRole('accountant') || hasRole('manager');
  const [tab, setTab] = useState(TABS.some((t) => t.key === params?.tab) ? params.tab : 'inv');
  return (
    <div data-page="fin_invoices">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'inv' && <InvoicesTab canFix={canFix} />}
      {tab === 'ct' && <ContractsTab canFix={canFix} />}
      {tab === 'pol' && <PoliciesTab canFix={canFix} />}
    </div>
  );
}
