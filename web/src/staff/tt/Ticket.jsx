// Số thứ tự vừa cấp (sau check-in hoặc đăng ký khám): số to, phòng, người chờ trước, cảnh báo giờ, liên kết app.
import { Badge, Card } from '../ui.js';
import './tt.css';

export default function Ticket({ r }) {
  if (!r) return null;
  const link = r.app_link;
  return (
    <Card tone="ok" className="tt-ticket" data-ticket={r.display_no} role="status">
      <div className="pa-muted">Số thứ tự</div>
      <div className="tt-no">{r.display_no}</div>
      <div className="tt-room">Phòng {r.room}</div>
      {r.patients_ahead != null ? <p className="pa-muted">Phía trước còn {r.patients_ahead} người</p> : null}
      {r.priority ? <p><Badge tone="warn">Ưu tiên</Badge></p> : null}
      {r.timing_warning ? <p className="tt-warn">{r.timing_warning}</p> : null}
      {(r.warnings || []).map((w) => <p key={w} className="tt-warn">{w}</p>)}
      {link ? <p className={link.linked ? 'pa-muted' : 'tt-warn'}>{link.message || (link.linked ? 'Đã liên kết hồ sơ với tài khoản app' : 'Chưa liên kết tài khoản app')}</p> : null}
    </Card>
  );
}
