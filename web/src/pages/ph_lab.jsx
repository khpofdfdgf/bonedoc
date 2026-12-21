// Xét nghiệm gửi ngoài (KT-25): lấy mẫu, gửi phòng xét nghiệm đối tác, nhận kết quả, đối chiếu chi phí.
// Kỹ thuật viên/bác sĩ/điều dưỡng/quản lý thao tác mẫu; kế toán/quản lý xem danh mục và đối chiếu. Nhập kết quả: kỹ thuật viên, bác sĩ, quản lý.
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { NewOrderTab, OrdersTab, ReconcileTab, TestsTab } from './pharmacy/lab.jsx';

export default function PhLab() {
  const { hasRole } = useSession();
  const canFin = hasRole('accountant') || hasRole('manager');
  const canOp = ['technician', 'doctor', 'nurse', 'manager'].some(hasRole);
  const canResult = ['technician', 'doctor', 'manager'].some(hasRole);
  const tabs = [
    ...(canOp ? [{ key: 'orders', label: 'Phiếu gửi mẫu' }, { key: 'new', label: 'Lấy mẫu mới' }] : []),
    ...(canFin ? [{ key: 'tests', label: 'Danh mục xét nghiệm' }, { key: 'rec', label: 'Đối chiếu chi phí' }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.key);
  const cur = tabs.some((t) => t.key === tab) ? tab : tabs[0]?.key;
  return (
    <div data-page="ph_lab">
      <Tabs tabs={tabs} value={cur} onChange={setTab} />
      {cur === 'orders' && <OrdersTab canResult={canResult} />}
      {cur === 'new' && <NewOrderTab onCreated={() => setTab('orders')} />}
      {cur === 'tests' && <TestsTab />}
      {cur === 'rec' && <ReconcileTab />}
    </div>
  );
}
