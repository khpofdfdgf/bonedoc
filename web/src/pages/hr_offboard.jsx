// Nghỉ việc: hồ sơ nghỉ việc, danh mục bàn giao, lịch hẹn bị ảnh hưởng, quyết toán lương cuối.
// Thời hạn báo trước và trợ cấp thôi việc theo Bộ luật Lao động; tiền phép chưa nghỉ và dư nợ tạm ứng được tính vào quyết toán.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { formData } from '../lib/form.js';
import { money } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import { useHrRoles } from './hr-people/common.jsx';

const ST = { open: ['warn', 'Đang bàn giao'], completed: ['ok', 'Hoàn tất'], cancelled: ['bad', 'Đã hủy'] };

export default function HrOffboard({ params }) {
  const { canSal } = useHrRoles();
  const { user } = useSession();
  const isHr = (user.roles || []).some((r) => r === 'hr' || r === 'manager');
  const list = useApi('/api/hr/offboardings');
  const emps = useApi(isHr ? '/api/hr/employees' : null);
  const [selId, setSelId] = useState(params?.id ? Number(params.id) : null);
  const [busy, setBusy] = useState(false);

  // Thao tác ghi: báo lỗi kèm các mục bàn giao còn thiếu, rồi tải lại danh sách + chi tiết
  const run = async (fn, msg, ctx) => {
    setBusy(true);
    try {
      const r = await fn();
      if (msg) toast(typeof msg === 'function' ? msg(r) : msg);
      list.reload();
      ctx?.reload?.();
      return r;
    } catch (e) {
      toast(e.message + (e.data?.missing ? ': ' + e.data.missing.map((m) => m.label).join('; ') : ''), true);
      return undefined;
    } finally { setBusy(false); }
  };
  const post = (u, b) => api(u, 'POST', b, { quiet: true });

  const create = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = formData(f);
    b.employee_id = Number(b.employee_id);
    const r = await run(async () => {
      const x = await post('/api/hr/offboardings', b);
      if (x.warning) toast(x.warning, true);
      return x;
    });
    if (r) { f.reset(); setSelId(r.id); }
  };

  return (
    <>
      {isHr && (
        <form className="card" onSubmit={create}>
          <h3>Tạo hồ sơ nghỉ việc</h3>
          <FormGrid>
            <Field label="Nhân viên"><Select name="employee_id" required options={(emps.data || []).filter((e) => e.status !== 'resigned').map((e) => [e.id, `${e.full_name} (${e.code})`])} /></Field>
            <Field label="Hình thức"><Select name="kind" options={[['resignation', 'Tự nghỉ việc'], ['termination', 'Chấm dứt HĐ']]} /></Field>
            <Field label="Ngày báo nghỉ"><input name="notice_date" type="date" required /></Field>
            <Field label="Ngày nghỉ cuối cùng"><input name="last_day" type="date" required /></Field>
            <Field label="Lý do"><input name="reason" /></Field>
          </FormGrid>
          <Button variant="pri" type="submit" icon="plus" busy={busy}>Tạo hồ sơ</Button>
        </form>
      )}
      <Card title="Hồ sơ nghỉ việc">
        <Async state={list}>
          {(rows) => (
            <Table rows={rows} empty={<Empty text="Chưa có hồ sơ nghỉ việc" icon="logout" />} rowClass={(o) => (o.id === selId ? 'on' : '')} columns={[
              { key: 'who', label: 'Nhân viên', render: (o) => `${o.full_name} (${o.code})` },
              { key: 'notice_date', label: 'Báo nghỉ' }, { key: 'last_day', label: 'Ngày cuối' },
              { key: 'short', label: 'Báo trước', render: (o) => (o.short_notice ? <Tag tone="bad">Thiếu (cần {o.required_notice_days} ngày)</Tag> : <Tag tone="ok">Đủ</Tag>) },
              { key: 'status', label: 'Trạng thái', render: (o) => <Tag tone={ST[o.status]?.[0]}>{ST[o.status]?.[1] || o.status}</Tag> },
              { key: 'pending_items', label: 'Mục chưa xong', num: true },
              { key: 'act', label: '', render: (o) => <Button variant="ghost" icon="eye" onClick={() => setSelId(o.id)}>Chi tiết</Button> },
            ]} />
          )}
        </Async>
      </Card>
      {selId && <Detail key={selId} id={selId} isHr={isHr} canSal={canSal} run={run} post={post} busy={busy} />}
    </>
  );
}

function Detail({ id, isHr, canSal, run, post, busy }) {
  const det = useApi(`/api/hr/offboardings/${id}`);
  const stl = useApi(canSal ? `/api/hr/offboardings/${id}/settlement` : null);
  const reload = () => { det.reload(); stl.reload(); };
  const ctx = { reload };
  return (
    <Async state={det}>
      {(d) => (
        <Card title={`Bàn giao: ${d.employee.full_name} (${d.employee.position})`}>
          <Table rows={d.items} empty="Chưa có mục bàn giao" columns={[
            { key: 'done', label: '', render: (i) => (
              <input type="checkbox" checked={!!i.done} disabled={d.status !== 'open' || !isHr || busy} aria-label="Đã xong"
                onChange={(e) => run(() => post(`/api/hr/offboard-items/${i.id}`, { done: e.target.checked }), null, ctx)} />) },
            { key: 'label', label: 'Mục', render: (i) => <>{i.label}{!i.required && <span className="muted"> (tùy chọn)</span>}</> },
            { key: 'note', label: 'Ghi chú' },
          ]} />
          {d.affected_appointments.length > 0 && (
            <>
              <h4>Lịch hẹn từ {d.last_day} cần chuyển bác sĩ</h4>
              <Table rows={d.affected_appointments} columns={[
                { key: 'code', label: 'Mã', render: (a) => a.code || a.id }, { key: 'start_at', label: 'Giờ', render: (a) => a.start_at.replace('T', ' ') }, { key: 'status', label: 'Trạng thái' }]} />
            </>
          )}
          {stl.data && (
            <>
              <h4>Quyết toán lương cuối (ước tính)</h4>
              <Stats>
                <Stat label="Phép chưa nghỉ (ngày)" value={stl.data.leave_unused_days} />
                <Stat label="Tiền phép" value={money(stl.data.leave_payout)} />
                <Stat label="Trợ cấp thôi việc" value={money(stl.data.severance_estimate)} />
                <Stat label="Dư nợ tạm ứng (tự trừ)" value={money(stl.data.advance_outstanding)} />
              </Stats>
              <p className="muted">{stl.data.note}</p>
              {d.status !== 'cancelled' && <Button variant="ghost" icon="coins" busy={busy} onClick={() => run(() => post(`/api/hr/offboardings/${d.id}/apply-settlement`, {}), 'Đã tạo khoản chờ duyệt', ctx)}>Tạo khoản quyết toán (chờ duyệt)</Button>}
            </>
          )}
          <Toolbar>
            {d.status === 'open' && isHr && (
              <>
                <Button variant="pri" icon="check" busy={busy} onClick={() => run(async () => {
                  const r = await post(`/api/hr/offboardings/${d.id}/complete`, {});
                  toast(r.effective_now ? 'Đã khóa tài khoản và chuyển Đã nghỉ việc' : 'Hoàn tất; tài khoản khóa vào ngày ' + r.last_day);
                  if (r.affected_appointments?.length) toast(`${r.affected_appointments.length} lịch hẹn cần chuyển bác sĩ`, true);
                  return r;
                }, null, ctx)}>Hoàn tất nghỉ việc</Button>
                <Button variant="danger" busy={busy} onClick={async () => {
                  const reason = await promptBox('Lý do hủy:', { required: true, title: 'Hủy hồ sơ nghỉ việc', danger: true, okText: 'Hủy hồ sơ' });
                  if (reason) run(() => post(`/api/hr/offboardings/${d.id}/cancel`, { reason }), 'Đã hủy', ctx);
                }}>Hủy hồ sơ</Button>
              </>
            )}
            {d.status === 'completed' && <a className="ghost" target="_blank" rel="noreferrer" href={`/api/hr/offboardings/${d.id}/certificate`}>Giấy xác nhận làm việc</a>}
          </Toolbar>
        </Card>
      )}
    </Async>
  );
}
