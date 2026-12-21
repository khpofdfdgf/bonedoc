// Nhật ký thao tác (chỉ xem). Trang mẫu cho cách chuyển từ public/modules/adm_audit.js sang React.
import { useState } from 'react';
import { useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { formData } from '../lib/form.js';
import { qs } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, Select, Table, Tag } from '../ui/index.js';

export default function AdmAudit() {
  const { user } = useSession();
  const regions = useApi('/api/regions');
  const [filter, setFilter] = useState({});
  const rows = useApi('/api/adm/audit' + qs(filter));
  const rname = Object.fromEntries((regions.data || []).map((r) => [r.id, r.code]));

  const apply = (e) => {
    e.preventDefault();
    const o = formData(e.currentTarget);
    if (qs(o) === qs(filter)) rows.reload(); else setFilter(o);
  };

  return (
    <>
      <form className="toolbar" onSubmit={apply}>
        <Field label="Người dùng"><input name="user" /></Field>
        <Field label="Khu vực">
          <Select name="region_id" placeholder="Tất cả trong phạm vi" options={(regions.data || []).map((r) => [r.id, `${r.code} - ${r.name}`])} />
        </Field>
        <Field label="Đối tượng"><input name="entity" placeholder="patient, prescription..." /></Field>
        <Field label="Mã đối tượng"><input name="entity_id" /></Field>
        <Field label="Từ ngày"><input name="from" type="date" /></Field>
        <Field label="Đến ngày"><input name="to" type="date" /></Field>
        <Button variant="pri" type="submit" icon="search" busy={rows.loading}>Lọc</Button>
      </form>
      <p className="muted">
        Chỉ xem: nhật ký bất biến, không có chức năng sửa hoặc xóa.{' '}
        {user.owner ? '' : 'Bạn chỉ thấy thao tác của người trong khu vực mình quản trị. '}
        Tối đa 500 dòng mới nhất.
      </p>
      <Async state={rows}>
        {(data) => (data.length ? (
          <Card>
            <Table
              rows={data}
              rowKey={(r, i) => r.id ?? i}
              columns={[
                { key: 'at', label: 'Thời gian (UTC)' },
                { key: 'username', label: 'Người dùng' },
                { key: 'region', label: 'Khu vực', render: (r) => (r.region_id ? <Tag>{rname[r.region_id] || r.region_id}</Tag> : null) },
                { key: 'ip', label: 'IP' },
                { key: 'action', label: 'Hành động' },
                { key: 'entity', label: 'Đối tượng', render: (r) => `${r.entity ?? ''} ${r.entity_id ?? ''}` },
                { key: 'detail', label: 'Chi tiết', className: 'muted' },
              ]}
            />
          </Card>
        ) : <Empty text="Không có bản ghi phù hợp" icon="log" />)}
      </Async>
    </>
  );
}
