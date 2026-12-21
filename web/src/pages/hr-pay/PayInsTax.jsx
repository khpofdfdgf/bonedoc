// Tab "Bảo hiểm" (bảng kê BHXH/BHYT/BHTN) và "Quyết toán thuế năm" (TNCN).
import { useState } from 'react';
import { useApi } from '../../lib/hooks.js';
import { money, thisMonth } from '../../lib/format.js';
import { Async, Card, Empty, Field, Muted, Stat, Stats, Table, Tag, Toolbar } from '../../ui/index.js';
import { LEGAL } from './common.jsx';

export function PayInsurance({ initialMonth }) {
  const [month, setMonth] = useState(initialMonth || thisMonth());
  const st = useApi('/api/hr/insurance/statement?month=' + month);
  const ch = useApi('/api/hr/insurance/changes?month=' + month);
  const names = (a) => a.map((x) => x.name).join(', ') || 'không';
  return (
    <>
      <Toolbar>
        <Field label="Tháng"><input type="month" id="ins-month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field>
        <a className="ghost" href={`/api/hr/insurance/statement?month=${month}&format=csv`} download>Bảng kê đóng (CSV)</a>
        <a className="ghost" href={`/api/hr/insurance/changes?month=${month}&format=csv`} download>Danh sách tăng/giảm (CSV)</a>
      </Toolbar>
      {st.error && st.data === undefined ? <Empty text={st.error.message || 'Chưa có kỳ lương cho tháng này'} icon="shield" /> : (
        <Async state={st}>
          {(s) => (
            <>
              <Stats>
                <Stat label="Người đóng" value={s.rows.length} />
                <Stat label="Người lao động đóng" value={money(s.total.employee)} />
                <Stat label="Đơn vị đóng" value={money(s.total.employer)} />
              </Stats>
              <Card title={`Bảng kê đóng BHXH, BHYT, BHTN tháng ${month}`}>
                <Table
                  rows={s.rows}
                  rowKey="code"
                  empty="Chưa có người đóng bảo hiểm trong tháng này"
                  columns={[
                    { key: 'code', label: 'Mã' }, { key: 'name', label: 'Họ tên' },
                    { key: 'insurance_salary', label: 'Lương đóng', num: true, render: (r) => money(r.insurance_salary) },
                    { key: 'bhxh', label: 'BHXH', num: true, render: (r) => money(r.employee.bhxh) },
                    { key: 'bhyt', label: 'BHYT', num: true, render: (r) => money(r.employee.bhyt) },
                    { key: 'bhtn', label: 'BHTN', num: true, render: (r) => money(r.employee.bhtn) },
                    { key: 'nld', label: 'NLĐ', num: true, render: (r) => money(r.employee.total) },
                    { key: 'dv', label: 'Đơn vị', num: true, render: (r) => money(r.employer.total) },
                  ]}
                />
                <Muted>{LEGAL.insurance}</Muted>
              </Card>
            </>
          )}
        </Async>
      )}
      {ch.data && (
        <Card title="Tăng / giảm so với tháng trước">
          <p>Tăng: {names(ch.data.increase)}. Giảm: {names(ch.data.decrease)}. Đổi mức đóng: {names(ch.data.salary_changed)}.</p>
        </Card>
      )}
    </>
  );
}

export function PayTax({ initialYear }) {
  const [year, setYear] = useState(Number(initialYear) || new Date().getFullYear());
  const st = useApi('/api/hr/tax/annual?year=' + year);
  return (
    <>
      <Toolbar>
        <Field label="Năm"><input type="number" id="tax-year" value={year} min={2020} max={2100} onChange={(e) => e.target.value && setYear(Number(e.target.value))} /></Field>
        <a className="ghost" href={`/api/hr/tax/annual?year=${year}&format=csv`} download>Xuất CSV</a>
      </Toolbar>
      <Async state={st}>
        {(t) => (
          <>
            <Stats>
              <Stat label="Thuế phải nộp cả năm" value={money(t.total.tax_due)} />
              <Stat label="Đã khấu trừ" value={money(t.total.withheld)} />
              <Stat label="Nộp thêm" value={money(t.total.pay_more)} />
              <Stat label="Được hoàn" value={money(t.total.refund)} />
            </Stats>
            <Card>
              <Table
                rows={t.rows}
                rowKey="code"
                empty={<Empty text="Chưa có kỳ lương đã chốt trong năm" icon="invoice" />}
                columns={[
                  { key: 'code', label: 'Mã' }, { key: 'name', label: 'Họ tên' },
                  { key: 'months', label: 'Tháng', num: true },
                  { key: 'income', label: 'Thu nhập chịu thuế', num: true, render: (r) => money(r.income) },
                  { key: 'insurance', label: 'BH', num: true, render: (r) => money(r.insurance) },
                  { key: 'deductions', label: 'Giảm trừ', num: true, render: (r) => money(r.deductions) },
                  { key: 'taxable', label: 'Tính thuế', num: true, render: (r) => money(r.taxable) },
                  { key: 'tax_due', label: 'Thuế phải nộp', num: true, render: (r) => money(r.tax_due) },
                  { key: 'withheld', label: 'Đã khấu trừ', num: true, render: (r) => money(r.withheld) },
                  {
                    key: 'diff', label: 'Chênh lệch', num: true,
                    render: (r) => <Tag tone={r.diff > 0 ? 'warn' : r.diff < 0 ? 'ok' : undefined}>{r.diff > 0 ? 'Nộp thêm ' : r.diff < 0 ? 'Hoàn ' : ''}{money(Math.abs(r.diff))}</Tag>,
                  },
                ]}
              />
            </Card>
            <Muted>{t.note}</Muted>
            <Muted>{LEGAL.tax}</Muted>
          </>
        )}
      </Async>
    </>
  );
}
