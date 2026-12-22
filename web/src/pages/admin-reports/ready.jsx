// Báo cáo đã tạo sẵn theo lịch gửi (QL-20 / KT-28): thư email chỉ báo có báo cáo, số liệu mở trong phần mềm (cần đăng nhập, đúng quyền). Lưu 30 ngày.
import { useApi } from '../../lib/hooks.js';
import { downloadUrl } from '../../lib/download.js';
import { Async, Button, Card, Table, Tag } from '../../ui/index.js';
import { date } from '../../lib/format.js';

export function ReadyReports({ focus }) {
  const st = useApi('/api/adm/report-runs/mine');
  return (
    <Async state={st}>
      {(rows) => (
        <Card title="Báo cáo đã tạo sẵn cho bạn" icon="clipboard-list" data-card="ready">
          <p className="muted">Báo cáo theo lịch gửi được lưu trong phần mềm 30 ngày. Email chỉ báo có báo cáo mới, không kèm số liệu.</p>
          <Table rowKey="id" rows={rows} empty="Chưa có báo cáo nào được tạo sẵn cho bạn" emptyIcon="clipboard-list" columns={[
            { key: 'report', label: 'Báo cáo', render: (r) => <>{r.report} {String(r.id) === String(focus) && <Tag tone="ok">Mới mở từ email</Tag>}</> },
            { key: 'period_key', label: 'Kỳ', render: (r) => String(r.period_key).slice(2) },
            { key: 'created_at', label: 'Tạo lúc', render: (r) => date(r.created_at) },
            { key: 'expires_at', label: 'Lưu đến', render: (r) => date(r.expires_at) },
            { key: 'act', label: '', render: (r) => (r.ready
              ? <Button variant="ghost" icon="download" data-a="open-ready" onClick={() => downloadUrl(`/api/adm/report-runs/${r.id}/file`, r.filename)}>Tải {String(r.format).toUpperCase()}</Button>
              : <Tag tone="warn">Đã hết hạn</Tag>) },
          ]} />
        </Card>
      )}
    </Async>
  );
}