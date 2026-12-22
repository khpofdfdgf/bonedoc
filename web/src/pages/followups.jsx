// Tái khám: danh sách theo hạn, quá hạn/mất dấu, đặt lịch, huỷ, tạo nhắc và gửi nhắc (mô phỏng).
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Select, Table, Tag, Toolbar, promptBox } from '../ui/index.js';

const STATUS = { pending: 'Chờ đặt', booked: 'Đã đặt', attended: 'Đã đến' };

export default function Followups() {
  const { hasRole } = useSession();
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
  const [gen] = useAction(async () => api('/api/reception/reminders/generate', 'POST'), { ok: (r) => 'Đã xếp hàng ' + r.queued + ' nhắc' });
  const [dsp] = useAction(async () => api('/api/reception/reminders/dispatch', 'POST'), { ok: (r) => `Đã gửi ${r.sent}, bỏ ${r.skipped} (lịch đã huỷ hoặc dời quá 24 giờ), chờ ${r.deferred} (khung yên tĩnh, giới hạn gửi, hoặc lịch online chờ nhân viên xác nhận), lỗi ${r.failed} (${r.mode})` });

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

  return (
    <div data-page="followups">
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
      <p className="muted">Gửi SMS/Zalo đang ở chế độ mô phỏng: cần đăng ký nhà cung cấp trước khi dùng thật.</p>
      <Async state={st}>
        {(rows) => <Card><Table rows={rows} columns={columns} empty={<Empty text="Không có lịch tái khám" icon="repeat" />} /></Card>}
      </Async>
    </div>
  );
}
