// Tái khám: danh sách theo hạn, quá hạn/mất dấu, đặt lịch, huỷ, tạo nhắc và gửi nhắc (mô phỏng).
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Select, Table, Tag, Toolbar, promptBox } from '../ui/index.js';
import FollowupsRefill from './followups_refill.jsx';

const CHANNEL_OPT = { app_then_sms: 'App trước, chưa có app thì SMS', app_only: 'Chỉ gửi qua app', sms_only: 'Chỉ SMS' };
const CH = { app: 'App', sms: 'SMS', zalo: 'Zalo' };
const REM_STATUS = { queued: 'Chờ gửi', sent: 'Đã gửi', skipped: 'Bỏ qua', failed: 'Lỗi' };
const STATUS = { pending: 'Chờ đặt', booked: 'Đã đặt', attended: 'Đã đến' };

function ViewTabs({ view, setView }) {
  return (
    <Toolbar>
      <Button variant={view === 'list' ? 'pri' : 'ghost'} icon="repeat" onClick={() => setView('list')} aria-pressed={view === 'list'}>Lịch tái khám</Button>
      <Button variant={view === 'refill' ? 'pri' : 'ghost'} icon="pill" onClick={() => setView('refill')} aria-pressed={view === 'refill'}>Sắp hết thuốc</Button>
    </Toolbar>
  );
}

export default function Followups() {
  const { hasRole } = useSession();
  const [view, setView] = useState('list');
  const canBook = ['receptionist', 'nurse', 'manager'].some(hasRole);   // máy chủ: đặt lịch cần RW; huỷ thêm doctor
  const [status, setStatus] = useState('pending');
  const [ready, setReady] = useState(false);
  // GET không còn tự tạo tái khám từ đơn (TH-1): đồng bộ bằng POST trước khi tải
  const sync = () => api('/api/reception/followups/sync', 'POST', {}, { quiet: true }).catch(() => {});
  useEffect(() => { sync().then(() => setReady(true)); }, []);
  const st = useApi(ready ? '/api/reception/followups' + (status ? '?status=' + status : '') : null);

  const [book] = useAction(async (f) => api(`/api/reception/followups/${f.id}/book`, 'POST', {}), { ok: (r) => 'Đã đặt ' + String(r.start_at).replace('T', ' '), after: st.reload });
  const cancel = async (f) => {
    const reason = await promptBox('Lý do huỷ:', { required: true });
    if (!reason) return;
    try { await api(`/api/reception/followups/${f.id}/cancel`, 'POST', { reason }); st.reload(); } catch { /* đã có toast */ }
  };
  const isMgr = hasRole('manager');
  const cfg = useApi(isMgr ? '/api/reception/notify-config' : null);
  const rems = useApi(isMgr || hasRole('receptionist') ? '/api/reception/reminders' : null);
  const [saveCh] = useAction(async (v) => api('/api/reception/notify-config', 'PUT', { patient_channel: v }), { ok: () => 'Đã lưu kênh thông báo', after: cfg.reload });
  const [gen] = useAction(async () => api('/api/reception/reminders/generate', 'POST'), { ok: (r) => 'Đã xếp hàng ' + r.queued + ' nhắc', after: rems.reload });
  const [dsp] = useAction(async () => api('/api/reception/reminders/dispatch', 'POST'), { ok: (r) => `Đã gửi ${r.sent}, bỏ ${r.skipped} (lịch đã huỷ hoặc dời quá 24 giờ), chờ ${r.deferred} (khung yên tĩnh, giới hạn gửi, hoặc lịch online chờ nhân viên xác nhận), lỗi ${r.failed} (${r.mode})`, after: rems.reload });

  const columns = [
    { key: 'due_date', label: 'Hạn' },
    { key: 'patient', label: 'Bệnh nhân', render: (f) => `${f.patient_code} ${f.full_name}` },
    { key: 'phone', label: 'SĐT' },
    { key: 'source', label: 'Nguồn' },
    { key: 'note', label: 'Ghi chú chuẩn bị' },
    { key: 'state', label: 'Tình trạng', render: (f) => (f.lost ? <Tag tone="bad">mất dấu</Tag> : f.overdue ? <Tag tone="warn">quá hạn</Tag> : (STATUS[f.status] || f.status)) },
    { key: 'act', label: '', render: (f) => (f.status === 'pending' ? (
      <span className="inline">
        {canBook && <Button icon="calendar-plus" onClick={() => book(f)}>Đặt lịch</Button>}
        <Button iconOnly variant="danger" icon="x" title="Huỷ tái khám" onClick={() => cancel(f)} />
      </span>
    ) : null) },
  ];

  if (view === 'refill') {
    return (
      <div data-page="followups">
        <ViewTabs view={view} setView={setView} />
        <FollowupsRefill />
      </div>
    );
  }
  return (
    <div data-page="followups">
      <ViewTabs view={view} setView={setView} />
      <Toolbar>
        <Field label="Trạng thái">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} options={{ pending: 'Chờ đặt', booked: 'Đã đặt', attended: 'Đã đến', '': 'Tất cả' }} />
        </Field>
        <Button icon="refresh" onClick={async () => { await sync(); st.reload(); }}>Xem</Button>
        {hasRole('manager') && (
          <>
            <Button variant="ghost" icon="bell" onClick={() => gen()}>Tạo nhắc</Button>
            <Button variant="ghost" icon="message" onClick={() => dsp()}>Gửi nhắc (mô phỏng)</Button>
          </>
        )}
      </Toolbar>
      {isMgr && cfg.data && (
        <Toolbar>
          <Field label="Kênh thông báo cho người bệnh">
            <Select value={cfg.data.patient_channel} onChange={(e) => saveCh(e.target.value)} options={CHANNEL_OPT} />
          </Field>
        </Toolbar>
      )}
      {isMgr && cfg.data?.patient_channel === 'app_only' && (
        <p className="muted" role="alert">Người chưa dùng app và khách đặt online lần đầu sẽ không nhận được nhắc lịch. Mã nhận thuốc vẫn gửi SMS.</p>
      )}
      <p className="muted">Thông báo qua app (hộp thư trong app + thông báo đẩy không có nội dung) gửi trước; người bệnh chưa có app mới dùng tin nhắn (Zalo hoặc SMS, do quản trị hệ thống chọn). Chưa cấu hình nơi gửi thì chỉ chạy mô phỏng.</p>
      {rems.data && rems.data.length > 0 && (
        <Card title="Nhắc gần đây">
          <Table rows={rems.data.slice(0, 20)} columns={[
            { key: 'kind', label: 'Loại' }, { key: 'channel', label: 'Kênh đã dùng', render: (m) => CH[m.channel] ?? m.channel },
            { key: 'status', label: 'Trạng thái', render: (m) => REM_STATUS[m.status] ?? m.status }, { key: 'error', label: 'Ghi chú' }]} />
        </Card>
      )}
      <Async state={st}>
        {(rows) => <Card><Table rows={rows} columns={columns} empty={<Empty text="Không có lịch tái khám" icon="repeat" />} /></Card>}
      </Async>
    </div>
  );
}
