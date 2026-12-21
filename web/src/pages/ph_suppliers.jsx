// Nhà cung cấp: danh sách + giấy phép, bảng giá, đơn đặt hàng, trả hàng NCC, công nợ.
// Dược sĩ + quản lý: bảng giá, đơn, trả hàng; kế toán + quản lý: công nợ.
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { PriceTab, ReturnTab, SupplierTab } from './pharmacy-stock/sup-a.jsx';
import { DebtTab, PoTab } from './pharmacy-stock/sup-b.jsx';

export default function PhSuppliers() {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const canWh = hasRole('pharmacist') || isMgr;
  const canPay = hasRole('accountant') || isMgr;
  const [tab, setTab] = useState('sup');
  const tabs = [
    { key: 'sup', label: 'Nhà cung cấp' },
    canWh && { key: 'price', label: 'Bảng giá NCC' },
    canWh && { key: 'po', label: 'Đơn đặt hàng' },
    canWh && { key: 'ret', label: 'Trả hàng NCC' },
    canPay && { key: 'debt', label: 'Công nợ' },
  ].filter(Boolean);
  return (
    <div data-page="ph_suppliers">
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'sup' && <SupplierTab canWh={canWh} />}
      {tab === 'price' && <PriceTab />}
      {tab === 'po' && <PoTab isMgr={isMgr} />}
      {tab === 'ret' && <ReturnTab isMgr={isMgr} />}
      {tab === 'debt' && <DebtTab />}
    </div>
  );
}