// Thẻ trang chủ: mời cài app lên màn hình chính (chỉ khi trình duyệt cho cài hoặc là iPhone chưa cài; ẩn được).
import { useEffect, useState } from 'react';
import { useStored } from '../lib.js';
import { Card, Btn } from '../ui.jsx';
import { canInstall, installHelp, isStandalone, onInstallChange, promptInstall } from '../pwa.js';

export const order = 90;

export default function InstallApp() {
  const [hidden, setHidden] = useStored('pa_install_hidden', false);
  const [, tick] = useState(0);
  useEffect(() => onInstallChange(() => tick((n) => n + 1)), []);
  if (hidden || isStandalone()) return null;
  const can = canInstall(), help = installHelp();
  if (!can && !help) return null;
  return (
    <Card>
      <div className="pa-row-between"><b>Cài app lên màn hình chính</b><Btn kind="ghost" aria-label="Ẩn gợi ý cài app" onClick={() => setHidden(true)}>Ẩn</Btn></div>
      <p className="pa-muted" style={{ margin: '4px 0 10px' }}>{can ? 'Mở nhanh như một ứng dụng, xem số thứ tự và lịch hẹn không cần tìm lại đường dẫn.' : help}</p>
      {can ? <Btn block icon="download" onClick={async () => { if (await promptInstall()) setHidden(true); }}>Cài app</Btn> : null}
    </Card>
  );
}
