// "Chấm công" trong Tôi (NS-09): quét mã QR đang hiện tại quầy để chấm công; đăng ký máy này (nhân sự duyệt); xem công gần đây.
// API: POST /api/hr/attendance/qr {token, device_id, lat, lng}, GET/POST /api/hr/trusted-devices, GET /api/hr/attendance?from=
// Giờ ghi công luôn là giờ máy chủ. Vị trí chỉ gửi khi người dùng cho phép và chỉ để so với bán kính phòng khám.
import { useState } from 'react';
import Scanner from '../../ui/scan/Scanner.jsx';
import { api, useApi, addDays, today, dmy, toast } from '../lib.js';
import { Badge, Btn, Empty, Item, Screen, Section, Card } from '../ui.js';

export const tab = 'me';

// Mã định danh thiết bị (không phải dữ liệu bệnh nhân), cùng khóa với bản máy tính để một máy chỉ đăng ký một lần.
function deviceFp() {
  try {
    const old = localStorage.getItem('hr_device_fp');
    if (old) return old;
    const v = 'dev-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('hr_device_fp', v);
    return v;
  } catch { return 'dev-tam-' + Date.now().toString(36); }
}
const DEV = { approved: ['ok', 'Đã duyệt'], pending: ['warn', 'Chờ nhân sự duyệt'], rejected: ['bad', 'Bị từ chối'] };

export default function MeAttendance() {
  const fp = useState(deviceFp)[0];
  const devs = useApi('/api/hr/trusted-devices');
  const att = useApi(`/api/hr/attendance?from=${addDays(today(), -14)}`);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const mine = (devs.data || []).find((d) => d.fingerprint === fp);
  const portal = useApi('/api/hr/portal');
  const linked = portal.data ? !!portal.data.employee : true;

  const onResult = (text) => {
    const token = String(text || '').trim();
    if (!token || busy) return;
    setBusy(true); setMsg(null);
    const send = async (pos) => {
      try {
        const r = await api('/api/hr/attendance/qr', 'POST', { token, device_id: fp, lat: pos?.coords.latitude, lng: pos?.coords.longitude });
        setMsg(r.status === 'pending' ? { tone: 'warn', text: 'Đã ghi nhận, chờ nhân sự duyệt: ' + (r.flags || []).join('; ') } : { tone: 'ok', text: `Đã chấm công lúc ${String(r.server_time || '').replace('T', ' ')}` });
        att.reload();
      } catch (e) { setMsg({ tone: 'bad', text: e.message || 'Không chấm công được' }); }
      setBusy(false);
    };
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(send, () => send(null), { timeout: 5000 });
    else send(null);
  };
  const register = async () => {
    try { await api('/api/hr/trusted-devices', 'POST', { fingerprint: fp, label: navigator.userAgent.slice(0, 60) }); toast('Đã gửi đăng ký, chờ nhân sự duyệt'); devs.reload(); }
    catch (e) { toast(e.message || 'Chưa gửi được', true); }
  };

  return (
    <Screen title="Chấm công" back="me">
      {!linked ? <Empty icon="info" title="Chưa liên kết hồ sơ nhân viên" text="Nhờ nhân sự gắn tài khoản của bạn với hồ sơ nhân viên." /> : (
        <>
          <Section title="Quét mã QR tại quầy">
            <Scanner onResult={onResult} formats={['qr_code']} label="Bật camera quét" placeholder="Hoặc dán mã QR" once />
            {msg ? <Card data-qr-status={msg.tone}><Badge tone={msg.tone}>{msg.tone === 'ok' ? 'Thành công' : msg.tone === 'warn' ? 'Chờ duyệt' : 'Lỗi'}</Badge><p style={{ margin: '8px 0 0' }}>{msg.text}</p></Card> : null}
          </Section>
          <Section title="Máy này">
            <div className="pa-list">
              <Item icon="phone" title="Đăng ký chấm công" sub={mine ? undefined : 'Máy chưa đăng ký sẽ phải chờ nhân sự duyệt từng lần chấm'} right={mine ? <Badge tone={DEV[mine.status]?.[0] || 'muted'}>{DEV[mine.status]?.[1] || mine.status}</Badge> : null} />
            </div>
            {!mine ? <Btn kind="secondary" icon="check" onClick={register}>Đăng ký máy này</Btn> : null}
          </Section>
          <Section title="14 ngày gần đây">
            {(att.data || []).length ? (
              <div className="pa-list">
                {[...att.data].reverse().map((a) => <Item key={a.id} icon="timer" title={dmy(a.work_date)} sub={[a.check_in ? 'vào ' + String(a.check_in).slice(-5) : '', a.check_out ? 'ra ' + String(a.check_out).slice(-5) : ''].filter(Boolean).join(' · ') || a.note || ''} right={<Badge tone="muted">{a.day_value} ngày</Badge>} />)}
              </div>
            ) : <Empty icon="calendar" title="Chưa có ngày công" text="Ngày công sẽ hiện sau khi chấm công." />}
          </Section>
        </>
      )}
    </Screen>
  );
}
