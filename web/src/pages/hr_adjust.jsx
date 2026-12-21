// Thưởng/Chuyên cần/Ứng: lập khoản thưởng hoặc trừ thưởng chuyên cần, duyệt (người duyệt khác người lập), thu hồi,
// quy tắc trừ thưởng chuyên cần khi đi trễ, duyệt và chi tạm ứng. Không có "phạt tiền" (BLLĐ 2019 Điều 127).
// Tham số trang: #hr_adjust?month=YYYY-MM
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { money, thisMonth } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Muted, Select, Stat, Stats, Table, Toolbar, confirmBox, promptBox } from '../ui/index.js';
import { REQ_STATUS, StatusTag, sumBy, useDo } from './hr-pay/common.jsx';

const KIND = { bonus: 'Thưởng', attendance_cut: 'Trừ thưởng chuyên cần', penalty: 'Phạt (dữ liệu cũ)', advance: 'Trừ tạm ứng' };
const RULE_NOTE = 'Không phạt tiền, không cắt lương (Bộ luật Lao động 2019, Điều 127). Vi phạm như đi trễ chỉ làm giảm thưởng chuyên cần theo quy chế thưởng đã công bố, tối đa bằng mức thưởng chuyên cần của tháng; không trừ vào lương cơ bản, phụ cấp hay tiền lương đóng BHXH. Nhân viên chưa có thưởng chuyên cần (thành phần lương loại "Thưởng chuyên cần") thì không trừ được.';

export default function HrAdjust({ params = {} }) {
  const { can } = useSession();
  const canPay = can('hr.salary.view'), canApprove = can('hr.adjust.approve');
  const [month, setMonth] = useState(/^\d{4}-\d{2}$/.test(params.month || '') ? params.month : thisMonth());
  const adj = useApi(canPay ? '/api/hr/adjustments?month=' + month : null);
  const adv = useApi(canPay ? '/api/hr/advances' : null);
  const rules = useApi(canPay ? '/api/hr/attendance-cut-rules' : null);
  const emps = useApi(canPay ? '/api/hr/employees' : null);
  const [run, busy] = useDo(() => { adj.reload(); adv.reload(); rules.reload(); });
  if (!canPay) return <Empty text="Bạn không có quyền xem và tính lương" icon="lock" />;

  const create = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    if (await run(() => api('/api/hr/adjustments', 'POST', b), 'Đã lập khoản (chờ duyệt)')) f.reset();
  };
  const decide = async (a, approve) => {
    let note = '';
    if (!approve) { note = await promptBox('Lý do từ chối:', { required: true }); if (!note) return; }
    run(() => api(`/api/hr/adjustments/${a.id}/decide`, 'POST', { approve, note }), approve ? 'Đã duyệt' : 'Đã từ chối');
  };
  const revoke = async (a) => {
    const reason = await promptBox('Lý do thu hồi:', { required: true });
    if (reason) run(() => api(`/api/hr/adjustments/${a.id}/revoke`, 'POST', { reason }), 'Đã thu hồi');
  };
  const addRule = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    if (b.to_min == null) delete b.to_min;
    if (await run(() => api('/api/hr/attendance-cut-rules', 'POST', b), 'Đã thêm quy tắc')) f.reset();
  };
  const delRule = async (r) => {
    if (await confirmBox('Xóa quy tắc trừ thưởng chuyên cần này?', { danger: true, okText: 'Xóa' })) run(() => api('/api/hr/attendance-cut-rules/' + r.id, 'DELETE'), 'Đã xóa');
  };

  const pending = (adj.data || []).filter((a) => a.status === 'pending').length + (adv.data || []).filter((a) => a.status === 'pending').length;
  const bonus = sumBy((adj.data || []).filter((a) => a.kind === 'bonus' && a.status === 'approved'), 'amount');
  const cuts = sumBy((adj.data || []).filter((a) => a.kind === 'attendance_cut' && a.status === 'approved'), 'amount');
  const owed = (adv.data || []).filter((a) => a.status === 'paid').reduce((s, a) => s + a.amount - a.repaid, 0);

  return (
    <>
      <Toolbar><Field label="Tháng"><input type="month" id="adj-month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field></Toolbar>
      <Stats>
        <Stat label="Khoản chờ duyệt" value={pending} />
        <Stat label="Thưởng đã duyệt tháng này" value={money(bonus)} />
        <Stat label="Trừ chuyên cần đã duyệt" value={money(cuts)} />
        <Stat label="Dư nợ tạm ứng" value={money(owed)} />
      </Stats>

      <Card title="Lập khoản thưởng / trừ thưởng chuyên cần">
        <form onSubmit={create} id="adj-form" key={month}>
          <FormGrid>
            <Field label="Nhân viên"><Select name="employee_id" options={(emps.data || []).map((e) => [e.id, `${e.full_name} (${e.code})`])} /></Field>
            <Field label="Loại"><Select name="kind" options={[['bonus', 'Thưởng'], ['attendance_cut', 'Trừ thưởng chuyên cần']]} /></Field>
            <Field label="Tháng áp dụng"><input name="month" defaultValue={month} pattern="\d{4}-\d{2}" required /></Field>
            <Field label="Số tiền (VND)"><input name="amount" type="number" min="0" required /></Field>
            <Field label="Lý do"><input name="reason" required /></Field>
          </FormGrid>
          <Button variant="pri" type="submit" icon="plus" busy={busy}>Lập khoản (chờ duyệt)</Button>
        </form>
        <Muted>{RULE_NOTE}</Muted>
      </Card>

      <Card title={`Thưởng, trừ chuyên cần tháng ${month}`}>
        <Async state={adj}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có khoản nào"
              emptyIcon="wallet"
              columns={[
                { key: 'full_name', label: 'Nhân viên' },
                { key: 'kind', label: 'Loại', render: (a) => KIND[a.kind] || a.kind },
                { key: 'amount', label: 'Số tiền', num: true, render: (a) => money(a.amount) },
                { key: 'reason', label: 'Lý do' },
                { key: 'status', label: 'Trạng thái', render: (a) => <StatusTag status={a.status} map={REQ_STATUS} /> },
                {
                  key: 'act', label: '',
                  render: (a) => (
                    <div className="toolbar">
                      {a.status === 'pending' && canApprove && <Button variant="pri" icon="check" disabled={busy} data-act="adj-ok" onClick={() => decide(a, true)}>Duyệt</Button>}
                      {a.status === 'pending' && canApprove && <Button variant="ghost" disabled={busy} onClick={() => decide(a, false)}>Từ chối</Button>}
                      {['pending', 'approved'].includes(a.status) && <Button variant="danger" disabled={busy} onClick={() => revoke(a)}>Thu hồi</Button>}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Async>
      </Card>

      <Card title="Tạm ứng lương" icon="banknote">
        <Async state={adv}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có yêu cầu tạm ứng"
              emptyIcon="banknote"
              columns={[
                { key: 'full_name', label: 'Nhân viên' },
                { key: 'amount', label: 'Số tiền', num: true, render: (a) => money(a.amount) },
                { key: 'installments', label: 'Số kỳ trừ', num: true },
                { key: 'repaid', label: 'Đã trừ', num: true, render: (a) => money(a.repaid) },
                { key: 'reason', label: 'Lý do', render: (a) => a.reason || '' },
                { key: 'status', label: 'Trạng thái', render: (a) => <StatusTag status={a.status} map={REQ_STATUS} /> },
                {
                  key: 'act', label: '',
                  render: (a) => (
                    <div className="toolbar">
                      {a.status === 'pending' && canApprove && <Button variant="pri" disabled={busy} data-act="adv-ok" onClick={() => run(() => api(`/api/hr/advances/${a.id}/decide`, 'POST', { approve: true }), 'Đã duyệt')}>Duyệt</Button>}
                      {a.status === 'pending' && canApprove && <Button variant="ghost" disabled={busy} onClick={() => run(() => api(`/api/hr/advances/${a.id}/decide`, 'POST', { approve: false }), 'Đã từ chối')}>Từ chối</Button>}
                      {a.status === 'approved' && canApprove && <Button variant="pri" icon="banknote" disabled={busy} data-act="adv-pay" onClick={() => run(() => api(`/api/hr/advances/${a.id}/pay`, 'POST', {}), 'Đã chi tiền')}>Chi tiền</Button>}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Async>
        <Muted>Hạn mức mặc định 50% lương cơ bản. Kỳ lương tự trừ theo số kỳ; khi nhân viên nghỉ việc, lương cuối trừ hết số nợ còn lại.</Muted>
      </Card>

      <Card title="Quy tắc trừ thưởng chuyên cần khi đi trễ (theo phút trễ mỗi lần)" icon="clock">
        <Async state={rules}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Chưa có quy tắc: không tự trừ thưởng chuyên cần"
              emptyIcon="clock"
              columns={[
                { key: 'from_min', label: 'Từ phút', num: true },
                { key: 'to_min', label: 'Đến phút', num: true, render: (r) => r.to_min ?? '∞' },
                { key: 'amount', label: 'Mức trừ mỗi lần', num: true, render: (r) => money(r.amount) },
                { key: 'act', label: '', render: (r) => <Button variant="ghost" iconOnly icon="trash" title="Xóa quy tắc" onClick={() => delRule(r)} /> },
              ]}
            />
          )}
        </Async>
        <form onSubmit={addRule} id="rule-form">
          <FormGrid>
            <Field label="Từ phút"><input name="from_min" type="number" required /></Field>
            <Field label="Đến phút (trống = không giới hạn)"><input name="to_min" type="number" /></Field>
            <Field label="Mức trừ thưởng chuyên cần (VND)"><input name="amount" type="number" required /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm quy tắc</Button></div>
          </FormGrid>
        </form>
        <Muted>{RULE_NOTE} Quy chế thưởng do đơn vị quyết định và công bố công khai tại nơi làm việc (Điều 104). Khoản trừ tạm ứng chỉ áp dụng sau khi có duyệt.</Muted>
      </Card>
    </>
  );
}
