// Zalo OA & chatbot (chế độ mô phỏng): Thử chatbot, Hội thoại, Cấu hình, Mẫu tin. Xem docs/modules/zalobot.md.
import { useState } from 'react';
import { Tabs } from '../ui/index.js';
import Conversations from './zalobot/Conversations.jsx';
import Settings from './zalobot/Settings.jsx';
import Templates from './zalobot/Templates.jsx';
import Tester from './zalobot/Tester.jsx';

const TABS = [
  { key: 'test', label: 'Thử chatbot', icon: 'message' },
  { key: 'conv', label: 'Hội thoại', icon: 'users' },
  { key: 'cfg', label: 'Cấu hình', icon: 'settings' },
  { key: 'tpl', label: 'Mẫu tin', icon: 'clipboard-list' },
];

export default function ZaloBot() {
  const [tab, setTab] = useState('test');
  return (
    <div data-page="zalo_bot">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'test' && <Tester />}
      {tab === 'conv' && <Conversations />}
      {tab === 'cfg' && <Settings />}
      {tab === 'tpl' && <Templates />}
    </div>
  );
}
