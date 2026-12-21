// Ba báo cáo quản trị: bệnh phổ biến, hiệu suất bác sĩ, hợp nhất chi nhánh.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { downloadUrl } from '../../lib/download.js';
import { money, qs, today, addDays } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, Icon, Select, Stat, Stats, Table, Tag } from '../../ui/index.js';
import { PeriodForm, useFiltered } from './common.jsx';

export const range30 = () => ({ from: addDays(today(), -29), to: today() });
const Dash = () => <span className="muted">—</span>;
const val = (x) => (x == null ? <Dash /> : x);
const delta = (x) => (x == null || x === 0 ? null : <span className="muted"> ({x > 0 ? '+' : ''}{x})</span>);
const TREND = { up: <Tag tone="bad">Tăng</Tag>, down: <Tag tone="ok">Giảm</Tag>, new: <Tag tone="warn">Mới</Tag>, flat: <Tag>Ổn định</Tag> };
const AGES = ['0-5', '6-17', '18-39', '40-59', '60+'];

export function Diseases() {
  const [lists, setLists] = useState({ regions: [], branches: [] });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const sc = await api('/api/scope/me', 'GET', undefined, { quiet: true });
        const ids = new Set(sc.shared?.reports || []);
        const regions = (await api('/api/regions', 'GET', undefined, { quiet: true })).filter((x) => ids.has(x.id));
        const branches = (await api('/api/adm/branches', 'GET', undefined, { quiet: true })).filter((b) => ids.has(b.region_id ?? 1));
        if (live) setLists({ regions, branches });
      } catch { /* không có danh sách: chỉ lọc theo ngày */ }
    })();
    return () => { live = false; };
  }, []);
  const [st, apply, q] = useFiltered('/api/adm/reports/diseases', range30());
  const opts = (l) => l.map((x) => [x.id, x.name]);
  return (
    <>
      <PeriodForm
        init={q}
        onApply={apply}
        busy={st.loading}
        extra={(
          <>
            <Field label="Khu vực"><Select name="region_id" placeholder="Tất cả" options={opts(lists.regions)} /></Field>
            <Field label="Chi nhánh"><Select name="branch_id" placeholder="Tất cả" options={opts(lists.branches)} /></Field>
          </>
        )}
        actions={(read) => <Button variant="ghost" icon="download" onClick={(e) => downloadUrl('/api/adm/reports/diseases' + qs({ format: 'csv', ...read(e.currentTarget) }), 'benh-pho-bien.csv')}>Xuất CSV</Button>}
      />
      <Async state={st}>
        {(r) => (
          <>
            <Stats>
              <Stat label="Tổng ca có chẩn đoán" value={r.total_cases} />
              <Stat label="Kỳ báo cáo" value={`${r.from} → ${r.to}`} />
              <Stat label="Kỳ liền trước" value={`${r.previous.from} → ${r.previous.to}`} />
              <Stat label="Ngưỡng ẩn ô nhỏ" value={'<' + r.min_cell} />
            </Stats>
            <Card title="Top 10 bệnh theo mã ICD-10 (chẩn đoán chính)">
              <Table
                rows={r.top}
                rowKey="icd"
                empty={<Empty text="Chưa có lượt khám hoàn tất có chẩn đoán trong kỳ" icon="stethoscope" />}
                columns={[
                  { key: 'icd', label: 'ICD' },
                  { key: 'name', label: 'Tên bệnh', render: (x) => x.name || '' },
                  { key: 'count', label: 'Số ca', num: true },
                  { key: 'prev_count', label: 'Kỳ trước', num: true },
                  { key: 'change_pct', label: 'Thay đổi', num: true, render: (x) => (x.change_pct == null ? '—' : x.change_pct + '%') },
                  { key: 'trend', label: 'Xu hướng', render: (x) => TREND[x.trend] || <Dash /> },
                  { key: 'male', label: 'Nam', num: true, render: (x) => (x.by_gender ? x.by_gender.male : '—') },
                  { key: 'female', label: 'Nữ', num: true, render: (x) => (x.by_gender ? x.by_gender.female : '—') },
                  ...AGES.map((k) => ({ key: 'age' + k, label: k, num: true, render: (x) => (x.by_age ? x.by_age[k] : '—') })),
                  { key: 'region', label: 'Khu vực', render: (x) => (x.by_region ? x.by_region.map((g) => <div key={g.region_id ?? g.region}>{g.region || g.region_id}: {g.count}</div>) : '—') },
                ]}
              />
              <p className="muted">{r.source}. {r.note}</p>
            </Card>
          </>
        )}
      </Async>
    </>
  );
}

export function Doctors() {
  const [st, apply, q] = useFiltered('/api/adm/reports/doctors', { ...range30(), compare: true });
  return (
    <>
      <PeriodForm
        init={q}
        onApply={apply}
        busy={st.loading}
        extra={<label className="inline"><input type="checkbox" name="compare" defaultChecked style={{ width: 'auto' }} /> So với kỳ liền trước</label>}
      />
      <Async state={st}>
        {(r) => {
          const d = (x, k) => (x.delta ? delta(x.delta[k]) : null);
          return (
            <>
              <Card title={`Chỉ số theo bác sĩ (${r.from} → ${r.to})`}>
                <Table
                  rows={r.rows}
                  rowKey={(x, i) => x.id ?? x.name ?? i}
                  empty={<Empty text="Chưa có lượt khám hoàn tất trong kỳ" icon="user-check" />}
                  columns={[
                    { key: 'name', label: 'Bác sĩ' },
                    { key: 'visits', label: 'Lượt khám', num: true, render: (x) => <>{x.visits}{d(x, 'visits')}</> },
                    { key: 'avg_minutes', label: 'Phút khám TB', num: true, render: (x) => <>{val(x.avg_minutes)}{d(x, 'avg_minutes')}</> },
                    { key: 'revenue', label: 'Doanh thu', num: true, render: (x) => <>{x.revenue == null ? <Dash /> : money(x.revenue)}{d(x, 'revenue')}</> },
                    { key: 'revisit_rate', label: 'Tái khám (%)', num: true, render: (x) => <>{val(x.revisit_rate)}{d(x, 'revisit_rate')}</> },
                    { key: 'nps_avg', label: 'Hài lòng (NPS)', num: true, render: (x) => <>{val(x.nps_avg)}{x.nps_n ? <span className="muted"> /{x.nps_n}</span> : null}{d(x, 'nps_avg')}</> },
                    { key: 'antibiotic_rate', label: 'Đơn kháng sinh (%)', num: true, render: (x) => <>{val(x.antibiotic_rate)}{d(x, 'antibiotic_rate')}</> },
                    { key: 'lab_orders', label: 'Chỉ định CLS', num: true, render: (x) => <>{x.lab_orders}{d(x, 'lab_orders')}</> },
                  ]}
                />
                {r.compare && <p className="muted">Số trong ngoặc: chênh lệch so với kỳ {r.previous.from} → {r.previous.to}.</p>}
                {r.note && <p className="muted">{r.note}</p>}
              </Card>
              <Card title="Định nghĩa các chỉ số">
                <ul>{Object.entries(r.definitions || {}).map(([k, t]) => <li key={k}>{t}</li>)}</ul>
              </Card>
            </>
          );
        }}
      </Async>
    </>
  );
}

export function Consolidated() {
  const [st, apply, q] = useFiltered('/api/adm/reports/consolidated', range30());
  const rowCols = (label) => [
    { key: 'name', label, render: (x) => x._name },
    { key: 'visits', label: 'Lượt khám', num: true },
    { key: 'new_patients', label: 'BN mới', num: true },
    { key: 'revenue', label: 'Doanh thu', num: true, render: (x) => (x.revenue == null ? <Dash /> : money(x.revenue)) },
    { key: 'active_staff', label: 'Nhân sự', num: true },
  ];
  return (
    <>
      <PeriodForm init={q} onApply={apply} busy={st.loading} />
      <Async state={st}>
        {(r) => {
          const t = r.totals, s = r.sources;
          const branches = r.branches.map((x) => ({ ...x, _name: `${x.branch} (${x.region || 'KV' + x.region_id})` }));
          const regions = r.regions.map((x) => ({ ...x, _name: x.region || 'KV' + x.region_id }));
          return (
            <>
              <Stats>
                <Stat label="Lượt khám hoàn tất" value={t.visits} />
                <Stat label="Bệnh nhân mới" value={t.new_patients} />
                <Stat label="Doanh thu" value={t.revenue == null ? '—' : money(t.revenue)} />
                <Stat label="Nhân sự hoạt động" value={t.active_staff} />
              </Stats>
              <Card title="Theo chi nhánh">
                <Table rows={branches} rowKey={(x, i) => x.branch_id ?? i} columns={rowCols('Chi nhánh')} empty={<Empty text="Không có chi nhánh trong phạm vi" icon="building" />} />
              </Card>
              <Card title="Theo khu vực">
                <Table rows={regions} rowKey={(x, i) => x.region_id ?? i} columns={rowCols('Khu vực')} empty={<Empty text="Không có dữ liệu" icon="map-pin" />} />
              </Card>
              <Card title="Điều chuyển kho và lịch nhân sự (chỉ xem tóm tắt)">
                <p>
                  <Icon name="package" /> Phiếu điều chuyển kho:{' '}
                  {s.transfers.available
                    ? <>{s.transfers.total} phiếu trong kỳ {Object.entries(s.transfers.by_status).map(([k, n]) => <Tag key={k}>{k}: {n}</Tag>)}</>
                    : <span className="muted">chưa có dữ liệu</span>}
                </p>
                <p>
                  <Icon name="calendar-clock" /> Ca làm việc:{' '}
                  {s.hr.available
                    ? (s.hr.shifts_by_branch.length ? s.hr.shifts_by_branch.map((x) => <Tag key={x.branch_id}>CN {x.branch_id}: {x.shifts} ca</Tag>) : 'không có ca trong kỳ')
                    : <span className="muted">chưa có dữ liệu</span>}
                </p>
                <p className="muted">{r.note}</p>
              </Card>
            </>
          );
        }}
      </Async>
    </>
  );
}
