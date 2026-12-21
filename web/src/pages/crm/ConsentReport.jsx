// Tab "Đồng ý nhận tin": báo cáo đồng ý tiếp thị, rút đồng ý, danh sách không liên hệ (DNC).
import { useApi } from '../../lib/hooks.js';
import { date } from '../../lib/format.js';
import { Async, Card, Stat, Stats, Table, Tag } from '../../ui/index.js';
import { ConsentTag, LegalNote } from './common.jsx';

export default function ConsentReport() {
  const rep = useApi('/api/crm/consent/report');
  return (
    <Async state={rep}>
      {(r) => (
        <>
          <Stats>
            <Stat label="Khách" value={r.summary.total} icon="users" />
            <Stat label="Đồng ý tiếp thị" value={r.summary.granted} icon="check" />
            <Stat label="Trong danh sách không liên hệ" value={r.summary.in_dnc} icon="x" />
          </Stats>
          <Card>
            <Table
              rows={r.rows}
              rowKey={(x, i) => x.code ?? i}
              empty="Chưa có khách hàng"
              emptyIcon="users"
              columns={[
                { key: 'code', label: 'Mã' },
                { key: 'full_name', label: 'Khách' },
                { key: 'marketing_consent', label: 'Hiện tại', render: (x) => <ConsentTag on={x.marketing_consent} /> },
                { key: 'last_action', label: 'Thao tác gần nhất', render: (x) => (x.last_action ? `${x.last_action === 'grant' ? 'Đồng ý' : 'Rút đồng ý'} ${date(x.last_at)}` : '') },
                { key: 'optouts', label: 'Lần từ chối', num: true },
                { key: 'in_dnc', label: 'DNC', render: (x) => (x.in_dnc ? <Tag tone="bad">Có</Tag> : null) },
              ]}
            />
            <LegalNote>Lịch sử đồng ý và rút đồng ý được lưu bất biến; không thể sửa hay xóa.</LegalNote>
          </Card>
        </>
      )}
    </Async>
  );
}
