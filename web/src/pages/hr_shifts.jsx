// Xếp ca: lịch tuần, ca mẫu, xếp hàng loạt, sao chép, xung đột, xuất bản, đổi ca, ngày lễ.
// Tham số trang: #hr_shifts?week=YYYY-MM-DD (ngày bất kỳ trong tuần; tuần bắt đầu thứ Hai)
import { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { addDays } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox, toast } from '../ui/index.js';
import { mondayOf, StatusTag, useDo } from './hr-pay/common.jsx';

const DN = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const KINDS = [['office', 'Hành chính'], ['doctor', 'Bác sĩ khám'], ['technician', 'Kỹ thuật viên'], ['delivery', 'Giao hàng']];

export default function HrShifts({ params = {} }) {
  const { hasRole } = useSession();
  const canEdit = hasRole('hr') || hasRole('manager');
  const [start, setStart] = useState(mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(params.week || '') ? params.week : undefined));
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start]);
  const year = days[0].slice(0, 4);
  const shifts = useApi(`/api/hr/shifts?from=${days[0]}&to=${days[6]}`);
  const defs = useApi('/api/hr/shift-defs');
  const holidays = useApi('/api/hr/holidays?year=' + year);
  const swaps = useApi('/api/hr/shift-swaps');
  const emps = useApi(canEdit ? '/api/hr/employees' : null);
  const conflicts = useApi(canEdit ? `/api/hr/shifts/conflicts?from=${days[0]}&to=${days[6]}` : null);
  const reloadAll = () => { shifts.reload(); defs.reload(); holidays.reload(); swaps.reload(); conflicts.reload(); };
  const [run, busy] = useDo(reloadAll);

  const list = shifts.data || [];
  const hol = holidays.data || [];
  const names = [...new Map(list.map((s) => [s.employee_id, s.full_name])).entries()];
  const cf = conflicts.data?.conflicts || [];

  const del = async (s) => {
    if (!(await confirmBox('Hủy ca này?', { danger: true, okText: 'Hủy ca' }))) return;
    run(async () => {
      const r = await api('/api/hr/shifts/' + s.id, 'DELETE');
      const n = (r.affected_visits?.length || 0) + (r.affected_appointments?.length || 0);
      toast(n ? `Đã hủy ca. ${n} lịch hẹn/lượt khám bị ảnh hưởng: ${(r.affected_appointments || []).map((a) => a.code).join(', ')}` : 'Đã hủy ca', !!n);
    });
  };
  const bulk = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    b.employee_ids = (b.employee_ids || []).map(Number);
    for (const k of ['def_id', 'start_time', 'end_time', 'room', 'max_patients', 'branch_id']) if (!b[k]) delete b[k];
    run(() => api('/api/hr/shifts/bulk', 'POST', b), (r) => `Đã tạo ${r.created} ca nháp`);
  };
  const post = (url, ok, f) => async (e) => {
    e.preventDefault();
    const form = e.currentTarget, b = formData(form);
    if (f) f(b);
    if (await run(() => api(url, 'POST', b), ok)) form.reset();
  };

  return (
    <>
      <Toolbar>
        <Button variant="ghost" icon="arrow-left" id="prev" onClick={() => setStart(addDays(start, -7))}>Tuần trước</Button>
        <b>{days[0]} đến {days[6]}</b>
        <Button variant="ghost" id="next" onClick={() => setStart(addDays(start, 7))}>Tuần sau</Button>
        {canEdit && <Button variant="pri" icon="check" id="pub" busy={busy} onClick={() => run(() => api('/api/hr/shifts/publish', 'POST', { from: days[0], to: days[6] }), (r) => `Đã xuất bản ${r.published} ca`)}>Xuất bản tuần này</Button>}
        {canEdit && <Button variant="ghost" icon="repeat" id="copy" busy={busy} onClick={() => run(() => api('/api/hr/shifts/copy', 'POST', { from_start: days[0], to_start: addDays(days[0], 7) }), (r) => `Đã sao chép ${r.created} ca (bản nháp)`)}>Sao chép sang tuần sau</Button>}
      </Toolbar>
      <Stats>
        <Stat label="Ca trong tuần" value={list.length} />
        <Stat label="Chưa xuất bản" value={list.filter((s) => s.published === 0).length} />
        <Stat label="Xung đột" value={cf.length} />
      </Stats>
      {cf.length > 0 && (
        <Card className="danger" title="Xung đột cần xử lý trước khi xuất bản" icon="alert-triangle">
          {cf.map((c, i) => <div className="row" key={i}><Tag tone="bad">{c.type}</Tag> {c.message}</div>)}
        </Card>
      )}

      <Card title="Lịch tuần" icon="calendar">
        <Async state={shifts}>
          {() => (
            <Table
              rows={names}
              rowKey={([id]) => id}
              empty={<Empty text="Chưa có ca trong tuần này" icon="calendar" />}
              columns={[
                { key: 'name', label: 'Nhân viên', render: ([, nm]) => nm },
                ...days.map((d, i) => ({
                  key: d,
                  label: <>{DN[i]} {d.slice(8)}{hol.some((h) => h.date === d) && <> <Tag tone="warn">Lễ</Tag></>}</>,
                  render: ([id]) => list.filter((s) => s.employee_id === id && s.work_date === d).map((s) => (
                    <div key={s.id} className={'tag ' + (s.published === 0 ? 'warn' : 'ok')} title={`${s.name || ''} ${s.room || ''}`}>
                      {s.start_time}-{s.end_time}{s.kind === 'doctor' ? ' BS' : ''}{s.room ? ' ' + s.room : ''}
                      {canEdit && <Button variant="ghost" iconOnly icon="x" title="Hủy ca" onClick={() => del(s)} />}
                    </div>
                  )),
                })),
              ]}
            />
          )}
        </Async>
      </Card>

      {canEdit && (
        <>
          <Card title="Xếp ca hàng loạt (bản nháp)">
            <form onSubmit={bulk} id="bulk-form" key={days[0]}>
              <FormGrid>
                <Field label="Nhân viên (giữ Ctrl để chọn nhiều)">
                  <select name="employee_ids" multiple size={6}>
                    {(emps.data || []).filter((e) => e.status !== 'resigned').map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                  </select>
                </Field>
                <Field label="Ca mẫu">
                  <Select name="def_id" placeholder="(Nhập giờ)" options={(defs.data || []).filter((d) => d.active).map((d) => [d.id, `${d.name} ${d.start_time}-${d.end_time}${d.overnight ? ' (qua đêm)' : ''}`])} />
                </Field>
                <Field label="Giờ vào"><input name="start_time" type="time" /></Field>
                <Field label="Giờ ra"><input name="end_time" type="time" /></Field>
                <Field label="Từ ngày"><input name="from" type="date" defaultValue={days[0]} required /></Field>
                <Field label="Đến ngày"><input name="to" type="date" defaultValue={days[6]} required /></Field>
                <Field label="Loại"><Select name="kind" options={KINDS} /></Field>
                <Field label="Phòng"><input name="room" /></Field>
                <Field label="Chi nhánh làm việc (mã số, để trống = chi nhánh của nhân viên; chỉ khu vực đã liên kết phần Nhân sự)"><input name="branch_id" type="number" min="1" /></Field>
                <Field label="Số lượt tối đa"><input name="max_patients" type="number" /></Field>
                <label><input type="checkbox" name="skip_sunday" defaultChecked /> Bỏ Chủ nhật</label>
              </FormGrid>
              <Button variant="pri" type="submit" icon="plus" busy={busy}>Xếp ca</Button>
            </form>
          </Card>

          <Card title="Ca mẫu">
            <Async state={defs}>
              {(rows) => (
                <Table
                  rows={rows}
                  empty="Chưa có ca mẫu"
                  emptyIcon="clock"
                  columns={[
                    { key: 'name', label: 'Tên' },
                    { key: 'time', label: 'Giờ', render: (d) => <>{d.start_time}-{d.end_time}{d.overnight ? <> <Tag tone="warn">Qua đêm</Tag></> : null}</> },
                    { key: 'late_grace_min', label: 'Ngưỡng trễ (phút)', num: true, render: (d) => d.late_grace_min ?? 'Mặc định (5)' },
                  ]}
                />
              )}
            </Async>
            <form onSubmit={post('/api/hr/shift-defs', 'Đã thêm ca mẫu', (b) => { if (b.late_grace_min == null) delete b.late_grace_min; })} id="def-form">
              <FormGrid>
                <Field label="Tên ca"><input name="name" required /></Field>
                <Field label="Giờ vào"><input name="start_time" type="time" required /></Field>
                <Field label="Giờ ra"><input name="end_time" type="time" required /></Field>
                <Field label="Ngưỡng trễ (phút)"><input name="late_grace_min" type="number" min="0" max="120" placeholder="5" /></Field>
                <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm ca mẫu</Button></div>
              </FormGrid>
            </form>
          </Card>

          <Card title="Ngày lễ (dùng tính hệ số tăng ca)">
            <Table
              rows={hol}
              empty="Chưa có ngày lễ năm này"
              emptyIcon="calendar"
              columns={[
                { key: 'date', label: 'Ngày' }, { key: 'name', label: 'Tên' },
                { key: 'act', label: '', render: (h) => <Button variant="ghost" iconOnly icon="trash" title="Xóa ngày lễ" onClick={() => run(() => api('/api/hr/holidays/' + h.id, 'DELETE'), 'Đã xóa')} /> },
              ]}
            />
            <form onSubmit={post('/api/hr/holidays', 'Đã thêm ngày lễ')} id="hol-form">
              <FormGrid>
                <Field label="Ngày"><input name="date" type="date" required /></Field>
                <Field label="Tên"><input name="name" required /></Field>
                <div>
                  <Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm</Button>{' '}
                  <Button variant="ghost" id="hol-seed" onClick={() => run(() => api('/api/hr/holidays/seed', 'POST', { year: Number(year) }), (r) => r.note || 'Đã thêm')}>Thêm lễ dương lịch {year}</Button>
                </div>
              </FormGrid>
            </form>
          </Card>
        </>
      )}

      <Card title="Đổi ca" icon="repeat">
        <Async state={swaps}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có yêu cầu đổi ca"
              emptyIcon="repeat"
              columns={[
                { key: 'shift', label: 'Ca', render: (w) => `${w.work_date} ${w.start_time}-${w.end_time}` },
                { key: 'from_name', label: 'Từ' }, { key: 'to_name', label: 'Sang' },
                { key: 'status', label: 'Trạng thái', render: (w) => <StatusTag status={w.status} map={{ approved: ['ok', 'Đã duyệt'], pending: ['warn', 'Chờ duyệt'], rejected: ['bad', 'Từ chối'] }} /> },
                {
                  key: 'act', label: '',
                  render: (w) => canEdit && w.status === 'pending' && (
                    <div className="toolbar">
                      <Button variant="pri" disabled={busy} onClick={() => run(() => api(`/api/hr/shift-swaps/${w.id}/decide`, 'POST', { approve: true }), 'Đã duyệt')}>Duyệt</Button>
                      <Button variant="ghost" disabled={busy} onClick={() => run(() => api(`/api/hr/shift-swaps/${w.id}/decide`, 'POST', { approve: false }), 'Đã từ chối')}>Từ chối</Button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Async>
        {list.length > 0 && (
          <form onSubmit={post('/api/hr/shift-swaps', 'Đã gửi yêu cầu', (b) => { b.shift_id = Number(b.shift_id); b.to_employee_id = Number(b.to_employee_id); })} id="swap-form">
            <FormGrid>
              <Field label="Ca của tôi / cần đổi"><Select name="shift_id" options={list.map((s) => [s.id, `${s.full_name} ${s.work_date} ${s.start_time}-${s.end_time}`])} /></Field>
              <Field label="Người nhận ca"><Select name="to_employee_id" options={names.map(([id, nm]) => [id, nm])} /></Field>
              <Field label="Lý do"><input name="reason" /></Field>
              <div><Button variant="pri" type="submit" busy={busy}>Gửi yêu cầu</Button></div>
            </FormGrid>
          </form>
        )}
      </Card>
    </>
  );
}
