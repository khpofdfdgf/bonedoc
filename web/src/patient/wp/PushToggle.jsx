// Công tắc thông báo đẩy (dùng trong Tài khoản của app bệnh nhân; realm="staff" cũng dùng được). Tin chỉ có chữ trung tính.
import { useEffect, useState } from 'react';
import { enablePush, disablePush, pushState, pushSupported, testPush } from '../../lib/push.js';
import { toast } from '../../ui/toast.js';
import { Item, Toggle } from '../ui.jsx';

const SUB = {
  unsupported: 'Trình duyệt chưa hỗ trợ (iPhone: cài app vào màn hình chính trước)',
  denied: 'Đã bị chặn trong cài đặt trình duyệt',
  off: 'Chỉ báo "Bạn có thông báo mới", không hiện nội dung. Không gửi từ 22:00 đến 06:30.',
  on: 'Đã bật trên máy này. Không gửi từ 22:00 đến 06:30.',
};

export default function PushToggle({ realm = 'patient' }) {
  const [st, setSt] = useState('unsupported');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; pushState(realm).then((s) => { if (live) setSt(s); }, () => {}); return () => { live = false; }; }, [realm]);
  const change = async (on) => {
    setBusy(true);
    try {
      const ok = on ? await enablePush(realm) : await disablePush(realm);
      if (!ok && on) toast('Chưa bật được thông báo (trình duyệt chặn hoặc chưa hỗ trợ)', true);
      setSt(await pushState(realm));
    } finally { setBusy(false); }
  };
  return (
    <>
      <Toggle label="Thông báo đẩy" sub={SUB[st]} checked={st === 'on'} disabled={busy || !pushSupported() || st === 'denied' || st === 'unsupported'} onChange={change} />
      {st === 'on' && <Item icon="bell" title="Gửi thử một thông báo" onClick={async () => { toast((await testPush(realm)) ? 'Đã gửi thử' : 'Chưa gửi được thông báo thử', false); }} />}
    </>
  );
}
