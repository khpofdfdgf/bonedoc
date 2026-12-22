// Hợp đồng lao động: danh sách, tạo, phụ lục đổi lương, chấm dứt, in. Theo Bộ luật Lao động: loại hợp đồng và thời hạn khai đúng loại.
// Lương đóng BHXH khai riêng với lương cơ bản (Luật BHXH). Cột lương chỉ hiện cho người có quyền hr.salary.view.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { money } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag, promptBox, toast } from '../ui/index.js';
import { dropEmpty, useHrRoles } from './hr-people/common.jsx';

const TYPE = { probation: 'Thử việc', fixed: 'Xác định thời hạn', indefinite: 'Không xác định thời hạn', service: 'Cộng tác viên' };
const ST = { active: ['ok', 'Hiệu lực'], ended: ['warn', 'Đã kết thúc'], terminated: ['bad', 'Đã chấm dứt'] };

export default function HrContracts() {
  const { canSal } = useHrRoles();
  const list = useApi('/api/hr/contracts');
  const emps = useApi('/api/hr/employees');
  const [appOf, setAppOf] = useState(null);
  const [create, saving] = useAction((b) => api('/api/hr/contracts', 'POST', b), { ok: 'Đã tạo hợp đồng', after: list.reload });
  const [end] = useAction((id, reason) => api(`/api/hr/contracts/${id}/terminate`, 'POST', { reason }), { ok: 'Đã chấm dứt hợp đồng', after: list.reload });

  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const { al_name, al_amount, ...b } = formData(f);
    const o = dropEmpty(b, ['end_date', 'insurance_salary']);
    if (al_name && al_amount) o.allowances = [{ name: al_name, amount: Number(al_amount) }];
    if (await create(o)) f.reset();
  };
  const terminate = async (c) => {
    const reason = await promptBox('Lý do chấm dứt hợp đồng:', { required: true, title: 'Chấm dứt hợp đồng ' + c.number, okText: 'Chấm dứt', danger: true });
    if (reason) end(c.id, reason);
  };

  const columns = [
    { key: 'number', label: 'Số' }, { key: 'full_name', label: 'Nhân viên' },
    { key: 'type', label: 'Loại', render: (c) => TYPE[c.type] || c.type },
    { key: 'start_date', label: 'Từ' }, { key: 'end_date', label: 'Đến' },
    { key: 'base_salary', label: 'Lương cơ bản', num: true, render: (c) => (c.salary_hidden ? <span className="muted">Ẩn</span> : money(c.base_salary)) },
    { key: 'status', label: 'Trạng thái', render: (c) => <Tag tone={ST[c.status]?.[0] || 'warn'}>{ST[c.status]?.[1] || c.status}</Tag> },
    { key: 'act', label: '', render: (c) => (
      <span className="inline">
        <a className="ghost" href={`/api/hr/contracts/${c.id}/print`} target="_blank" rel="noreferrer">In</a>
        <a className="ghost" href={`/api/hr/contracts/${c.id}/pdf`} download>Tải PDF</a>
        {c.status === 'active' && canSal && <Button variant="ghost" icon="edit" onClick={() => setAppOf(c.id)}>Phụ lục lương</Button>}
        {c.status === 'active' && <Button variant="danger" icon="x" onClick={() => terminate(c)}>Chấm dứt</Button>}
      </span>) },
  ];

  return (
    <>
      <Async state={list}>
        {(rows) => {
          const soon = rows.filter((c) => c.status === 'active' && c.days_to_end != null && c.days_to_end <= 45);
          return (
            <>
              <Stats>
                <Stat label="Hợp đồng hiệu lực" value={rows.filter((c) => c.status === 'active').length} />
                <Stat label="Sắp hết hạn (45 ngày)" value={soon.length} />
              </Stats>
              {soon.length > 0 && (
                <Card className="warn" title="Hợp đồng sắp hết hạn" icon="alert-triangle">
                  {soon.map((c) => <div className="row" key={c.id}>{c.full_name}: {c.number} hết hạn {c.end_date} (còn {c.days_to_end} ngày)</div>)}
                </Card>
              )}
            </>
          );
        }}
      </Async>
      <form className="card" onSubmit={submit}>
        <h3>Tạo hợp đồng</h3>
        <FormGrid>
          <Field label="Nhân viên"><Select name="employee_id" required options={(emps.data || []).map((e) => [e.id, `${e.full_name} (${e.code})`])} /></Field>
          <Field label="Loại"><Select name="type" options={TYPE} /></Field>
          <Field label="Hiệu lực từ"><input name="start_date" type="date" required /></Field>
          <Field label="Đến ngày"><input name="end_date" type="date" /></Field>
          <Field label="Lương cơ bản (VND)"><input name="base_salary" type="number" required /></Field>
          <Field label="Lương đóng BHXH"><input name="insurance_salary" type="number" /></Field>
          <Field label="Phụ cấp (tên)"><input name="al_name" /></Field>
          <Field label="Phụ cấp (VND)"><input name="al_amount" type="number" /></Field>
        </FormGrid>
        <Button variant="pri" type="submit" icon="save" busy={saving}>Tạo hợp đồng</Button>
      </form>
      <Card>
        <Async state={list}>{(rows) => <Table rows={rows} columns={columns} empty={<Empty text="Chưa có hợp đồng" icon="file-medical" />} />}</Async>
      </Card>
      {appOf && <Appendices key={appOf} id={appOf} onSaved={list.reload} />}
    </>
  );
}

function Appendices({ id, onSaved }) {
  const apps = useApi(`/api/hr/contracts/${id}/appendices`);
  const [save, busy] = useAction((x) => api(`/api/hr/contracts/${id}/appendices`, 'POST', x), {
    after: (r) => {
      toast(r?.locked_periods_unchanged?.length ? 'Đã lưu. Kỳ đã khóa giữ nguyên: ' + r.locked_periods_unchanged.join(', ') : 'Đã lưu phụ lục');
      apps.reload(); onSaved();
    },
  });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await save(dropEmpty(formData(f), ['insurance_salary']))) f.reset();
  };
  return (
    <Card title="Phụ lục điều chỉnh lương">
      <Async state={apps}>
        {(rows) => <Table rows={rows} empty={<Empty text="Chưa có phụ lục" icon="file-medical" />} columns={[
          { key: 'number', label: 'Số' }, { key: 'effective_from', label: 'Hiệu lực từ' },
          { key: 'base_salary', label: 'Lương cơ bản', num: true, render: (a) => money(a.base_salary) }, { key: 'reason', label: 'Lý do' }]} />}
      </Async>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Hiệu lực từ"><input name="effective_from" type="date" required /></Field>
        <Field label="Lương cơ bản mới"><input name="base_salary" type="number" required /></Field>
        <Field label="Lương đóng BHXH"><input name="insurance_salary" type="number" /></Field>
        <Field label="Lý do"><input name="reason" required /></Field>
        <div><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu phụ lục</Button></div>
      </form>
      <p className="muted">Đổi lương giữa kỳ được tính theo tỷ lệ ngày; kỳ lương đã khóa không thay đổi.</p>
    </Card>
  );
}
