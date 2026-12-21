// Báo cáo quản trị (manager/admin): bệnh phổ biến, hiệu suất bác sĩ, hợp nhất chi nhánh, báo cáo tùy biến, lịch gửi.
import { useState } from 'react';
import { Tabs } from '../ui/index.js';
import { Consolidated, Diseases, Doctors } from './admin-reports/basic-reports.jsx';
import { Schedules, Templates } from './admin-reports/templates.jsx';

const TABS = [
  { key: 'dis', label: 'Bệnh phổ biến', icon: 'stethoscope' },
  { key: 'doc', label: 'Hiệu suất bác sĩ', icon: 'user-check' },
  { key: 'con', label: 'Hợp nhất chi nhánh', icon: 'building' },
  { key: 'tpl', label: 'Báo cáo tùy biến', icon: 'list' },
  { key: 'sch', label: 'Lịch gửi', icon: 'calendar-clock' },
];

export default function AdmReports() {
  const [tab, setTab] = useState('dis');
  return (
    <div data-page="adm_reports">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'dis' && <Diseases />}
      {tab === 'doc' && <Doctors />}
      {tab === 'con' && <Consolidated />}
      {tab === 'tpl' && <Templates />}
      {tab === 'sch' && <Schedules />}
    </div>
  );
}
