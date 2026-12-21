// Các thẻ của "Báo cáo tài chính": doanh thu, lãi/lỗ, công nợ, giảm giá, cảnh báo, thu hộ COD, xuất BHYT.
import { useState } from 'react';
import { money } from '../../lib/format.js';
import { useApi } from '../../lib/hooks.js';
import { Async, Card, Empty, Select, Stat, Stats, Tag, Toolbar } from '../../ui/index.js';
import { DataTable, DlButton, FIN, Note, Warn, csvUrl, rangeQs } from './common.jsx';
import { Icon } from '../../ui/index.js';

const sum = (rows, k) => rows.reduce((a, x) => a + (Number(x[k]) || 0), 0);

export function Revenue({ q }) {
  const [group, setGroup] = useState('day');
  const url = `/reports/revenue?group=${group}&${q}`;
  const st = useApi(FIN + url);
  return (
    <>
      <Toolbar>
        <Select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Nhóm"
          options={{ day: 'Theo ngày', service: 'Theo dịch vụ/thuốc', doctor: 'Theo bác sĩ', method: 'Theo phương thức thanh toán' }} />
        <DlButton url={csvUrl(url)} name="doanh-thu.csv" />
      </Toolbar>
      <Async state={st}>{(r) => (
        <>
          <Stats>
            <Stat label="Số dòng" value={r.rows.length} />
            <Stat label="Tổng ghi nhận" value={money(r.rows.reduce((a, x) => a + (x.net ?? x.patient ?? x.amount ?? x.total ?? 0), 0))} />
          </Stats>
          <Card><DataTable columns={r.columns} rows={r.rows} /><Note>{r.note}</Note></Card>
        </>
      )}</Async>
    </>
  );
}

export function Profit({ q }) {
  const url = '/reports/profit?' + q;
  const st = useApi(FIN + url);
  return (
    <Async state={st}>{(p) => (
      <>
        <Stats>
          <Stat label="Doanh thu thuần" value={money(p.net_revenue)} />
          <Stat label="Hoàn tiền" value={money(p.refunds)} />
          <Stat label="Thu khác (gồm bán gói)" value={money(p.other_income)} />
          <Stat label="Tổng chi" value={money(p.total_expense)} />
          <Stat label="Lãi/lỗ" value={<b>{money(p.profit)}</b>} />
        </Stats>
        <Card title="Chi theo khoản mục">
          <DataTable columns={[{ key: 'category', label: 'Khoản chi' }, { key: 'total', label: 'Số tiền' }]} rows={p.expenses} />
          <Note>{p.note}</Note>
          <Toolbar><DlButton url={csvUrl(url)} name="lai-lo.csv" /></Toolbar>
        </Card>
      </>
    )}</Async>
  );
}

// /debts chỉ dành cho kế toán/quản lý (BOOK); chủ phòng khám xem báo cáo khác.
export function Debts({ canBook }) {
  const st = useApi(canBook ? FIN + '/debts' : null);
  if (!canBook) return <Card><p className="muted">Công nợ người bệnh chỉ dành cho kế toán hoặc quản lý.</p></Card>;
  return (
    <Async state={st}>{(d) => (
      <>
        <Stats>
          <Stat label="Số người bệnh còn nợ" value={d.length} />
          <Stat label="Tổng nợ" value={money(sum(d, 'total'))} />
        </Stats>
        <Card>
          <DataTable columns={[{ key: 'patient_name', label: 'Người bệnh' }, { key: '0-30', label: '0-30 ngày' }, { key: '31-60', label: '31-60 ngày' },
            { key: '61-90', label: '61-90 ngày' }, { key: '>90', label: 'Trên 90 ngày' }, { key: 'total', label: 'Tổng nợ' }]} rows={d} />
        </Card>
      </>
    )}</Async>
  );
}

export function Discounts({ q }) {
  const url = '/reports/discounts?' + q;
  const st = useApi(FIN + url);
  return (
    <Async state={st}>{(r) => (
      <>
        <Stats><Stat label="Tổng giảm giá" value={money(r.total)} /></Stats>
        <Card><DataTable columns={r.columns} rows={r.rows} /><Toolbar><DlButton url={csvUrl(url)} name="giam-gia.csv" /></Toolbar></Card>
      </>
    )}</Async>
  );
}

export function Alerts({ q }) {
  const st = useApi(FIN + '/reports/alerts?' + q);
  return (
    <Async state={st}>{(a) => (
      <Card>
        {a.alerts.length
          ? a.alerts.map((x, i) => <p key={i} className="tag bad"><Icon name="alert-triangle" size={14} /> {x.message} {x.ref || ''}</p>)
          : <Empty text="Không có cảnh báo bất thường" icon="check" />}
        <p className="muted">
          Ngưỡng: giảm giá &gt; {a.thresholds.discountAlertPct}%, chênh lệch ca &gt; {money(a.thresholds.shiftDiffAlert)}, &gt; {a.thresholds.refundAlertCount} yêu cầu hoàn/người.
        </p>
      </Card>
    )}</Async>
  );
}

export function Cod({ q }) {
  const [group, setGroup] = useState('shipper');
  const u = `/cod/report?group=${group}&${q}`;
  const st = useApi(FIN + u);
  return (
    <>
      <Toolbar>
        <Select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Nhóm" options={{ shipper: 'Theo người giao', day: 'Theo ngày' }} />
        <DlButton url={csvUrl(u)} name="thu-ho-cod.csv" />
      </Toolbar>
      <Async state={st}>{(r) => (
        <>
          <Stats>
            <Stat label="Phiếu nộp" value={sum(r.rows, 'handovers')} />
            <Stat label="Thực nhận" value={money(sum(r.rows, 'received'))} />
            <Stat label="Đang chờ nhận" value={money(sum(r.rows, 'pending'))} />
            <Stat label="Đã giao chưa nộp" value={money(r.unsubmitted_total)} />
          </Stats>
          <Card><DataTable columns={r.columns} rows={r.rows} /><Note>{r.note}</Note></Card>
          <Card title="Đơn đã giao có thu hộ nhưng chưa nộp tiền">
            <DataTable columns={[{ key: 'shipper', label: 'Người giao' }, { key: 'orders', label: 'Số đơn' }, { key: 'amount', label: 'Số tiền' }]} rows={r.unsubmitted} />
          </Card>
        </>
      )}</Async>
    </>
  );
}

// Xuất BHYT mô phỏng: chỉ là bản nháp, không phải hồ sơ giám định chính thức (ghi chú pháp lý do máy chủ trả trong x.note)
export function Bhyt({ q }) {
  const st = useApi(`${FIN}/bhyt/export?${q}`);
  return (
    <Async state={st}>{(x) => (
      <>
        <Warn>{x.note}</Warn>
        <Stats>
          <Stat label="Hồ sơ hợp lệ" value={x.records} />
          <Stat label="BHYT đề nghị thanh toán" value={money(x.total_bhyt)} />
          <Stat label="Hồ sơ lỗi" value={x.errors.length} />
        </Stats>
        <Card>
          <Toolbar>
            {['xml1', 'xml2', 'xml3'].map((f) => (
              <DlButton key={f} url={`${FIN}/bhyt/export?file=${f}&${q}`} name={`${f.toUpperCase()}.xml`}>{f.toUpperCase()}.xml</DlButton>
            ))}
          </Toolbar>
          <h3>Hồ sơ lỗi</h3>
          {x.errors.length
            ? x.errors.map((e, i) => <p key={i} className="tag bad">{e.ma_lk} - {e.patient}: {(e.reasons || []).join('; ')}</p>)
            : <Empty text="Không có hồ sơ lỗi" icon="check" />}
        </Card>
      </>
    )}</Async>
  );
}

export { rangeQs, Tag };
