// Tab "Kỳ lương": tạo kỳ, tính lương, duyệt cấp 1, chốt, xem phiếu, hoa hồng, hạch toán, tải tệp ngân hàng.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Empty, Muted, Stat, Stats, Table, Tag, Toolbar, confirmBox } from '../../ui/index.js';
import { LEGAL, sumBy, useDo } from './common.jsx';

export default function PayPeriods({ canLock }) {
  const periods = useApi('/api/hr/payroll/periods');
  const [open, setOpen] = useState(null);       // kỳ đang xem phiếu
  const [journal, setJournal] = useState(null); // kỳ đang xem bút toán
  const slips = useApi(open ? `/api/hr/payroll/periods/${open}/slips` : null);
  const jr = useApi(journal ? `/api/hr/payroll/periods/${journal}/journal` : null);
  const [comm, setComm] = useState(null);       // { pid, eid }
  const cm = useApi(comm ? `/api/hr/payroll/periods/${comm.pid}/commission/${comm.eid}` : null);
  const reloadAll = () => { periods.reload(); if (open) slips.reload(); if (journal) jr.reload(); };
  const [run, busy] = useDo(reloadAll);
  const P = (id, tail, body = {}) => api(`/api/hr/payroll/periods/${id}/${tail}`, 'POST', body);

  const create = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    if (!b.standard_days) delete b.standard_days;
    if (await run(() => api('/api/hr/payroll/periods', 'POST', b), 'Đã tạo kỳ')) f.reset();
  };
  const lock = async (p) => {
    if (await confirmBox('Chốt kỳ lương? Không thể sửa sau khi chốt.', { danger: true, okText: 'Chốt kỳ' })) run(() => P(p.id, 'lock'), 'Đã chốt kỳ lương');
  };
  const columns = [
    { key: 'month', label: 'Tháng' },
    { key: 'range', label: 'Từ - đến', render: (p) => `${p.from_date} → ${p.to_date}` },
    { key: 'status', label: 'Trạng thái', render: (p) => (p.status === 'locked' ? <Tag tone="ok">Đã chốt</Tag> : <Tag tone="warn">Nháp</Tag>) },
    {
      key: 'act', label: '',
      render: (p) => (
        <div className="toolbar">
          <Button variant="ghost" icon="eye" onClick={() => { setOpen(p.id); setComm(null); }} data-act="view">Xem phiếu</Button>
          {p.status === 'draft' && <Button variant="ghost" icon="refresh" disabled={busy} data-act="calc" onClick={() => run(() => P(p.id, 'calculate'), (r) => `Đã tính ${r.slips.length} phiếu, bỏ qua ${r.skipped.length}`)}>Tính lương</Button>}
          {p.status === 'draft' && canLock && <Button variant="ghost" icon="check" disabled={busy} data-act="review" onClick={() => run(() => P(p.id, 'review'), 'Đã duyệt cấp 1')}>Duyệt cấp 1</Button>}
          {p.status === 'draft' && canLock && <Button variant="danger" icon="lock" disabled={busy} data-act="lock" onClick={() => lock(p)}>Chốt</Button>}
          {p.status === 'locked' && (
            <>
              <a className="ghost" href={`/api/hr/payroll/periods/${p.id}/bank-csv`} download>CSV ngân hàng</a>
              <a className="ghost" href={`/api/hr/payroll/periods/${p.id}/bank-file?bank=bidv`} download>BIDV</a>
              <a className="ghost" href={`/api/hr/payroll/periods/${p.id}/bank-file?bank=tcb`} download>Techcombank</a>
              <Button variant="ghost" icon="message" disabled={busy} onClick={() => run(() => P(p.id, 'send-slips'), (r) => `Đã gửi ${r.sent} phiếu, bỏ qua ${r.skipped.length}`)}>Gửi phiếu</Button>
              <Button variant="ghost" icon="invoice" onClick={() => setJournal(p.id)}>Hạch toán</Button>
            </>
          )}
          {p.status !== 'locked' && p.reviewed_by && <Tag tone="ok">Đã duyệt cấp 1</Tag>}
        </div>
      ),
    },
  ];

  return (
    <>
      <form className="toolbar" onSubmit={create}>
        <input name="month" placeholder="Tháng YYYY-MM" required pattern="\d{4}-\d{2}" aria-label="Tháng" />
        <input name="standard_days" type="number" step="0.5" placeholder="Ngày công chuẩn (26)" aria-label="Ngày công chuẩn" />
        <Button variant="pri" type="submit" icon="plus" busy={busy}>Tạo kỳ lương</Button>
      </form>
      <Async state={periods}>
        {(rows) => <Card><Table rows={rows} columns={columns} empty={<Empty text="Chưa có kỳ lương" icon="wallet" />} /></Card>}
      </Async>

      {journal && (
        <Async state={jr}>
          {(j) => (
            <Card title={`Bút toán lương ${j.period}`} icon="invoice" actions={<>{j.balanced ? <Tag tone="ok">Cân Nợ/Có</Tag> : <Tag tone="bad">Lệch</Tag>}<Button variant="ghost" onClick={() => setJournal(null)}>Đóng</Button></>}>
              <Table
                rows={j.lines}
                rowKey={(l, i) => i}
                columns={[
                  { key: 'account', label: 'Tài khoản' }, { key: 'memo', label: 'Diễn giải' }, { key: 'cost_center', label: 'Bộ phận' },
                  { key: 'debit', label: 'Nợ', num: true, render: (l) => money(l.debit) },
                  { key: 'credit', label: 'Có', num: true, render: (l) => money(l.credit) },
                ]}
                foot={<tr><th colSpan={3}>Tổng</th><th className="num">{money(j.total_debit)}</th><th className="num">{money(j.total_credit)}</th></tr>}
              />
              <Toolbar><Button variant="pri" icon="upload" disabled={busy} onClick={() => run(() => P(journal, 'journal/post'), (r) => `Trạng thái: ${r.status.status}`)}>Đưa vào hàng đợi hạch toán</Button></Toolbar>
            </Card>
          )}
        </Async>
      )}

      {open && (
        <Async state={slips}>
          {(r) => (
            <>
              <Stats>
                <Stat label="Số phiếu" value={r.slips.length} />
                <Stat label="Tổng thu nhập" value={money(sumBy(r.slips, 'gross'))} />
                <Stat label="Tổng thuế TNCN" value={money(sumBy(r.slips, 'tax'))} />
                <Stat label="Tổng thực lĩnh" value={money(sumBy(r.slips, 'net'))} />
              </Stats>
              <Card>
                <Table
                  rows={r.slips}
                  rowClass={(s) => (s.negative ? 'danger' : '')}
                  columns={[
                    { key: 'name', label: 'Nhân viên', render: (s) => s.employee.name },
                    { key: 'salaryByDays', label: 'Lương theo công', num: true, render: (s) => money(s.salaryByDays) },
                    { key: 'overtimePay', label: 'Tăng ca', num: true, render: (s) => money(s.overtimePay) },
                    { key: 'commission', label: 'Hoa hồng', num: true, render: (s) => (s.commission ? <Button variant="ghost" onClick={() => setComm({ pid: open, eid: s.employee.id })}>{money(s.commission)}</Button> : money(0)) },
                    { key: 'gross', label: 'Tổng thu nhập', num: true, render: (s) => money(s.gross) },
                    { key: 'ins', label: 'BH (NLĐ)', num: true, render: (s) => money(s.insurance.employee.total) },
                    { key: 'tax', label: 'Thuế', num: true, render: (s) => money(s.tax) },
                    { key: 'cc', label: 'Chuyên cần', num: true, render: (s) => (s.attendanceBonus ? <span title={s.attendanceCut ? `Mức ${money(s.attendanceBonus)}, đã trừ ${money(s.attendanceCut)} do vi phạm` : undefined}>{money(s.attendancePaid || 0)}</span> : money(0)) },
                    { key: 'pa', label: 'Trừ tạm ứng', num: true, render: (s) => money((s.penalty || 0) + (s.advance || 0)) },
                    { key: 'net', label: 'Thực lĩnh', num: true, render: (s) => <b>{money(s.net)}</b> },
                    { key: 'warn', label: 'Cảnh báo', render: (s) => (s.warnings || []).map((w) => <Tag key={w} tone="warn">{w}</Tag>) },
                    { key: 'print', label: '', render: (s) => (<span className="inline"><a className="ghost" href={`/api/hr/payslips/${s.id}/print`} target="_blank" rel="noopener">In</a>{r.period.status === 'locked' && <a className="ghost" href={`/api/hr/payslips/${s.id}/pdf`} download>PDF</a>}</span>) },
                  ]}
                  empty="Kỳ này chưa có phiếu lương. Bấm Tính lương."
                />
                <Muted>{LEGAL.tax} {LEGAL.insurance} {LEGAL.overtime} {LEGAL.minWage}</Muted>
              </Card>
              {comm && (
                <Async state={cm}>
                  {(c) => (
                    <Card title={`Chi tiết hoa hồng tháng ${c.month}`} actions={<Button variant="ghost" onClick={() => setComm(null)}>Đóng</Button>}>
                      <Table
                        rows={c.lines}
                        rowKey={(l, i) => i}
                        columns={[
                          { key: 'type', label: 'Loại', render: (l) => (l.type === 'refund' ? <Tag tone="bad">Hoàn tiền</Tag> : 'Dịch vụ') },
                          { key: 'service', label: 'Dịch vụ' },
                          { key: 'receipt_code', label: 'Hóa đơn gốc', render: (l) => l.receipt_code || '(chưa có hóa đơn)' },
                          { key: 'amount', label: 'Giá trị', num: true, render: (l) => money(l.amount) },
                          { key: 'share', label: 'Tỷ lệ nhận', num: true, render: (l) => `${Math.round(l.share * 100)}%` },
                          { key: 'commission', label: 'Hoa hồng', num: true, render: (l) => money(l.commission) },
                        ]}
                      />
                    </Card>
                  )}
                </Async>
              )}
            </>
          )}
        </Async>
      )}
    </>
  );
}
