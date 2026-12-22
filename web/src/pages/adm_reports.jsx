// Báo cáo quản trị (manager/admin): bệnh phổ biến, hiệu suất bác sĩ, hợp nhất chi nhánh, báo cáo tùy biến, lịch gửi.
import { useEffect, useState } from 'react';
import { Tabs } from '../ui/index.js';
import { Consolidated, Diseases, Doctors } from './admin-reports/basic-reports.jsx';
import { ReadyReports } from './admin-reports/ready.jsx';
import { Schedules, Templates } from './admin-reports/templates.jsx';

const TABS = [
  { key: 'dis', label: 'Bệnh phổ biến', icon: 'stethoscope' },
  { key: 'doc', label: 'Hiệu suất bác sĩ', icon: 'user-check' },
  { key: 'con', label: 'Hợp nhất chi nhánh', icon: 'building' },
  { key: 'tpl', label: 'Báo cáo tùy biến', icon: 'list' },
  { key: 'sch', label: 'Lịch gửi', icon: 'calendar-clock' },
  { key: 'ready', label: 'Báo cáo đã tạo', icon: 'clipboard-list' },
];

export default function AdmReports({ params }) {
  const [tab, setTab] = useState(params?.run ? 'ready' : 'dis');   // link trong email: #adm_reports?run=<mã>
  useEffect(() => { if (params?.run) setTab('ready'); }, [params?.run]);
  return (
    <div data-page="adm_reports">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'dis' && <Diseases />}
      {tab === 'doc' && <Doctors />}
      {tab === 'con' && <Consolidated />}
      {tab === 'tpl' && <Templates />}
      {tab === 'sch' && <Schedules />}
      {tab === 'ready' && <ReadyReports focus={params?.run} />}
    </div>
  );
}
