// Khu vực: chủ phòng khám tạo/đổi tên/ngừng khu vực, chuyển chi nhánh sang khu vực khác, xem quản trị viên từng khu vực.
// Quản trị khu vực chỉ xem các khu vực của mình (API /api/regions trả mine/can_admin).
// Trang mẫu kiểu "danh sách + thêm + sửa từng dòng": useApi + useAction + confirmBox + form không điều khiển.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Table, Tag, Toolbar, confirmBox, toast } from '../ui/index.js';

export default function AdmRegions() {
  const { user } = useSession();
  const owner = !!user.owner;
  const st = useApi('/api/regions');
  // Mọi thao tác sửa: chạy, báo "Đã cập nhật", tải lại danh sách
  const [run, busy] = useAction((fn) => fn(), { ok: 'Đã cập nhật', after: st.reload });

  return (
    <Async state={st}>
      {(regions) => {
        const shown = owner ? regions : regions.filter((r) => r.can_admin || r.mine);
        const choices = regions.filter((r) => r.active).map((r) => [r.id, `${r.code} - ${r.name}`]);
        return (
          <>
            {owner && <NewRegion onDone={st.reload} />}
            {shown.length
              ? shown.map((r) => <RegionCard key={r.id} r={r} owner={owner} choices={choices} run={run} busy={busy} />)
              : <Empty text="Chưa có khu vực nào bạn xem được" icon="map-pin" />}
          </>
        );
      }}
    </Async>
  );
}

function NewRegion({ onDone }) {
  const [create, saving] = useAction(async (o) => api('/api/regions', 'POST', o), { ok: 'Đã tạo khu vực', after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    o.code = String(o.code).toUpperCase();
    if (await create(o)) f.reset();
  };
  return (
    <Card title="Tạo khu vực">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Mã khu vực (chữ in hoa, số)"><input name="code" required maxLength={20} placeholder="KV2" /></Field>
          <Field label="Tên khu vực"><input name="name" required placeholder="Khu vực 2" /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={saving}>Tạo khu vực</Button></div>
        </FormGrid>
      </form>
      <p className="muted">
        Mỗi khu vực có quản trị viên, bác sĩ và nhân viên riêng. Gói thuê bao giới hạn số khu vực.
        Dữ liệu chỉ chia sẻ giữa các khu vực khi chủ lập nhóm ở trang Liên khu vực.
      </p>
    </Card>
  );
}

function RegionCard({ r, owner, choices, run, busy }) {
  const [name, setName] = useState(r.name);
  const rename = () => run(() => api('/api/regions/' + r.id, 'PUT', { name }));
  const toggle = async () => {
    if (r.active && !(await confirmBox(`Ngừng khu vực ${r.code}? Cần chuyển hết chi nhánh sang khu vực khác trước.`, { danger: true, okText: 'Ngừng khu vực' }))) return;
    run(() => api('/api/regions/' + r.id, 'PUT', { active: !r.active }));
  };
  const columns = [
    { key: 'name', label: 'Chi nhánh' },
    { key: 'code', label: 'Mã' },
    { key: 'active', label: 'Trạng thái', render: (b) => (b.active ? <Tag tone="ok">Hoạt động</Tag> : <Tag tone="bad">Ngừng</Tag>) },
  ];
  if (owner) columns.push({ key: 'move', label: 'Chuyển sang khu vực', render: (b) => <MoveBranch b={b} current={r.id} choices={choices} run={run} busy={busy} /> });
  return (
    <Card>
      <h3 className="inline">
        <Icon name="map-pin" /> {r.code}
        {!r.active && <Tag tone="bad">Đã ngừng</Tag>}
        {r.mine && <Tag tone="ok">Khu vực của bạn</Tag>}
      </h3>
      <Toolbar>
        {owner ? (
          <>
            <Field label="Tên"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button variant="ghost" icon="save" onClick={rename} disabled={busy || !name.trim() || name === r.name}>Đổi tên</Button>
            <Button variant={r.active ? 'danger' : 'ghost'} icon={r.active ? 'lock' : 'check'} onClick={toggle} disabled={busy}>
              {r.active ? 'Ngừng khu vực' : 'Kích hoạt lại'}
            </Button>
          </>
        ) : <b>{r.name}</b>}
      </Toolbar>
      <p>
        <b>Quản trị khu vực:</b>{' '}
        {r.admins.length ? r.admins.map((a) => <Tag key={a.id ?? a.full_name}>{a.full_name}</Tag>) : <span className="muted">chưa có</span>}
      </p>
      <Table rows={r.branches} columns={columns} empty={<p className="muted">Chưa có chi nhánh. Tạo chi nhánh ở trang Chi nhánh và chọn khu vực này.</p>} />
    </Card>
  );
}

function MoveBranch({ b, current, choices, run, busy }) {
  const [to, setTo] = useState(String(current));
  const move = () => {
    if (Number(to) === current) { toast('Chọn khu vực khác với khu vực hiện tại', true); return; }
    run(() => api(`/api/branches/${b.id}/region`, 'PUT', { region_id: Number(to) }));
  };
  return (
    <span className="inline">
      <Select value={to} onChange={(e) => setTo(e.target.value)} options={choices} aria-label={`Khu vực mới cho ${b.name}`} />
      <Button variant="ghost" icon="arrow-left" onClick={move} disabled={busy}>Chuyển</Button>
    </span>
  );
}
