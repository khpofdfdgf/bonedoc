// Tab "Khách hàng": bộ lọc, danh sách, lưu bộ lọc thành nhóm.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { qs } from '../../lib/format.js';
import { Async, Button, Card, Field, Select, Table, promptBox } from '../../ui/index.js';
import { ConsentTag, TIER } from './common.jsx';

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));

export default function CustomerList({ canSeg, onOpen }) {
  const [filter, setFilter] = useState({});
  const rows = useApi('/api/crm/customers' + qs(filter));
  const [saveSeg, saving] = useAction((name, rule) => api('/api/crm/segments', 'POST', { name, rule }), { ok: 'Đã lưu nhóm' });

  const apply = (e) => {
    e.preventDefault();
    const o = clean(formData(e.currentTarget));
    if (qs(o) === qs(filter)) rows.reload(); else setFilter(o);
  };
  const save = async (e) => {
    const form = e.currentTarget.form;
    const name = await promptBox('Tên nhóm:', { required: true });
    if (name) saveSeg(name, clean(formData(form)));
  };

  return (
    <>
      <form className="toolbar" onSubmit={apply}>
        <Field label="Tìm"><input name="q" placeholder="tên, SĐT, mã" /></Field>
        <Field label="Giới tính"><Select name="gender" placeholder="Tất cả" options={[['M', 'Nam'], ['F', 'Nữ']]} /></Field>
        <Field label="Tuổi từ"><input name="age_min" type="number" min="0" style={{ width: 80 }} /></Field>
        <Field label="đến"><input name="age_max" type="number" min="0" style={{ width: 80 }} /></Field>
        <Field label="Số lần khám ≥"><input name="min_visits" type="number" min="0" style={{ width: 90 }} /></Field>
        <Field label="Không khám quá (ngày)"><input name="inactive_days" type="number" min="0" style={{ width: 110 }} /></Field>
        <Field label="Hạng"><Select name="tier" placeholder="Tất cả" options={Object.entries(TIER).filter(([k]) => k !== 'none')} /></Field>
        <Field label="Nhận tin tiếp thị"><Select name="marketing" placeholder="Tất cả" options={[['1', 'Có'], ['0', 'Không']]} /></Field>
        <Button variant="pri" type="submit" icon="search" busy={rows.loading}>Lọc</Button>
        {canSeg && <Button variant="ghost" icon="save" onClick={save} busy={saving}>Lưu thành nhóm</Button>}
      </form>
      <Async state={rows}>
        {(data) => (
          <Card>
            <Table
              rows={data}
              empty="Không có khách hàng phù hợp bộ lọc"
              emptyIcon="users"
              onRowClick={(c) => onOpen(c.id)}
              columns={[
                { key: 'code', label: 'Mã' },
                { key: 'full_name', label: 'Họ tên' },
                { key: 'phone', label: 'SĐT' },
                { key: 'group', label: 'Nhóm' },
                { key: 'tier', label: 'Hạng', render: (c) => TIER[c.tier] ?? '' },
                { key: 'points', label: 'Điểm', num: true },
                { key: 'visits', label: 'Lần khám', num: true },
                { key: 'last_visit', label: 'Khám gần nhất' },
                { key: 'marketing_consent', label: 'Tin tiếp thị', render: (c) => <ConsentTag on={c.marketing_consent} /> },
              ]}
            />
            <p className="muted">Bấm vào một dòng để xem chi tiết khách hàng. Số điện thoại được che bớt.</p>
          </Card>
        )}
      </Async>
    </>
  );
}
