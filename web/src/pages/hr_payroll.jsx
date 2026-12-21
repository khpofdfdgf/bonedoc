// Lương: kỳ lương, phiếu lương, thành phần/hoa hồng, bảo hiểm, quyết toán thuế năm. Nhân viên chỉ thấy phiếu của mình.
// Tham số trang: #hr_payroll?sec=periods|config|insurance|tax|ext&month=YYYY-MM&year=YYYY
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import MyPayslips from './hr-pay/MyPayslips.jsx';
import PayConfig from './hr-pay/PayConfig.jsx';
import PayExt from './hr-pay/PayExt.jsx';
import { PayInsurance, PayTax } from './hr-pay/PayInsTax.jsx';
import PayPeriods from './hr-pay/PayPeriods.jsx';

const TABS = [
  { key: 'periods', label: 'Kỳ lương' },
  { key: 'config', label: 'Thành phần & hoa hồng' },
  { key: 'insurance', label: 'Bảo hiểm' },
  { key: 'tax', label: 'Quyết toán thuế năm' },
  { key: 'ext', label: 'Giao hàng, khiếu nại, tích hợp' },
];

export default function HrPayroll({ params = {} }) {
  const { can } = useSession();
  const [sec, setSec] = useState(TABS.some((t) => t.key === params.sec) ? params.sec : 'periods');
  if (!can('hr.salary.view')) return <MyPayslips />;
  const canLock = can('hr.payroll.lock');
  return (
    <>
      <Tabs tabs={TABS} value={sec} onChange={setSec} />
      {sec === 'periods' && <PayPeriods canLock={canLock} />}
      {sec === 'config' && <PayConfig />}
      {sec === 'insurance' && <PayInsurance initialMonth={params.month} />}
      {sec === 'tax' && <PayTax initialYear={params.year} />}
      {sec === 'ext' && <PayExt canLock={canLock} />}
    </>
  );
}
