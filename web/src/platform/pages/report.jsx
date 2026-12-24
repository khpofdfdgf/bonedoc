// Báo cáo doanh thu nền tảng: MRR, ARR, theo gói, quá hạn, tải CSV (API trả JSON { filename, csv }).
import { downloadUrl } from '../../lib/download.js';
import { money } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Icon, Stat, Stats, Table, Toolbar } from '../../ui/index.js';
import { usePlatform } from '../ctx.js';

const EXPORTS = [['revenue', 'Doanh thu theo gói'], ['invoices', 'Hóa đơn'], ['payments', 'Thanh toán'], ['subscriptions', 'Thuê bao']];

export default function Report() {
  const st = useApi('/api/platform/billing/report');
  const { meta } = usePlatform();
  const [dl, busy] = useAction((k) => downloadUrl('/api/platform/billing/export?type=' + k, `bao-cao-${k}.csv`));
  return (
    <Async state={st}>{(r) => {
      const total = Object.values(r.by_status).reduce((a, b) => a + b, 0);
      return (
        <>
          {r.zero_price?.length > 0 && (
            <p className="warn" role="alert" data-r="zero-price">
              {r.zero_price.map((z) => `Gói ${z.plan_name} đang để giá 0 ₫ nhưng có ${z.tenants} phòng khám trả phí`).join('; ')}.
              {' '}Doanh thu của các phòng khám này đang tính là 0. Sửa giá ở mục Gói cước.
            </p>
          )}
          <Stats>
            <Stat label="MRR (doanh thu định kỳ/tháng)" value={money(r.mrr)} />
            <Stat label="ARR (quy năm)" value={money(r.arr)} />
            <Stat label={`Đã lập tháng ${r.month.month}`} value={money(r.month.invoiced)} />
            <Stat label={`Đã thu tháng ${r.month.month}`} value={money(r.month.collected)} />
            <Stat label={`Quá hạn (${r.overdue.count} hóa đơn)`} value={money(r.overdue.total)} />
            <Stat label="Phòng khám" value={total} />
          </Stats>
          <Toolbar>
            {EXPORTS.map(([k, l]) => <Button key={k} variant="ghost" icon="download" data-x={k} disabled={busy} onClick={() => dl(k)}>CSV {l}</Button>)}
          </Toolbar>
          <Card title="Theo gói">
            <Table rows={r.by_plan} rowKey="plan_name" columns={[
              { key: 'plan_name', label: 'Gói' }, { key: 'tenants', label: 'Phòng khám', num: true }, { key: 'mrr', label: 'MRR', num: true, render: (x) => money(x.mrr) },
            ]} />
            <p className="muted" data-r="by-status">
              {total ? `Theo trạng thái: ${Object.entries(r.by_status).map(([k, v]) => `${meta.statuses[k] || k}: ${v}`).join(' · ')}.` : 'Chưa có phòng khám nào.'}
              {' '}MRR chỉ tính phòng khám đã trả phí (không tính dùng thử, tạm khóa).
            </p>
          </Card>
          <Card title="Hóa đơn quá hạn">
            <Table rows={r.overdue.items} rowKey="number" empty={<Empty text="Không có hóa đơn quá hạn" icon="circle-check" />} columns={[
              { key: 'number', label: 'Số' }, { key: 'tenant_code', label: 'Phòng khám' }, { key: 'due_date', label: 'Hạn' },
              { key: 'days', label: 'Quá hạn (ngày)', num: true }, { key: 'total', label: 'Số tiền', num: true, render: (x) => money(x.total) },
            ]} />
          </Card>
          <p className="muted"><Icon name="info" size={14} /> Thuế GTGT: {r.vat.rate}%. {r.vat.note}</p>
        </>
      );
    }}</Async>
  );
}
