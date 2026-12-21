// Tổ chức: sơ đồ phòng ban, danh mục phòng ban và chức danh, điều chuyển nhân viên.
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag } from '../ui/index.js';
import { dropEmpty, useHrRoles } from './hr-people/common.jsx';

function OrgNode({ n }) {
  return (
    <li>
      <b>{n.name}</b> <Tag tone="ok">{n.staff.length} người</Tag>
      {n.head && <span className="muted"> Trưởng: {n.head}</span>}
      {n.staff.length > 0 && <div className="muted">{n.staff.map((s) => `${s.name} (${s.position})`).join(', ')}</div>}
      {n.children.length > 0 && <ul>{n.children.map((c) => <OrgNode key={c.id ?? c.name} n={c} />)}</ul>}
    </li>
  );
}

export default function HrOrg() {
  const { canEdit } = useHrRoles();
  const org = useApi('/api/hr/org');
  const depts = useApi('/api/hr/departments');
  const poss = useApi('/api/hr/positions');
  const emps = useApi(canEdit ? '/api/hr/employees' : null);
  const reload = () => { org.reload(); depts.reload(); poss.reload(); emps.reload(); };

  return (
    <>
      <Stats>
        <Stat label="Phòng ban" value={depts.data ? depts.data.filter((d) => d.active).length : '…'} />
        <Stat label="Chức danh" value={poss.data ? poss.data.filter((p) => p.active).length : '…'} />
        <Stat label="Chưa xếp phòng ban" value={org.data ? org.data.unassigned.length : '…'} />
      </Stats>
      <Card title="Sơ đồ tổ chức" icon="building">
        <Async state={org}>
          {(o) => (
            <>
              {o.tree.length ? <ul>{o.tree.map((n) => <OrgNode key={n.id ?? n.name} n={n} />)}</ul> : <Empty text="Chưa có phòng ban" icon="building" />}
              {o.unassigned.length > 0 && <p className="muted">Chưa thuộc phòng ban: {o.unassigned.map((s) => s.name).join(', ')}</p>}
            </>
          )}
        </Async>
      </Card>
      {canEdit && (
        <Async state={depts}>
          {(ds) => (
            <Async state={poss}>
              {(ps) => <Manage ds={ds} ps={ps} emps={emps.data || []} reload={reload} />}
            </Async>
          )}
        </Async>
      )}
    </>
  );
}

function Manage({ ds, ps, emps, reload }) {
  const [addDept, sd] = useAction((o) => api('/api/hr/departments', 'POST', o), { ok: 'Đã thêm phòng ban', after: reload });
  const [addPos, sp] = useAction((o) => api('/api/hr/positions', 'POST', o), { ok: 'Đã thêm chức danh', after: reload });
  const [transfer, st] = useAction(({ emp, ...b }) => api(`/api/hr/employees/${emp}/transfer`, 'POST', b), { ok: 'Đã ghi điều chuyển', after: reload });
  const [toggle, tg] = useAction((d) => api('/api/hr/departments/' + d.id, 'PUT', { active: d.active ? 0 : 1 }), { after: reload });
  const active = ds.filter((d) => d.active);
  const submit = (fn, fix) => async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await fn(fix(formData(f)))) f.reset();
  };
  const tone = (a) => <Tag tone={a ? 'ok' : 'bad'}>{a ? 'Đang dùng' : 'Ngừng'}</Tag>;
  return (
    <>
      <Card title="Phòng ban">
        <Table rows={ds} empty={<Empty text="Chưa có phòng ban" icon="building" />} columns={[
          { key: 'name', label: 'Tên' },
          { key: 'parent', label: 'Phòng cha', render: (d) => ds.find((x) => x.id === d.parent_id)?.name || '' },
          { key: 'staff', label: 'Nhân viên', num: true },
          { key: 'active', label: 'Trạng thái', render: (d) => tone(d.active) },
          { key: 'act', label: '', render: (d) => <Button variant="ghost" busy={tg} onClick={() => toggle(d)}>{d.active ? 'Ngừng sử dụng' : 'Dùng lại'}</Button> },
        ]} />
        <form className="form-grid" onSubmit={submit(addDept, (b) => dropEmpty(b, ['parent_id']))}>
          <Field label="Tên phòng ban"><input name="name" required /></Field>
          <Field label="Phòng ban cha">
            <select name="parent_id"><option value="">(Không)</option>{active.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </Field>
          <div><Button variant="pri" type="submit" icon="plus" busy={sd}>Thêm phòng ban</Button></div>
        </form>
      </Card>
      <Card title="Chức danh">
        <Table rows={ps} empty={<Empty text="Chưa có chức danh" icon="briefcase" />} columns={[
          { key: 'name', label: 'Tên' }, { key: 'staff', label: 'Nhân viên', num: true }, { key: 'active', label: 'Trạng thái', render: (p) => tone(p.active) }]} />
        <form className="form-grid" onSubmit={submit(addPos, (b) => b)}>
          <Field label="Tên chức danh"><input name="name" required /></Field>
          <div><Button variant="pri" type="submit" icon="plus" busy={sp}>Thêm chức danh</Button></div>
        </form>
      </Card>
      <Card title="Điều chuyển" icon="repeat">
        <form onSubmit={submit(transfer, (b) => dropEmpty(b, ['department', 'position']))}>
          <FormGrid>
            <Field label="Nhân viên">
              <Select name="emp" required options={emps.filter((e) => e.status !== 'resigned').map((e) => [e.id, `${e.full_name} (${e.code})`])} />
            </Field>
            <Field label="Phòng ban mới"><Select name="department" placeholder="(Giữ nguyên)" options={active.map((d) => d.name)} /></Field>
            <Field label="Chức danh mới"><Select name="position" placeholder="(Giữ nguyên)" options={ps.filter((p) => p.active).map((p) => p.name)} /></Field>
            <Field label="Ngày hiệu lực"><input name="effective_date" type="date" required /></Field>
            <Field label="Lý do"><input name="reason" /></Field>
            <div><Button variant="pri" type="submit" icon="check" busy={st}>Điều chuyển</Button></div>
          </FormGrid>
        </form>
      </Card>
    </>
  );
}
