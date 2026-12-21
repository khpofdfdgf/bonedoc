// "Mã của tôi" (cách B): bệnh nhân đã có app đưa mã/QR cho nhân viên phòng khám; nhân viên gửi yêu cầu, bệnh nhân đồng ý ở "Yêu cầu liên kết".
// Mã 6 ký tự có hạn vài phút, dùng một lần; màn hình tự làm mới mã trước khi hết hạn.
import { useEffect, useState } from 'react';
import { useInterval, usePapi } from '../lib.js';
import { Badge, Btn, Chips, Load, Screen, Svg } from '../ui.jsx';
import '../lk/lk.css';

export const tab = 'account';

export default function MyCode({ me, profile, reloadMe }) {
  const profiles = me.profiles || [];
  const [pid, setPid] = useState(profile?.id);
  const st = usePapi(pid ? `/link-codes/my?profile_id=${pid}` : null);
  const [left, setLeft] = useState(null);
  useEffect(() => { if (st.data) setLeft(st.data.expires_in); }, [st.data]);
  useInterval(() => {
    setLeft((l) => (l == null ? l : Math.max(0, l - 1)));
  }, 1000);
  useEffect(() => { if (left !== null && left <= 10 && !st.loading) st.reload(); }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  useInterval(() => { reloadMe(); }, 6000);   // nhân viên vừa gửi yêu cầu thì hiện ngay
  const pending = me.pending_link_requests || 0;
  const mm = left == null ? '' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <Screen title="Mã của tôi" back="account">
      {pending > 0 && (
        <a className="lk-hint warn" href="#link_requests" role="alert">Phòng khám vừa gửi {pending} yêu cầu liên kết. Bấm để xem và đồng ý.</a>
      )}
      {profiles.length > 1 && (
        <Chips label="Hồ sơ" value={pid} onChange={setPid} options={profiles.map((p) => ({ value: p.id, label: p.full_name, sub: p.relation_label }))} />
      )}
      <Load s={st}>{(d) => (
        <div className="pa-stack">
          <p className="pa-muted">Đưa mã này cho nhân viên phòng khám để liên kết hồ sơ khám của <b>{profiles.find((p) => p.id === d.profile_id)?.full_name}</b> với app. Không gửi mã cho người lạ.</p>
          <span className="lk-code" data-code={d.code} aria-label={`Mã của tôi ${d.code.split('').join(' ')}`}>{d.code}</span>
          <Svg html={d.qr_svg} className="lk-qr" label="Mã QR của tôi" />
          <p className={'lk-timer' + (left != null && left < 60 ? ' low' : '')} role="timer">Còn hiệu lực {mm}</p>
          <div className="pa-row"><Badge tone="info">Dùng một lần</Badge><Badge>Tự đổi mã khi hết hạn</Badge></div>
          <Btn kind="secondary" icon="refresh" block onClick={st.reload}>Làm mới</Btn>
        </div>
      )}</Load>
      <p className="pa-fine">Chưa có phiếu nhận hồ sơ? Phòng khám cũng có thể in mã để bạn nhập ở mục "Nhận hồ sơ".</p>
    </Screen>
  );
}
