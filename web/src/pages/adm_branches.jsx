// Chi nhánh: admin (chủ và quản trị khu vực) thêm/sửa chi nhánh trong khu vực mình quản trị; quản lý chỉ xem.
// Chỉ chủ mới chuyển được chi nhánh sang khu vực khác (ô Khu vực trong dòng).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Tag } from '../ui/index.js';
import { joinStates } from './admin/common.jsx';

export default function AdmBranches() {
  const { user, hasRole } = useSession();
  const isAdmin = hasRole('admin');
  const owner = !!user.owner;
  const st = joinStates(useApi('/api/adm/branches'), useApi('/api/regions'));
  return (
    <Async state={st}>
      {([rows, regions]) => {
        // Chọn được khu vực mình quản trị (chủ: mọi khu vực đang hoạt động).
        const usable = regions.filter((r) => r.active && r.can_admin).map((r) => [r.id, `${r.code} - ${r.name}`]);
        return (
          <>
            {isAdmin && <NewBranch usable={usable} home={user.region_id} owner={owner} onDone={st.reload} />}
            <Card title="Danh sách chi nhánh" icon="building">
              {rows.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Mã</th><th>Khu vực</th><th>Tên</th><th>Địa chỉ</th><th>Giấy phép hoạt động</th><th>Mã số thuế</th><th className="num">Người dùng</th><th /></tr></thead>
                    <tbody>
                      {rows.map((b) => <BranchRow key={b.id + ':' + b.name + b.address + b.license_no + b.tax_code + b.region_id + b.active} b={b} editable={isAdmin && b.can_edit} owner={owner} usable={usable} reload={st.reload} />)}
                    </tbody>
                  </table>
                </div>
              ) : <Empty text="Chưa có chi nhánh" icon="building" />}
            </Card>
          </>
        );
      }}
    </Async>
  );
}

function NewBranch({ usable, home, owner, onDone }) {
  const [add, saving] = useAction(async (o) => api('/api/adm/branches', 'POST', o), { ok: 'Đã thêm', after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    o.region_id = Number(o.region_id);
    if (await add(o)) f.reset();
  };
  return (
    <Card title="Thêm chi nhánh" icon="plus">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Mã"><input name="code" required /></Field>
          <Field label="Tên"><input name="name" required /></Field>
          <Field label="Địa chỉ"><input name="address" /></Field>
          <Field label="Khu vực"><Select name="region_id" defaultValue={home} options={usable} /></Field>
          <Field label="Số giấy phép hoạt động"><input name="license_no" /></Field>
          <Field label="Mã số thuế"><input name="tax_code" placeholder="10 hoặc 13 số" /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={saving}>Thêm chi nhánh</Button></div>
        </FormGrid>
      </form>
      <p className="muted">Thêm chi nhánh không cần cài đặt lại. {owner ? '' : 'Quản trị khu vực chỉ thêm và sửa chi nhánh trong khu vực mình quản trị.'} Gán người dùng vào chi nhánh ở trang Người dùng.</p>
    </Card>
  );
}

function BranchRow({ b, editable, owner, usable, reload }) {
  const [v, setV] = useState({ region_id: b.region_id, name: b.name, address: b.address, license_no: b.license_no, tax_code: b.tax_code });
  const bind = (k) => ({ value: v[k] ?? '', onChange: (e) => setV((x) => ({ ...x, [k]: e.target.value })), 'aria-label': `${k} ${b.code}` });
  const [run, busy] = useAction(async (body) => api('/api/adm/branches/' + b.id, 'PUT', body), { ok: 'Đã lưu', after: reload });
  const save = () => {
    const body = { name: v.name, address: v.address, license_no: v.license_no, tax_code: v.tax_code };
    if (owner) body.region_id = Number(v.region_id);
    run(body);
  };
  return (
    <tr data-branch={b.code}>
      <td>{b.code}</td>
      <td>{editable && owner ? <Select {...bind('region_id')} options={usable} /> : <Tag>{b.region_code || ''}</Tag>}</td>
      <td>{editable ? <input {...bind('name')} /> : b.name}</td>
      <td>{editable ? <input {...bind('address')} /> : b.address}</td>
      <td>{editable ? <input {...bind('license_no')} /> : b.license_no} {b.missing_license && <Tag tone="warn">Thiếu</Tag>}</td>
      <td>{editable ? <input {...bind('tax_code')} /> : b.tax_code}</td>
      <td className="num">{b.users}</td>
      <td>
        {editable ? (
          <>
            <Button variant="ghost" icon="save" data-a="save" onClick={save} busy={busy}>Lưu</Button>{' '}
            <Button variant="ghost" data-a="toggle" onClick={() => run({ active: !b.active })} disabled={busy}>{b.active ? 'Ngừng hoạt động' : 'Kích hoạt'}</Button>
          </>
        ) : (b.active ? null : <Tag tone="bad">Ngừng</Tag>)}
      </td>
    </tr>
  );
}
