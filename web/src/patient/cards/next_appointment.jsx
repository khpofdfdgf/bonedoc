// Thẻ trang chủ: lịch hẹn sắp tới gần nhất của hồ sơ đang chọn.
import { usePapi, whenText } from '../lib.js';
import { Card } from '../ui.jsx';
import { StatusBadge } from '../dk/common.jsx';

export const order = 20;

export default function NextAppointment({ profile }) {
  const st = usePapi(profile ? `/appointments?profile_id=${profile.id}` : null);
  const a = (st.data?.items || []).find((x) => x.upcoming && x.status !== 'arrived' && x.status !== 'in_progress');
  if (!a) return null;
  return (
    <Card onClick={() => { location.hash = `#appointment?tenant=${encodeURIComponent(a.tenant_code)}&code=${encodeURIComponent(a.code)}`; }}>
      <div className="pa-row-between"><b>Lịch hẹn sắp tới</b><StatusBadge status={a.status} /></div>
      <p style={{ margin: '6px 0 0', fontWeight: 600 }}>{whenText(a.start_at)}</p>
      <p className="pa-muted">{a.tenant_name}{a.doctor_name ? ` · ${a.doctor_name}` : ''}</p>
    </Card>
  );
}
