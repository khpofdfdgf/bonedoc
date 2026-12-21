// Kho thuốc: tồn theo lô/hạn dùng, nhập kho, cảnh báo, chuyển kho, kiểm kê, duyệt điều chỉnh, hủy, sổ thuốc KSĐB, báo cáo và thẻ kho.
// Dược sĩ + quản lý: đủ chức năng; kế toán: chỉ xem tồn, cảnh báo, báo cáo. Quản lý duyệt/mở khóa lô.
import { useState } from 'react';
import { useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { AlertsTab, ReceiptTab, StockTab } from './pharmacy-stock/stock-a.jsx';
import { AdjustTab, StocktakeTab, TransferTab } from './pharmacy-stock/stock-b.jsx';
import { ControlledTab, DestroyTab, ReportTab } from './pharmacy-stock/stock-c.jsx';

export default function PhStock() {
  const { hasRole } = useSession();
  const canWh = hasRole('pharmacist') || hasRole('manager');
  const canApprove = hasRole('manager');
  const [tab, setTab] = useState('stock');
  const drugsState = useApi(canWh ? '/api/ph/drugs?active=1' : null);
  const drugs = drugsState.data || [];
  const tabs = [
    { key: 'stock', label: 'Tồn theo lô' },
    canWh && { key: 'receipt', label: 'Nhập kho' },
    { key: 'alerts', label: 'Cảnh báo' },
    canWh && { key: 'transfer', label: 'Chuyển kho' },
    canWh && { key: 'stocktake', label: 'Kiểm kê' },
    canWh && { key: 'adjust', label: 'Duyệt điều chỉnh' },
    canWh && { key: 'destroy', label: 'Hủy thuốc' },
    canWh && { key: 'ctrl', label: 'Sổ thuốc KSĐB' },
    { key: 'report', label: 'Báo cáo & thẻ kho' },
  ].filter(Boolean);
  const wait = canWh && drugsState.data === undefined && !drugsState.error;
  return (
    <div data-page="ph_stock">
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'stock' && <StockTab canWh={canWh} canApprove={canApprove} />}
      {tab === 'receipt' && !wait && <ReceiptTab drugs={drugs} canApprove={canApprove} />}
      {tab === 'alerts' && <AlertsTab canWh={canWh} />}
      {tab === 'transfer' && <TransferTab canApprove={canApprove} />}
      {tab === 'stocktake' && <StocktakeTab canApprove={canApprove} />}
      {tab === 'adjust' && <AdjustTab canApprove={canApprove} />}
      {tab === 'destroy' && <DestroyTab canApprove={canApprove} />}
      {tab === 'ctrl' && <ControlledTab />}
      {tab === 'report' && <ReportTab drugs={drugs} canWh={canWh} />}
    </div>
  );
}
