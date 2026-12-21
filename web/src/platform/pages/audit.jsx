// Nhật ký nền tảng (chỉ thêm, không sửa/xóa).
import { useState } from 'react';
import { date, qs } from '../../lib/format.js';
import { useApi } from '../../lib/hooks.js';
import { Async, Button, Empty, Table, Toolbar } from '../../ui/index.js';
import { upperCode } from '../common.jsx';

export default function Audit() {
  const [tenant, setTenant] = useState('');
  const [draft, setDraft] = useState('');
  const rows = useApi('/api/platform/audit' + qs({ tenant }));
  const apply = () => setTenant(upperCode(draft));
  return (
    <>
      <Toolbar>
        <label>Phòng khám <input id="at" value={draft} placeholder="Mã, để trống = tất cả" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') apply(); }} /></label>
        <Button variant="ghost" id="af" icon="filter" onClick={apply}>Lọc</Button>
      </Toolbar>
      <div className="card">
        <Async state={rows}>{(list) => (
          <Table rows={list} empty={<Empty text="Không có bản ghi" icon="log" />} columns={[
            { key: 'at', label: 'Lúc', render: (a) => date(a.at) },
            { key: 'username', label: 'Người', render: (a) => a.username || 'hệ thống' },
            { key: 'action', label: 'Hành động' },
            { key: 'tenant_code', label: 'Phòng khám', render: (a) => a.tenant_code || '' },
            { key: 'detail', label: 'Chi tiết', className: 'pre', render: (a) => a.detail || '' },
            { key: 'ip', label: 'IP', render: (a) => a.ip || '' },
          ]} />
        )}</Async>
      </div>
    </>
  );
}
