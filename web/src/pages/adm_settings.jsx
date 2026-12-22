// Cấu hình (chủ phòng khám): tìm cài đặt, cấu hình chung có kiểu, giá trị theo chi nhánh + mẫu in, danh mục dùng chung, tham số pháp lý (chỉ đọc).
import { useEffect, useState } from 'react';
import { useSession } from '../lib/session.js';
import { Tabs } from '../ui/index.js';
import { BranchTab, GeneralTab } from './admin/SettingsConfig.jsx';
import { CatalogTab, LegalTab } from './admin/SettingsCatalog.jsx';
import { SettingsSearch } from './admin/SettingsSearch.jsx';

const TABS = [
  { key: 'cfg', label: 'Cấu hình chung', icon: 'settings' },
  { key: 'branch', label: 'Theo chi nhánh và mẫu in', icon: 'building' },
  { key: 'cat', label: 'Danh mục dùng chung', icon: 'list-ordered' },
  { key: 'legal', label: 'Tham số pháp lý', icon: 'shield' },
];

export default function AdmSettings({ params }) {
  const { hasRole } = useSession();
  const isAdmin = hasRole('admin');
  const [tab, setTab] = useState(TABS.some((t) => t.key === params?.tab) ? params.tab : 'cfg');
  useEffect(() => { if (TABS.some((t) => t.key === params?.tab)) setTab(params.tab); }, [params?.tab]);
  return (
    <div data-view="adm_settings">
      <SettingsSearch />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'cfg' && <GeneralTab isAdmin={isAdmin} />}
      {tab === 'branch' && <BranchTab isAdmin={isAdmin} />}
      {tab === 'cat' && <CatalogTab isAdmin={isAdmin} />}
      {tab === 'legal' && <LegalTab />}
    </div>
  );
}
