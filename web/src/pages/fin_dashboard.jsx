// Bảng điều khiển tài chính (TC-28): số liệu trong ngày theo khu vực/chi nhánh, tự làm mới mỗi 30 giây (tối đa 1 phút).
import { useEffect, useState } from 'react';
import { useApi, useInterval } from '../lib/hooks.js';
import { money, qs } from '../lib/format.js';
import { Button, Card, Empty, ErrorBox, Icon, Loading, Select, Stat, Stats, Table } from '../ui/index.js';
import { METHODS } from './billing/common.js';

export default function FinDashboard() {
  const [region, setRegion] = useState('');
  const [branch, setBranch] = useState('');
  const [opts, setOpts] = useState(null);                   // danh sách khu vực / chi nhánh lấy ở lần tải đầu
  const st = useApi('/api/finance/dashboard' + qs({ region_id: region, branch_id: branch }));
  useInterval(() => st.reload(), 30000);
  const d = st.data;
  useEffect(() => { if (d && !opts) setOpts({ regions: d.regions, branches: d.branches }); }, [d, opts]);
  const branches = (opts?.branches || []).filter((b) => !region || String(b.region_id) === region);
  const max = d ? Math.max(1, ...d.trend.map((x) => x.total)) : 1;

  return (
    <div data-page="fin_dashboard">
      <div className="toolbar">
        <Select aria-label="Khu vực" value={region} placeholder="Tất cả khu vực" options={(opts?.regions || []).map((r) => [r.id, r.name])}
          onChange={(e) => { setRegion(e.target.value); setBranch(''); }} />
        <Select aria-label="Chi nhánh" value={branch} placeholder="Tất cả chi nhánh" options={branches.map((b) => [b.id, b.name])}
          onChange={(e) => setBranch(e.target.value)} />
        <Button variant="ghost" icon="refresh" onClick={st.reload}>Làm mới</Button>
        {d && <span className="muted">Cập nhật {d.generated_at.replace('T', ' ')}</span>}
      </div>
      {st.error && <ErrorBox error={st.error} retry={st.reload} />}
      {!d && !st.error && <Loading />}
      {d && (
        <>
          <Stats>
            <Stat label="Doanh thu hôm nay" value={money(d.revenue_today)} hint={d.receipts_today + ' phiếu thu'} />
            <Stat label="Đã thu hôm nay" value={money(d.collected_today)} hint={d.refunded_today ? 'Đã hoàn ' + money(d.refunded_today) : ''} />
            <Stat label="Tiền mặt tại quầy" value={money(d.cash_in_drawers)} hint={d.open_shifts.length + ' ca đang mở'} />
            <Stat label="Công nợ bệnh nhân" value={money(d.debt_total)} hint={d.debt_count + ' phiếu còn nợ'} />
            <Stat label="Thu hộ chờ nhận" value={money(d.cod_pending.total)} hint={d.cod_pending.n + ' phiếu nộp'} />
            <Stat label="Liên kết thanh toán chờ" value={money(d.pay_links_pending.total)} hint={d.pay_links_pending.n + ' liên kết còn hạn'} />
          </Stats>
          <div className="grid">
            <Card title="Lượt thanh toán theo phương thức" icon="credit-card">
              <Table rows={d.by_method} rowKey={(m, i) => m.method + m.kind + i} empty={<Empty text="Hôm nay chưa có giao dịch" icon="credit-card" />} columns={[
                { key: 'method', label: 'Phương thức', render: (m) => METHODS[m.method] || m.method },
                { key: 'kind', label: 'Loại', render: (m) => (m.kind === 'refund' ? 'Hoàn' : 'Thu') },
                { key: 'n', label: 'Số lượt', num: true },
                { key: 'total', label: 'Tổng', num: true, render: (m) => money(m.total) },
              ]} />
            </Card>
            <Card title="Ca thu ngân đang mở" icon="timer">
              <Table rows={d.open_shifts} rowKey={(s, i) => s.id ?? i} empty={<Empty text="Không có ca đang mở" icon="timer" />} columns={[
                { key: 'counter', label: 'Quầy' },
                { key: 'cashier_name', label: 'Thu ngân' },
                { key: 'opened_at', label: 'Mở lúc', render: (s) => s.opened_at.replace('T', ' ') },
                { key: 'cash_balance', label: 'Tiền mặt', num: true, render: (s) => money(s.cash_balance) },
              ]} />
            </Card>
          </div>
          <Card title="Doanh thu 7 ngày gần nhất" icon="chart">
            {d.trend.length
              ? d.trend.map((x) => (
                <div className="toolbar" key={x.day}>
                  <span style={{ minWidth: 90 }}>{x.day}</span>
                  <span style={{ display: 'inline-block', height: 14, borderRadius: 4, background: 'var(--brand)', width: Math.max(2, Math.round(x.total * 60 / max)) + '%' }} role="img" aria-label={money(x.total)} />
                  <b>{money(x.total)}</b>
                </div>
              ))
              : <Empty text="Chưa có doanh thu" icon="chart" />}
            {d.pending_recon > 0 && <p className="tag warn"><Icon name="alert-triangle" size={14} /> {d.pending_recon} khoản chuyển khoản/QR chờ đối soát</p>}
          </Card>
        </>
      )}
    </div>
  );
}
