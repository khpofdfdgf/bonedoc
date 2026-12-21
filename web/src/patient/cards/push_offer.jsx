// Thẻ trang chủ: mời bật thông báo đẩy (chỉ khi trình duyệt hỗ trợ, chưa bật và chưa bị chặn; ẩn được).
import { useEffect, useState } from 'react';
import { useStored } from '../lib.js';
import { Card, Btn } from '../ui.jsx';
import { enablePush, pushState, pushSupported } from '../../lib/push.js';
import { toast } from '../../ui/toast.js';

export const order = 92;

export default function PushOffer() {
  const [hidden, setHidden] = useStored('pa_push_hidden', false);
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; if (pushSupported()) pushState('patient').then((s) => { if (live) setSt(s); }, () => {}); return () => { live = false; }; }, []);
  if (hidden || st !== 'off') return null;
  const on = async () => {
    setBusy(true);
    try { if (await enablePush('patient')) { toast('Đã bật thông báo'); setSt('on'); } else { toast('Chưa bật được thông báo (trình duyệt chặn hoặc chưa hỗ trợ)', true); setSt(await pushState('patient')); } } finally { setBusy(false); }
  };
  return (
    <Card>
      <div className="pa-row-between"><b>Bật thông báo</b><Btn kind="ghost" aria-label="Ẩn gợi ý bật thông báo" onClick={() => setHidden(true)}>Ẩn</Btn></div>
      <p className="pa-muted" style={{ margin: '4px 0 10px' }}>Biết ngay khi có kết quả, đến lượt khám hoặc lịch hẹn. Tin trên màn hình khóa chỉ ghi "Bạn có thông báo mới", không hiện nội dung sức khỏe.</p>
      <Btn block icon="bell" busy={busy} onClick={on}>Bật thông báo</Btn>
    </Card>
  );
}
