// Tổng quan quản trị: số liệu hôm nay (tự làm mới 60 giây), báo cáo doanh thu, tồn kho và hạn dùng (manager).
import { useState } from 'react';
import { useApi, useInterval } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { go } from '../lib/router.js';
import { downloadUrl } from '../lib/download.js';
import { money, qs, today } from '../lib/format.js';
import { PeriodForm, useFiltered } from './admin-reports/common.jsx';
import { Async, Button, Card, Empty, Field, Icon, Stat, Stats, Table, Tabs, Tag } from '../ui/index.js';

const range = () => ({ from: today().slice(0, 8) + '01', to: today() });
const Muted = ({ children }) => <span className="muted">{children}</span>;

export default function AdmDashboard() {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const [tab, setTab] = useState('over');
  const tabs = isMgr ? [
    { key: 'over', label: 'Tổng quan', icon: 'dashboard' },
    { key: 'rev', label: 'Báo cáo doanh thu', icon: 'banknote' },
    { key: 'inv', label: 'Tồn kho và hạn dùng', icon: 'package' },
  ] : [];
  return (
    <div data-page="adm_dashboard">
      {tabs.length > 0 && <Tabs tabs={tabs} value={tab} onChange={setTab} />}
      {tab === 'over' && <Overview />}
      {tab === 'rev' && isMgr && <Revenue />}
      {tab === 'inv' && isMgr && <Inventory />}
    </div>
  );
}

function SystemStats({ s }) {
  return (
    <Stats>
      <Stat label="Tài khoản hoạt động" value={s.users_active ?? 0} />
      <Stat label="Tài khoản bị khóa" value={(s.users_disabled ?? 0) + (s.users_locked ?? 0)} />
      <Stat label="Quản trị viên" value={s.admins_active ?? 0} />
      <Stat label="Chi nhánh" value={s.branches_active ?? 0} />
      <Stat label="Thao tác 24 giờ (nhật ký)" value={s.audit_24h ?? 0} />
      <Stat label="Sao lưu gần nhất" value={<span style={{ fontSize: 16 }}>{s.backups?.last_at || 'chưa có'}</span>} />
      <Stat label="Cảnh báo chưa xử lý" value={s.alerts_open ?? 0} />
      <Stat label="Yêu cầu dữ liệu cá nhân đang mở" value={s.dsr_open ?? 0} />
      <Stat label="Quá hạn xử lý" value={s.dsr_overdue ?? 0} />
      <Stat label="Sự cố dữ liệu đang mở" value={s.breaches_open ?? 0} />
    </Stats>
  );
}

function ByRegion({ rows }) {
  if (!rows || !rows.length) return null;
  return (
    <Card title="Theo khu vực">
      <Table rows={rows} rowKey="code" columns={[
        { key: 'code', label: 'Khu vực', render: (x) => <><b>{x.code}</b> {x.name} {!x.active && <Tag tone="bad">Ngừng</Tag>}</> },
        { key: 'branches', label: 'Chi nhánh', num: true },
        { key: 'users', label: 'Tài khoản', num: true },
        { key: 'admins', label: 'Quản trị khu vực', num: true },
        { key: 'visits_today', label: 'Lượt khám hôm nay', num: true, render: (x) => x.visits_today ?? <Muted>-</Muted> },
      ]} />
    </Card>
  );
}

// Thẻ nhắc việc thiết lập: chỉ hiện cho chủ / quản trị khi còn việc chưa làm.
function SetupCard() {
  const { hasRole } = useSession();
  const st = useApi(hasRole('admin') ? '/api/setup/summary' : null);
  const n = st.data?.open ?? 0;
  if (!n) return null;
  return (
    <Card title={`Còn ${n} việc thiết lập`} icon="circle-check" data-card="setup">
      <p className="muted">Hoàn tất các việc đầu tiên để phòng khám dùng được đầy đủ: thông tin phòng khám, tài khoản, bảng giá, thuốc, sao lưu...</p>
      <Button variant="pri" icon="external" data-open="adm_setup" onClick={() => go('adm_setup')}>Mở trang thiết lập</Button>
    </Card>
  );
}

function Overview() {
  const st = useApi('/api/adm/dashboard');
  useInterval(st.reload, 60000);
  return (
    <>
    <SetupCard />
    <Async state={st}>
      {(d) => {
        if (d.scope === 'system') {
          return (
            <>
              <ByRegion rows={d.by_region} />
              <Card title="Số liệu hệ thống">
                <SystemStats s={d.system || {}} />
                <p className="muted">Quản trị hệ thống không xem doanh thu, bệnh phổ biến hay hiệu suất bác sĩ. Các số liệu này dành cho vai trò Quản lý.</p>
              </Card>
            </>
          );
        }
        const rev = (x) => (x.available ? money(x.amount) : <span className="muted">chưa có dữ liệu tài chính</span>);
        return (
          <>
            <Stats>
              <Stat label="Lượt khám hôm nay" value={d.visits_today} />
              <Stat label="Đang chờ" value={d.waiting_now} />
              <Stat label="Doanh thu hôm nay" value={<span style={{ fontSize: 16 }}>{rev(d.revenue_today)}</span>} />
              <Stat label="Doanh thu tháng" value={<span style={{ fontSize: 16 }}>{rev(d.revenue_month)}</span>} />
            </Stats>
            <Card title={`Bệnh phổ biến (${d.days} ngày, theo mã ICD trên đơn thuốc)`}>
              <Table rows={d.common_diseases} rowKey="icd" empty={<Empty text="Chưa có dữ liệu chẩn đoán" icon="stethoscope" />} columns={[
                { key: 'icd', label: 'ICD' }, { key: 'text', label: 'Chẩn đoán' }, { key: 'n', label: 'Số đơn', num: true },
              ]} />
            </Card>
            <Card title={`Hiệu suất bác sĩ (${d.days} ngày)`}>
              <Table rows={d.doctor_performance} rowKey="full_name" empty={<Empty text="Chưa có lượt khám" icon="chart" />} columns={[
                { key: 'full_name', label: 'Bác sĩ' }, { key: 'visits', label: 'Lượt khám', num: true }, { key: 'done', label: 'Hoàn thành', num: true },
                { key: 'avg_minutes', label: 'TB phút/lượt', num: true }, { key: 'prescriptions', label: 'Đơn thuốc', num: true },
              ]} />
            </Card>
            <ByRegion rows={d.by_region} />
            <Card title="Hệ thống"><SystemStats s={d.system || {}} /></Card>
            <p className="muted"><Icon name="refresh" size={14} /> Tự làm mới mỗi 60 giây.</p>
          </>
        );
      }}
    </Async>
    </>
  );
}

function Revenue() {
  const [st, apply, q] = useFiltered('/api/adm/reports/revenue', range());
  return (
    <>
      <PeriodForm init={q} onApply={apply} actions={(read) => <Button icon="download" variant="ghost" onClick={(e) => downloadUrl('/api/adm/reports/revenue/export' + qs(read(e.currentTarget)), 'doanh-thu.csv')}>Xuất Excel (CSV)</Button>} />
      <Async state={st}>
          {(r) => {
            if (!r.available) return <Empty text="Chưa có dữ liệu tài chính" icon="banknote" />;
            const m = (v) => (v == null ? '—' : money(v));
            return (
              <>
                <Stats>
                  <Stat label="Tổng tiền thực thu" value={money(r.total)} />
                  <Stat label="Số giao dịch" value={r.payments} />
                  <Stat label="Tổng phiếu thu còn hiệu lực" value={m(r.reconcile.receipts_due_total)} />
                  <Stat label="Chênh lệch với phiếu thu" value={m(r.reconcile.diff_vs_payments)} />
                </Stats>
                <Card title="Theo ngày">
                  <Table rows={r.by_day} rowKey="date" empty={<Empty text="Không có giao dịch trong kỳ" icon="banknote" />} columns={[
                    { key: 'date', label: 'Ngày' }, { key: 'count', label: 'Giao dịch', num: true }, { key: 'amount', label: 'Số tiền', num: true, render: (x) => money(x.amount) },
                  ]} />
                </Card>
                <Card title="Theo hình thức thanh toán">
                  <Table rows={r.by_method} rowKey="method" empty={<Empty text="Không có dữ liệu" icon="wallet" />} columns={[
                    { key: 'method', label: 'Hình thức' }, { key: 'count', label: 'Giao dịch', num: true }, { key: 'amount', label: 'Số tiền', num: true, render: (x) => money(x.amount) },
                  ]} />
                </Card>
                <Card title="Đối chiếu theo ca thu ngân">
                  <Table rows={r.by_shift} rowKey={(x, i) => x.shift_id ?? 'n' + i} empty={<Empty text="Không có ca thu trong kỳ" icon="timer" />} columns={[
                    { key: 'shift_id', label: 'Ca', render: (x) => x.shift_id ?? '—' },
                    { key: 'cashier', label: 'Thu ngân' },
                    { key: 'amount', label: 'Thực thu', num: true, render: (x) => money(x.amount) },
                    { key: 'cash', label: 'Tiền mặt', num: true, render: (x) => money(x.cash) },
                    { key: 'expected_cash', label: 'Tiền mặt kỳ vọng', num: true, render: (x) => (x.expected_cash == null ? '' : money(x.expected_cash)) },
                    { key: 'counted_cash', label: 'Kiểm đếm', num: true, render: (x) => (x.counted_cash == null ? '' : money(x.counted_cash)) },
                    { key: 'diff', label: 'Chênh lệch', num: true, render: (x) => (x.diff == null ? '' : money(x.diff)) },
                  ]} />
                </Card>
              </>
            );
          }}
      </Async>
    </>
  );
}

function Inventory() {
  const [st, apply, q] = useFiltered('/api/adm/reports/inventory', range());
  return (
    <>
      <PeriodForm init={q} onApply={apply} actions={(read) => <><Button icon="download" variant="ghost" onClick={(e) => downloadUrl('/api/adm/reports/inventory/export' + qs(read(e.currentTarget)), 'so-kho.csv')}>Xuất sổ kho (CSV)</Button><Button icon="download" variant="ghost" onClick={(e) => downloadUrl('/api/adm/reports/inventory/export' + qs({ ...read(e.currentTarget), format: 'pdf' }), 'so-kho.pdf')}>Tải PDF</Button></>} />
      <Async state={st}>
          {(r) => {
            if (!r.available) return <Empty text="Chưa có dữ liệu kho" icon="package" />;
            return (
              <>
                <Card title="Nhập xuất tồn">
                  <Table rows={r.rows} rowKey="code" empty={<Empty text="Chưa có phát sinh kho" icon="package" />} columns={[
                    { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên thuốc' }, { key: 'unit', label: 'ĐVT' },
                    { key: 'opening', label: 'Tồn đầu', num: true }, { key: 'qty_in', label: 'Nhập', num: true }, { key: 'qty_out', label: 'Xuất', num: true }, { key: 'closing', label: 'Tồn cuối', num: true },
                    { key: 'matches_batches', label: 'Khớp tồn lô', render: (x) => (x.matches_batches === null ? '' : x.matches_batches ? <Tag tone="ok">Khớp</Tag> : <Tag tone="bad">Lệch</Tag>) },
                  ]} />
                </Card>
                <Card title={`Lô hết hạn và sắp hết hạn (${r.warn_days} ngày)`}>
                  <Table rows={r.expiring} rowKey={(x, i) => `${x.drug}-${x.batch_no}-${i}`} empty={<Empty text="Không có lô sắp hết hạn" icon="check" />} columns={[
                    { key: 'drug', label: 'Thuốc' }, { key: 'batch_no', label: 'Số lô' },
                    { key: 'expiry_date', label: 'Hạn dùng', render: (x) => String(x.expiry_date).slice(0, 10) },
                    { key: 'qty_on_hand', label: 'Còn', num: true }, { key: 'days_left', label: 'Ngày còn lại', num: true },
                    { key: 'flag', label: 'Cảnh báo', render: (x) => (x.flag === 'expired' ? <Tag tone="bad">Đã hết hạn</Tag> : <Tag tone="warn">Sắp hết hạn</Tag>) },
                  ]} />
                </Card>
              </>
            );
          }}
      </Async>
    </>
  );
}
