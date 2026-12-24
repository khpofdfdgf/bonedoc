// Cổng nhân viên tự phục vụ: chỉ dữ liệu của chính người dùng (máy chủ không nhận mã nhân viên khác). Thông báo tự làm mới 30 giây.
// Phiếu lương tải về dạng mã hóa; đổi thông tin nhạy cảm (tài khoản ngân hàng, MST) cần nhân sự duyệt (bảo vệ dữ liệu cá nhân).
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi, useInterval } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { money } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag, promptBox } from '../ui/index.js';
import { NoProfile, numOrU, useHrRoles } from './hr-people/common.jsx';
import { ProtectedPdfButton } from './hr-pay/common.jsx';

// Hoa hồng tạm tính tháng này (cộng vào lương ngay khi làm; số chốt ở phiếu lương). Không có quy tắc khớp thì ẩn.
function MyCommission() {
  const c = useApi('/api/hr/my-commission');
  const d = c.data;
  if (!d?.employee || (!d.lines?.length && !d.thresholds?.length)) return null;
  return (
    <Card title="Hoa hồng tạm tính tháng này" icon="coins" id="my-commission">
      <Stats>
        <Stat label={`Từ ${d.from} đến ${d.to}`} value={money(d.total)} />
        {d.thresholds.map((x) => (
          <Stat key={x.rule_id} label={`${x.name || 'Ngưỡng'}: cần ${money(x.min_total)}`} value={x.reached ? 'Đã đạt' : `Còn ${money(x.min_total - x.total)}`} />
        ))}
      </Stats>
      <p className="muted">Số tạm tính theo dịch vụ đã xong. Số chính thức nằm ở phiếu lương khi chốt kỳ.</p>
    </Card>
  );
}

export default function HrPortal() {
  const p = useApi('/api/hr/portal');
  return (
    <Async state={p}>
      {(d) => (d.employee ? <Portal p={d} reload={p.reload} /> : <NoProfile />)}
    </Async>
  );
}

function Portal({ p, reload }) {
  const { canEdit: isHr } = useHrRoles();
  const e = p.employee, att = p.today_attendance;
  const notes = useApi('/api/hr/notifications');
  const changes = useApi('/api/hr/profile-changes');
  const complaints = useApi('/api/hr/payslip-complaints');
  const [unread, setUnread] = useState(p.unread);
  useEffect(() => setUnread(p.unread), [p.unread]);
  useInterval(() => { api('/api/hr/notifications?unread=1', 'GET', undefined, { quiet: true }).then((n) => setUnread(n.length), () => {}); }, 30000);
  const all = () => { reload(); notes.reload(); changes.reload(); complaints.reload(); };

  const [check, sk] = useAction(() => api('/api/hr/attendance/check', 'POST', {}), { ok: (r) => (r.type === 'in' ? 'Đã chấm công vào' : 'Đã chấm công ra'), after: all });
  const [readAll, sr] = useAction(() => api('/api/hr/notifications/read', 'POST', {}), { after: all });
  const [leave, sl] = useAction((b) => api('/api/hr/leaves', 'POST', b), { ok: 'Đã gửi đơn nghỉ', after: all });
  const [ot, so] = useAction((b) => api('/api/hr/overtime', 'POST', b), { ok: 'Đã gửi đăng ký tăng ca', after: all });
  const [adv, sa] = useAction((b) => api('/api/hr/advances', 'POST', b), { ok: 'Đã gửi đề nghị tạm ứng', after: all });
  const [prof, sp] = useAction((b) => api('/api/hr/portal/profile', 'POST', b), { ok: (r) => `Đã cập nhật ${r.applied.length} trường, ${r.pending.length} trường chờ duyệt`, after: all });
  const [decide] = useAction((id, approve) => api(`/api/hr/profile-changes/${id}/decide`, 'POST', { approve }), { ok: 'Đã xử lý', after: all });
  const [complain] = useAction((id, content) => api(`/api/hr/payslips/${id}/complaints`, 'POST', { content }), { ok: 'Đã gửi khiếu nại', after: all });

  const submit = (fn, fix) => async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    const r = await fn(fix ? fix(formData(f)) : formData(f));
    if (r && fix !== null) f.reset();
  };
  const complaint = async (s) => {
    const content = await promptBox('Nội dung khiếu nại (tối thiểu 10 ký tự):', { required: true, multiline: true, title: `Khiếu nại phiếu lương ${s.month}` });
    if (content) complain(s.id, content);
  };
  const pending = p.pending.leaves + p.pending.overtime + p.pending.advances + p.pending.profile_changes;
  const chTone = (s) => (s === 'approved' ? 'ok' : s === 'rejected' ? 'bad' : 'warn');

  return (
    <>
      <Stats>
        <Stat label="Phép năm còn lại" value={`${p.leave.remaining}/${p.leave.quota}`} />
        <Stat label="Giờ nghỉ bù" value={p.leave.comp_hours} />
        <Stat label="Dư nợ tạm ứng" value={money(p.advance.outstanding)} />
        <Stat label="Tiết CME" value={p.training.cme_total} />
        <Stat label="Đơn chờ duyệt" value={pending} />
      </Stats>
      <Card title="Chấm công hôm nay" icon="timer">
        <p>
          {att ? <>Vào: <b>{att.check_in || '--'}</b> Ra: <b>{att.check_out || '--'}</b>{att.late_min ? <> <Tag tone="warn">Trễ {att.late_min} phút</Tag></> : null}</> : 'Chưa chấm công.'}
        </p>
        <Button variant="pri" icon="check" busy={sk} onClick={() => check()}>Chấm công</Button>
      </Card>
      <Card title="Thông báo" icon="bell" actions={<Tag tone={unread ? 'warn' : 'ok'}>{unread} chưa đọc</Tag>}>
        <Async state={notes}>
          {(rows) => (rows.length
            ? rows.slice(0, 8).map((n) => <div key={n.id}>{!n.read_at && <b>• </b>}{n.title} <span className="muted">{n.created_at}</span></div>)
            : <Empty text="Không có thông báo" icon="bell" />)}
        </Async>
        <Button variant="ghost" busy={sr} onClick={() => readAll()}>Đánh dấu đã đọc</Button>
      </Card>
      <Card title="Ca làm 14 ngày tới" icon="calendar-clock">
        <Table rows={p.shifts} rowKey={(s, i) => `${s.work_date}-${s.start_time}-${i}`} empty={<Empty text="Chưa có ca được xuất bản" icon="calendar" />} columns={[
          { key: 'work_date', label: 'Ngày' }, { key: 'time', label: 'Giờ', render: (s) => `${s.start_time}-${s.end_time}` }, { key: 'name', label: 'Ca' }, { key: 'room', label: 'Phòng' }]} />
      </Card>
      <Card title="Gửi đơn" icon="plus">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 16 }}>
          <form onSubmit={submit(leave)}>
            <b>Xin nghỉ phép</b>
            <Field label="Loại"><Select name="type" options={[['annual', 'Phép năm'], ['sick', 'Ốm'], ['unpaid', 'Không lương'], ['comp', 'Nghỉ bù'], ['other', 'Khác']]} /></Field>
            <Field label="Từ"><input type="date" name="from_date" required /></Field>
            <Field label="Đến"><input type="date" name="to_date" required /></Field>
            <Field label="Lý do"><input name="reason" /></Field>
            <Button variant="pri" type="submit" busy={sl}>Gửi</Button>
          </form>
          <form onSubmit={submit(ot, (b) => ({ ...b, hours: Number(b.hours) }))}>
            <b>Đăng ký tăng ca</b>
            <Field label="Ngày"><input type="date" name="work_date" required /></Field>
            <Field label="Số giờ"><input type="number" step="0.5" name="hours" required /></Field>
            <Field label="Loại ngày"><Select name="day_type" options={[['weekday', 'Ngày thường'], ['weekly_off', 'Ngày nghỉ'], ['holiday', 'Ngày lễ']]} /></Field>
            <label><input type="checkbox" name="consent" /> Tôi đồng ý làm thêm giờ</label>
            <Button variant="pri" type="submit" busy={so}>Gửi</Button>
          </form>
          <form onSubmit={submit(adv, (b) => ({ ...b, amount: numOrU(b.amount), installments: numOrU(b.installments) }))}>
            <b>Xin tạm ứng</b>
            <Field label="Số tiền (VND)"><input type="number" name="amount" required /></Field>
            <Field label="Số kỳ trừ"><input type="number" name="installments" defaultValue="1" min="1" max="12" /></Field>
            <Field label="Lý do"><input name="reason" /></Field>
            <Button variant="pri" type="submit" busy={sa}>Gửi</Button>
          </form>
        </div>
      </Card>
      <Card title="Thông tin cá nhân" icon="user">
        <form onSubmit={submit(prof, null)}>
          <FormGrid>
            <Field label="Điện thoại"><input name="phone" defaultValue={e.phone || ''} /></Field>
            <Field label="Email"><input name="email" defaultValue={e.email || ''} /></Field>
            <Field label="Địa chỉ"><input name="address" defaultValue={e.address || ''} /></Field>
            <Field label="Liên hệ khẩn cấp"><input name="emergency_contact" defaultValue={e.emergency_contact || ''} /></Field>
            <Field label="Số tài khoản (cần duyệt)"><input name="bank_account" defaultValue={e.bank_account || ''} /></Field>
            <Field label="Ngân hàng (cần duyệt)"><input name="bank_name" defaultValue={e.bank_name || ''} /></Field>
            <Field label="Mã số thuế (cần duyệt)"><input name="tax_code" defaultValue={e.tax_code || ''} /></Field>
            <div><Button variant="pri" type="submit" icon="save" busy={sp}>Lưu</Button></div>
          </FormGrid>
        </form>
        {changes.data?.length > 0 && (
          <Table rows={changes.data} columns={[
            { key: 'field', label: 'Trường' }, { key: 'new_value', label: 'Mới' },
            { key: 'status', label: 'Trạng thái', render: (c) => <Tag tone={chTone(c.status)}>{c.status}</Tag> },
            ...(isHr ? [{ key: 'full_name', label: 'Nhân viên' }, { key: 'act', label: '', render: (c) => (c.status === 'pending' ? (
              <span className="inline"><Button variant="pri" onClick={() => decide(c.id, true)}>Duyệt</Button><Button variant="ghost" onClick={() => decide(c.id, false)}>Từ chối</Button></span>) : null) }] : [])]} />
        )}
      </Card>
      <MyCommission />
      <Card title="Phiếu lương và hợp đồng" icon="receipt">
        <Table rows={p.payslips} empty={<Empty text="Chưa có phiếu lương được chốt" icon="receipt" />} columns={[
          { key: 'month', label: 'Tháng' }, { key: 'net', label: 'Thực lĩnh', num: true, render: (s) => money(s.net) },
          { key: 'act', label: '', render: (s) => (
            <span className="inline" style={{ flexWrap: 'wrap' }}>
              <a className="ghost" target="_blank" rel="noreferrer" href={`/api/hr/payslips/${s.id}/print`}>Xem</a>
<a className="ghost" href={`/api/hr/payslips/${s.id}/pdf`} download>Tải PDF</a>
              <ProtectedPdfButton slipId={s.id} />
              <Button variant="ghost" onClick={() => complaint(s)}>Khiếu nại</Button>
            </span>) }]} />
        {complaints.data?.length > 0 && (
          <>
            <h4>Khiếu nại</h4>
            <Table rows={complaints.data} columns={[{ key: 'month', label: 'Kỳ' }, { key: 'content', label: 'Nội dung' }, { key: 'status', label: 'Trạng thái' }, { key: 'response', label: 'Phản hồi' }]} />
          </>
        )}
        <h4>Hợp đồng</h4>
        {p.contracts.length
          ? p.contracts.map((c) => (
            <div key={c.id}>{c.number} ({c.type}) {c.start_date}{c.end_date ? ' → ' + c.end_date : ''}{' '}
              <a className="ghost" target="_blank" rel="noreferrer" href={`/api/hr/contracts/${c.id}/print`}>In</a> <a className="ghost" href={`/api/hr/contracts/${c.id}/pdf`} download>Tải PDF</a></div>))
          : <span className="muted">Chưa có</span>}
      </Card>
    </>
  );
}
