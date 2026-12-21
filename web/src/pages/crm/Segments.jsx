// Tab "Nhóm khách": tạo nhóm động (điều kiện AND/OR), danh sách nhóm, xem thành viên, xuất tệp.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date } from '../../lib/format.js';
import { downloadUrl } from '../../lib/download.js';
import { Async, Button, Card, Field, FormGrid, Select, Table, Toolbar } from '../../ui/index.js';

const COND = {
  age: 'Tuổi', gender: 'Giới tính (M/F)', area: 'Khu vực (địa chỉ chứa)', service: 'Dịch vụ đã dùng (tên/mã)', visits: 'Số lần khám',
  spend: 'Tổng chi tiêu (đ)', chronic: 'Bệnh mạn tính (tiền sử chứa)', last_visit_days: 'Số ngày từ lần khám gần nhất', tier: 'Hạng thẻ', marketing: 'Đồng ý tiếp thị (1/0)',
};
const CMP = { eq: '=', ne: '≠', gte: '≥', lte: '≤', gt: '>', lt: '<', contains: 'chứa', notcontains: 'không chứa' };
const KIND = { rule: 'Bộ lọc', dynamic: 'Động', static: 'Chọn tay' };
let uid = 0;
const newCond = () => ({ id: ++uid, field: 'age', cmp: 'gte', value: '' });

export default function Segments({ isMgr, canSeg, canExport }) {
  const segs = useApi('/api/crm/segments');
  const [members, setMembers] = useState(null);
  const [refresh, refreshing] = useAction(() => api('/api/crm/segments/refresh', 'POST'), {
    ok: (r) => `Đã cập nhật ${r.refreshed} nhóm`, after: segs.reload,
  });
  const view = async (s) => setMembers({ name: s.name, rows: await api(`/api/crm/segments/${s.id}/members`) });

  return (
    <>
      {canSeg && <NewSegment onDone={segs.reload} />}
      <Card
        title="Nhóm đã lưu"
        actions={isMgr && <Button variant="ghost" icon="refresh" onClick={refresh} busy={refreshing}>Cập nhật các nhóm động</Button>}
      >
        <Async state={segs}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có nhóm khách"
              emptyIcon="filter"
              columns={[
                { key: 'name', label: 'Tên' },
                { key: 'kind', label: 'Loại', render: (s) => KIND[s.kind] ?? s.kind },
                { key: 'members', label: 'Thành viên', num: true, render: (s) => s.members ?? '—' },
                { key: 'refreshed_at', label: 'Cập nhật', render: (s) => date(s.refreshed_at) },
                {
                  key: 'act', label: '',
                  render: (s) => (
                    <span className="inline">
                      <Button variant="ghost" icon="eye" onClick={() => view(s)}>Xem</Button>
                      {canExport && <Button variant="ghost" icon="download" onClick={() => downloadUrl(`/api/crm/segments/${s.id}/export`, `nhom-${s.id}.csv`).catch(() => {})}>Xuất Excel</Button>}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </Async>
      </Card>
      {members && (
        <Card title={`${members.rows.length} khách trong nhóm "${members.name}"`} icon="users">
          <Table
            rows={members.rows}
            empty="Nhóm chưa có thành viên"
            emptyIcon="users"
            columns={[{ key: 'code', label: 'Mã' }, { key: 'full_name', label: 'Họ tên' }, { key: 'phone', label: 'SĐT' }]}
          />
        </Card>
      )}
    </>
  );
}

function NewSegment({ onDone }) {
  const [conds, setConds] = useState(() => [newCond()]);
  const set = (id, k, v) => setConds((l) => l.map((c) => (c.id === id ? { ...c, [k]: v } : c)));
  const [create, saving] = useAction((body) => api('/api/crm/segments', 'POST', body), { ok: 'Đã tạo nhóm', after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    const rule = { op: o.op, conds: conds.map(({ field, cmp, value }) => ({ field, cmp, value })) };
    if (await create({ name: o.name, rule })) { f.reset(); setConds([newCond()]); }
  };
  return (
    <Card title="Tạo nhóm động" icon="filter">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Tên nhóm"><input name="name" required /></Field>
          <Field label="Kết hợp">
            <Select name="op" options={[['and', 'Tất cả điều kiện (AND)'], ['or', 'Một trong các điều kiện (OR)']]} />
          </Field>
          <div />
        </FormGrid>
        {conds.map((c) => (
          <Toolbar key={c.id}>
            <Select aria-label="Trường" value={c.field} onChange={(e) => set(c.id, 'field', e.target.value)} options={COND} />
            <Select aria-label="So sánh" value={c.cmp} onChange={(e) => set(c.id, 'cmp', e.target.value)} options={CMP} />
            <input aria-label="Giá trị" value={c.value} onChange={(e) => set(c.id, 'value', e.target.value)} placeholder="giá trị" />
            <Button variant="ghost" iconOnly icon="x" title="Bỏ điều kiện" onClick={() => setConds((l) => l.filter((x) => x.id !== c.id))} />
          </Toolbar>
        ))}
        <Toolbar>
          <Button variant="ghost" icon="plus" onClick={() => setConds((l) => [...l, newCond()])}>Thêm điều kiện</Button>
          <Button variant="pri" type="submit" icon="save" busy={saving}>Tạo nhóm</Button>
        </Toolbar>
      </form>
      <p className="muted">Nhóm động tự cập nhật hằng đêm (hoặc khi có người xem lần đầu trong ngày). Một khách có thể thuộc nhiều nhóm.</p>
    </Card>
  );
}
