// Tuyển dụng: nhu cầu, ứng viên theo giai đoạn, phỏng vấn, chuyển thành nhân viên, báo cáo nguồn.
// Vị trí y tế cần chứng chỉ hành nghề: nhập số chứng chỉ và hạn trước khi nhận việc. Hồ sơ ứng viên là dữ liệu cá nhân, chỉ nhân sự/quản lý xem.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { Async, Button, Card, Empty, Field, FormGrid, Modal, Select, Stat, Stats, Table, Tag, confirmBox, promptBox, toast } from '../ui/index.js';
import { dropEmpty, numOrU } from './hr-people/common.jsx';

const STAGES = [['new', 'Mới'], ['screening', 'Sàng lọc'], ['interview', 'Phỏng vấn'], ['offer', 'Đề nghị'], ['hired', 'Nhận việc'], ['rejected', 'Từ chối']];

export default function HrRecruit() {
  const reqs = useApi('/api/hr/requisitions');
  const cands = useApi('/api/hr/candidates');
  const rep = useApi('/api/hr/recruit/report');
  const upcoming = useApi('/api/hr/interviews/upcoming?hours=168');
  const [dlg, setDlg] = useState(null);   // { kind: 'interview'|'license'|'convert'|'result', id }
  const reload = () => { reqs.reload(); cands.reload(); rep.reload(); upcoming.reload(); };

  const [addReq, sr] = useAction((b) => api('/api/hr/requisitions', 'POST', b), { ok: 'Đã thêm nhu cầu', after: reload });
  const [stage, sg] = useAction((id, body) => api(`/api/hr/candidates/${id}/stage`, 'POST', body), { after: reload });
  const [addCand, sc] = useAction(async (b) => {
    try { return await api('/api/hr/candidates', 'POST', b, { quiet: true }); } catch (e) {
      if (/trùng/.test(e.message) && (await confirmBox(e.message + '\nVẫn thêm?', { okText: 'Vẫn thêm' }))) return api('/api/hr/candidates', 'POST', { ...b, allow_duplicate: true });
      toast(e.message, true);
      throw e;
    }
  }, { ok: 'Đã thêm ứng viên', after: reload });

  const reject = async (c) => {
    const note = await promptBox('Lý do từ chối:', { required: true, title: 'Từ chối ' + c.full_name, danger: true, okText: 'Từ chối' });
    if (note) stage(c.id, { stage: 'rejected', note });
  };
  const submitReq = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = dropEmpty(formData(f), ['deadline', 'salary_min', 'salary_max']);
    if (await addReq(b)) f.reset();
  };
  const submitCand = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = formData(f);
    b.requisition_id = numOrU(b.requisition_id);
    if (await addCand(b)) f.reset();
  };

  return (
    <>
      <Stats>
        <Stat label="Nhu cầu đang mở" value={reqs.data ? reqs.data.filter((r) => r.status === 'open').length : '…'} />
        <Stat label="Ứng viên" value={cands.data ? cands.data.length : '…'} />
        <Stat label="Phỏng vấn 7 ngày tới" value={upcoming.data ? upcoming.data.length : '…'} />
      </Stats>
      <Card title="Nhu cầu tuyển dụng" icon="briefcase">
        <Async state={reqs}>
          {(rows) => <Table rows={rows} empty={<Empty text="Chưa có nhu cầu tuyển" icon="briefcase" />} columns={[
            { key: 'title', label: 'Tiêu đề', render: (r) => <>{r.title}{r.license_required ? <> <Tag tone="warn">Cần CCHN</Tag></> : null}</> },
            { key: 'position', label: 'Vị trí' }, { key: 'headcount', label: 'SL', num: true }, { key: 'deadline', label: 'Hạn' },
            { key: 'candidates', label: 'Ứng viên', num: true }, { key: 'hired', label: 'Đã nhận', num: true },
            { key: 'status', label: 'Trạng thái', render: (r) => <Tag tone={r.status === 'open' ? 'ok' : 'warn'}>{r.status}</Tag> }]} />}
        </Async>
        <form className="form-grid" onSubmit={submitReq}>
          <Field label="Tiêu đề"><input name="title" required /></Field>
          <Field label="Vị trí"><input name="position" required /></Field>
          <Field label="Số lượng"><input name="headcount" type="number" min="1" defaultValue="1" /></Field>
          <Field label="Lương tối thiểu"><input name="salary_min" type="number" /></Field>
          <Field label="Lương tối đa"><input name="salary_max" type="number" /></Field>
          <Field label="Hạn tuyển"><input name="deadline" type="date" /></Field>
          <Field label=""><span><input type="checkbox" name="license_required" /> Vị trí y tế (cần chứng chỉ hành nghề)</span></Field>
          <div><Button variant="pri" type="submit" icon="plus" busy={sr}>Thêm nhu cầu</Button></div>
        </form>
      </Card>
      <Card title="Thêm ứng viên" icon="user-plus">
        <form className="form-grid" onSubmit={submitCand}>
          <Field label="Họ tên"><input name="full_name" required /></Field>
          <Field label="Số điện thoại"><input name="phone" /></Field>
          <Field label="Email"><input name="email" type="email" /></Field>
          <Field label="Nguồn"><input name="source" placeholder="Facebook, giới thiệu..." /></Field>
          <Field label="Nhu cầu"><Select name="requisition_id" placeholder="(không)" options={(reqs.data || []).map((r) => [r.id, r.title])} /></Field>
          <div><Button variant="pri" type="submit" icon="plus" busy={sc}>Thêm ứng viên</Button></div>
        </form>
      </Card>
      <Card title="Quy trình ứng viên" icon="list-ordered">
        <Async state={cands}>
          {(rows) => (
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 8 }}>
              {STAGES.map(([k, v], i) => {
                const col = rows.filter((c) => c.stage === k);
                return (
                  <div key={k}>
                    <b>{v}</b> <span className="muted">({col.length})</span>
                    {col.map((c) => (
                      <div className="card" key={c.id}>
                        <div>{c.full_name}</div>
                        <div className="muted">{c.req_position || ''} {c.source || ''}</div>
                        {!['hired', 'rejected'].includes(k) && (
                          <div className="inline" style={{ flexWrap: 'wrap' }}>
                            <Button variant="ghost" icon="chevron-right" busy={sg} onClick={() => stage(c.id, { stage: STAGES[i + 1][0] })}>{STAGES[i + 1][1]}</Button>
                            <Button variant="danger" onClick={() => reject(c)}>Từ chối</Button>
                          </div>
                        )}
                        <div className="inline" style={{ flexWrap: 'wrap' }}>
                          {k === 'interview' && <Button variant="ghost" icon="calendar-plus" onClick={() => setDlg({ kind: 'interview', c })}>Hẹn</Button>}
                          {(k === 'interview' || k === 'offer') && <Button variant="ghost" onClick={() => setDlg({ kind: 'license', c })}>CCHN</Button>}
                          {['offer', 'hired'].includes(k) && !c.employee_id && <Button variant="pri" icon="user-check" onClick={() => setDlg({ kind: 'convert', c })}>Thành nhân viên</Button>}
                          {c.employee_id && <Tag tone="ok">Đã là nhân viên</Tag>}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </Async>
      </Card>
      <Card title="Báo cáo" icon="chart">
        <Async state={rep}>
          {(r) => (
            <FormGrid>
              <div><b>Theo nguồn</b><Table rows={r.by_source} rowKey="key" empty="Chưa có dữ liệu" columns={[{ key: 'key', label: 'Nguồn' }, { key: 'total', label: 'Tổng', num: true }, { key: 'hired', label: 'Nhận việc', num: true }]} /></div>
              <div><b>Theo vị trí</b><Table rows={r.by_position} rowKey="key" empty="Chưa có dữ liệu" columns={[{ key: 'key', label: 'Vị trí' }, { key: 'total', label: 'Tổng', num: true }, { key: 'hired', label: 'Nhận việc', num: true }]} /></div>
            </FormGrid>
          )}
        </Async>
      </Card>
      <Card title="Lịch phỏng vấn sắp tới" icon="calendar-clock">
        <Async state={upcoming}>
          {(rows) => <Table rows={rows} empty={<Empty text="Không có lịch" icon="calendar" />} columns={[
            { key: 'at', label: 'Giờ', render: (i) => i.at.replace('T', ' ') }, { key: 'candidate', label: 'Ứng viên' }, { key: 'location', label: 'Địa điểm' },
            { key: 'act', label: '', render: (i) => <Button variant="ghost" onClick={() => setDlg({ kind: 'result', i })}>Ghi điểm</Button> }]} />}
        </Async>
      </Card>
      {dlg && <Dialog dlg={dlg} onClose={() => setDlg(null)} onDone={() => { setDlg(null); reload(); }} />}
    </>
  );
}

// Hộp nhập cho các thao tác cần vài trường: hẹn phỏng vấn, số chứng chỉ hành nghề, chuyển thành nhân viên, ghi điểm.
function Dialog({ dlg, onClose, onDone }) {
  const { kind, c, i } = dlg;
  const spec = {
    interview: { title: `Hẹn phỏng vấn: ${c?.full_name}`, ok: 'Đã đặt lịch', call: (b) => api(`/api/hr/candidates/${c.id}/interviews`, 'POST', dropEmpty(b, ['location'])),
      fields: <><Field label="Giờ phỏng vấn"><input name="at" type="datetime-local" required /></Field><Field label="Địa điểm"><input name="location" /></Field></> },
    license: { title: `Chứng chỉ hành nghề: ${c?.full_name}`, ok: 'Đã lưu', call: (b) => api(`/api/hr/candidates/${c.id}/license`, 'PUT', b),
      fields: <><Field label="Số chứng chỉ hành nghề"><input name="license_no" required /></Field><Field label="Hạn"><input name="license_expires" type="date" required /></Field></> },
    convert: { title: `Thành nhân viên: ${c?.full_name}`, ok: 'Đã tạo hồ sơ nhân viên', call: (b) => api(`/api/hr/candidates/${c.id}/convert`, 'POST', dropEmpty(b, ['base_salary'])),
      fields: <><Field label="Ngày sinh"><input name="dob" type="date" required /></Field><Field label="CCCD"><input name="national_id" required pattern="\d{9,12}" /></Field>
        <Field label="Ngày vào làm"><input name="join_date" type="date" required /></Field><Field label="Lương thử việc (VND)" hint="Bỏ trống nếu chưa lập hợp đồng"><input name="base_salary" type="number" /></Field></> },
    result: { title: `Ghi điểm phỏng vấn: ${i?.candidate}`, ok: 'Đã ghi điểm', call: (b) => api(`/api/hr/interviews/${i.id}/result`, 'POST', dropEmpty(b, ['comment'])),
      fields: <><Field label="Điểm (0-10)"><input name="score" type="number" min="0" max="10" step="0.5" required /></Field><Field label="Nhận xét"><input name="comment" /></Field></> },
  }[kind];
  const [run, busy] = useAction(spec.call, { ok: spec.ok, after: onDone });
  const submit = (e) => { e.preventDefault(); run(formData(e.currentTarget)); };
  return (
    <Modal open title={spec.title} onClose={onClose} footer={<><Button onClick={onClose}>Hủy</Button><Button variant="pri" type="submit" form="rc-dlg" icon="check" busy={busy}>Lưu</Button></>}>
      <form id="rc-dlg" onSubmit={submit}><FormGrid>{spec.fields}</FormGrid></form>
    </Modal>
  );
}
