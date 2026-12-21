// Bảng công: tổng hợp tháng, bất thường, điều chỉnh, khóa; máy chấm công, QR, duyệt chấm công chờ duyệt.
// Tham số trang: #hr_timesheet?month=YYYY-MM&abnormal=1
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { qs, thisMonth } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Muted, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, confirmBox } from '../ui/index.js';
import { LEGAL, sumBy, useDo } from './hr-pay/common.jsx';

export default function HrTimesheet({ params = {} }) {
  const { hasRole } = useSession();
  const isHr = hasRole('hr') || hasRole('manager');
  const [month, setMonth] = useState(/^\d{4}-\d{2}$/.test(params.month || '') ? params.month : thisMonth());
  const [abn, setAbn] = useState(params.abnormal === '1');
  const [detail, setDetail] = useState(null);   // employee_id đang xem chi tiết công
  const [qr, setQr] = useState('');
  const ts = useApi(`/api/hr/timesheet${qs({ month, abnormal: abn })}`);
  const dt = useApi(detail ? `/api/hr/timesheet/${detail}?month=${month}` : null);
  const devices = useApi(isHr ? '/api/hr/devices' : null);
  const pending = useApi(isHr ? '/api/hr/checkins?status=pending' : null);
  const tdev = useApi(isHr ? '/api/hr/trusted-devices' : null);
  const fence = useApi(isHr ? '/api/hr/geofence' : null);
  const reloadAll = () => { ts.reload(); if (detail) dt.reload(); devices.reload(); pending.reload(); tdev.reload(); fence.reload(); };
  const [run, busy] = useDo(reloadAll);
  const rows = ts.data?.rows || [];
  const locked = !!ts.data?.locked;

  const lock = async () => { if (await confirmBox('Khóa bảng công tháng này?', { okText: 'Khóa' })) run(() => api(`/api/hr/timesheet/${month}/lock`, 'POST', {}), 'Đã khóa'); };
  const unlock = async () => {
    const reason = await promptBox('Lý do mở khóa (ghi nhật ký):', { required: true });
    if (reason) run(() => api(`/api/hr/timesheet/${month}/unlock`, 'POST', { reason }), 'Đã mở khóa');
  };
  const sync = async (d) => {
    const txt = await promptBox('Dán log, mỗi dòng: mã NV,YYYY-MM-DDTHH:mm:ss', { required: true, multiline: true });
    if (!txt) return;
    const logs = txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [code, t] = l.split(','); return { code: code.trim(), ts: (t || '').trim() }; });
    run(() => api(`/api/hr/devices/${d.id}/sync`, 'POST', { logs }), (r) => `Nhận ${r.accepted}, trùng ${r.duplicate}, không rõ ${r.unknown}, bù ${r.backfill}`);
  };
  const adjust = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, x = formData(f);
    x.employee_id = Number(detail);
    x.day_value = Number(x.day_value);
    for (const k of ['check_in', 'check_out']) if (!x[k]) delete x[k];
    if (await run(() => api('/api/hr/attendance', 'POST', x), 'Đã điều chỉnh công')) f.reset();
  };
  const saveFence = (e) => {
    e.preventDefault();
    const b = formData(e.currentTarget);
    run(() => api('/api/hr/geofence', 'PUT', { lat: Number(b.lat), lng: Number(b.lng), radius_m: Number(b.radius_m) }), 'Đã lưu vùng');
  };
  const addDevice = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await run(() => api('/api/hr/devices', 'POST', formData(f)), 'Đã thêm thiết bị')) f.reset();
  };
  const review = (url, ok) => run(() => api(url, 'POST', { approve: ok }), ok ? 'Đã duyệt' : 'Đã từ chối');

  return (
    <>
      <Toolbar>
        <Field label="Tháng"><input type="month" id="ts-month" value={month} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setDetail(null); } }} /></Field>
        <label><input type="checkbox" id="ts-abn" checked={abn} onChange={(e) => setAbn(e.target.checked)} /> Chỉ dòng bất thường</label>
        <a className="ghost" href={`/api/hr/timesheet?month=${month}&format=csv`} download>Xuất CSV</a>
        <Tag tone={locked ? 'bad' : 'ok'}>{locked ? 'Đã khóa' : 'Đang mở'}</Tag>
        {isHr && (locked
          ? <Button variant="ghost" icon="lock" id="ts-unlock" disabled={busy} onClick={unlock}>Mở khóa</Button>
          : <Button variant="pri" icon="lock" id="ts-lock" disabled={busy} onClick={lock}>Khóa bảng công</Button>)}
      </Toolbar>
      <Stats>
        <Stat label="Nhân viên" value={rows.length} />
        <Stat label="Tổng ngày công" value={sumBy(rows, 'work_days')} />
        <Stat label="Lượt đi trễ" value={sumBy(rows, 'late_count')} />
        <Stat label="Giờ tăng ca" value={sumBy(rows, 'ot_hours')} />
      </Stats>

      <Card title={`Bảng công tháng ${month}`} icon="calendar-clock">
        <Async state={ts}>
          {(t) => (
            <Table
              rows={t.rows}
              rowKey="employee_id"
              empty="Không có dữ liệu"
              rowClass={(r) => (r.abnormal ? 'warn' : '')}
              columns={[
                { key: 'code', label: 'Mã' }, { key: 'name', label: 'Họ tên' }, { key: 'department', label: 'Phòng ban' },
                { key: 'work_days', label: 'Ngày công', num: true },
                { key: 'leave_paid', label: 'Nghỉ có lương', num: true },
                { key: 'leave_unpaid', label: 'Nghỉ không lương', num: true },
                { key: 'late', label: 'Trễ (lần/phút)', num: true, render: (r) => `${r.late_count}/${r.late_min}` },
                { key: 'ot_hours', label: 'Tăng ca (giờ)', num: true },
                { key: 'flags', label: 'Bất thường', render: (r) => r.flags.map((f) => <Tag key={f} tone="warn">{f}</Tag>) },
                { key: 'act', label: '', render: (r) => <Button variant="ghost" icon="eye" data-act="detail" onClick={() => setDetail(r.employee_id)}>Chi tiết</Button> },
              ]}
            />
          )}
        </Async>
        <Muted>{LEGAL.overtime}</Muted>
      </Card>

      {detail && (
        <Async state={dt}>
          {(r) => (
            <Card title="Chi tiết công" actions={<Button variant="ghost" onClick={() => setDetail(null)}>Đóng</Button>}>
              <Table
                rows={r.days}
                rowKey="date"
                rowClass={(d) => (d.leave ? 'warn' : '')}
                columns={[
                  { key: 'date', label: 'Ngày', render: (d) => <>{d.date}{d.sunday ? ' (CN)' : ''}{d.holiday && <> <Tag tone="warn">Lễ</Tag></>}</> },
                  { key: 'check_in', label: 'Vào' }, { key: 'check_out', label: 'Ra' },
                  { key: 'day_value', label: 'Công', num: true },
                  { key: 'late_min', label: 'Trễ', num: true, render: (d) => d.late_min || '' },
                  { key: 'note', label: 'Ghi chú', render: (d) => <>{d.leave && <Tag tone="ok">Nghỉ {d.leave}</Tag>} {d.note || ''}</> },
                ]}
              />
              {isHr && !r.locked && (
                <form onSubmit={adjust} id="adj-form">
                  <FormGrid>
                    <Field label="Ngày"><input name="work_date" type="date" required /></Field>
                    <Field label="Vào"><input name="check_in" type="time" /></Field>
                    <Field label="Ra"><input name="check_out" type="time" /></Field>
                    <Field label="Công"><Select name="day_value" options={['1', '0.5', '0']} /></Field>
                    <Field label="Lý do (bắt buộc)"><input name="note" required /></Field>
                    <div><Button variant="pri" type="submit" icon="save" busy={busy}>Điều chỉnh công</Button></div>
                  </FormGrid>
                </form>
              )}
              <h3>Lịch sử điều chỉnh</h3>
              <Table
                rows={r.history}
                rowKey={(h, i) => i}
                empty="Chưa có điều chỉnh"
                columns={[
                  { key: 'at', label: 'Thời điểm' }, { key: 'work_date', label: 'Ngày công' },
                  { key: 'old_json', label: 'Trước' }, { key: 'new_json', label: 'Sau' }, { key: 'note', label: 'Lý do' },
                ]}
              />
            </Card>
          )}
        </Async>
      )}

      {isHr && (
        <>
          <Card title="Chấm công chờ duyệt (QR bị gắn cờ)" icon="alert-triangle">
            <Table
              rows={pending.data || []}
              empty="Không có bản ghi chờ duyệt"
              emptyIcon="check"
              columns={[
                { key: 'full_name', label: 'Nhân viên' }, { key: 'ts', label: 'Giờ máy chủ' },
                { key: 'flags', label: 'Cờ', render: (c) => c.flags.map((f) => <Tag key={f} tone="bad">{f}</Tag>) },
                {
                  key: 'act', label: '',
                  render: (c) => (
                    <div className="toolbar">
                      <Button variant="pri" disabled={busy} onClick={() => review(`/api/hr/checkins/${c.id}/review`, true)}>Duyệt</Button>
                      <Button variant="ghost" disabled={busy} onClick={() => review(`/api/hr/checkins/${c.id}/review`, false)}>Từ chối</Button>
                    </div>
                  ),
                },
              ]}
            />
            <h3>Thiết bị di động đăng ký chấm công</h3>
            <Table
              rows={tdev.data || []}
              empty="Chưa có thiết bị đăng ký"
              emptyIcon="phone"
              columns={[
                { key: 'full_name', label: 'Nhân viên' },
                { key: 'label', label: 'Thiết bị', render: (d) => d.label || d.fingerprint },
                { key: 'status', label: 'Trạng thái' },
                {
                  key: 'act', label: '',
                  render: (d) => d.status === 'pending' && (
                    <div className="toolbar">
                      <Button variant="pri" disabled={busy} onClick={() => review(`/api/hr/trusted-devices/${d.id}/decide`, true)}>Duyệt</Button>
                      <Button variant="ghost" disabled={busy} onClick={() => review(`/api/hr/trusted-devices/${d.id}/decide`, false)}>Từ chối</Button>
                    </div>
                  ),
                },
              ]}
            />
          </Card>

          <Card title="Mã QR chấm công và vùng cho phép" icon="scan">
            <Toolbar>
              <Button variant="pri" icon="refresh" id="qr-new" onClick={async () => { const r = await run(() => api('/api/hr/qr/current')); if (r && r !== true) setQr(r.token); }}>Tạo mã QR mới</Button>
              <input id="qr-token" value={qr} readOnly placeholder="Mã QR (hết hạn sau 60 giây)" aria-label="Mã QR hiện tại" />
            </Toolbar>
            {fence.data !== undefined && (
              <form onSubmit={saveFence} id="fence-form" key={JSON.stringify(fence.data)}>
                <FormGrid>
                  <Field label="Vĩ độ"><input name="lat" type="number" step="any" defaultValue={fence.data?.lat ?? ''} required /></Field>
                  <Field label="Kinh độ"><input name="lng" type="number" step="any" defaultValue={fence.data?.lng ?? ''} required /></Field>
                  <Field label="Bán kính (m)"><input name="radius_m" type="number" defaultValue={fence.data?.radius_m ?? 100} required /></Field>
                  <div><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu vùng</Button></div>
                </FormGrid>
              </form>
            )}
          </Card>

          <Card title="Máy chấm công vân tay/khuôn mặt" icon="settings">
            <Muted>Chế độ mock: nhập log (mỗi dòng: mã NV, thời điểm) để đồng bộ. Kết nối máy thật cần đăng ký với nhà cung cấp máy.</Muted>
            <Table
              rows={devices.data || []}
              empty="Chưa có thiết bị"
              emptyIcon="settings"
              columns={[
                { key: 'name', label: 'Tên' }, { key: 'kind', label: 'Loại' },
                { key: 'last_seen', label: 'Lần đồng bộ cuối', render: (d) => d.last_seen || 'Chưa bao giờ' },
                { key: 'offline', label: 'Tình trạng', render: (d) => <Tag tone={d.offline ? 'bad' : 'ok'}>{d.offline ? 'Mất kết nối' : 'Hoạt động'}</Tag> },
                { key: 'act', label: '', render: (d) => <Button variant="ghost" icon="refresh" onClick={() => sync(d)}>Đồng bộ log</Button> },
              ]}
            />
            <form onSubmit={addDevice} id="dev-form">
              <FormGrid>
                <Field label="Tên thiết bị"><input name="name" required /></Field>
                <Field label="Loại"><Select name="kind" options={[['fingerprint', 'Vân tay'], ['face', 'Khuôn mặt']]} /></Field>
                <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm thiết bị</Button></div>
              </FormGrid>
            </form>
          </Card>
        </>
      )}
    </>
  );
}
