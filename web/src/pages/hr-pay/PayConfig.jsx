// Tab "Thành phần & hoa hồng": thành phần lương, gán cho nhân viên, quy tắc hoa hồng.
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Muted, Select, Table, confirmBox } from '../../ui/index.js';
import { useDo } from './common.jsx';

const RULE_TYPES = { percent: 'Phần trăm', fixed: 'Cố định / dịch vụ', tiered: 'Lũy tiến' };
const ROLE_LABEL = { orderer: 'Người chỉ định', performer: 'Người thực hiện' };
const STAFF_ROLES = { technician: 'Kỹ thuật viên', doctor: 'Bác sĩ', nurse: 'Điều dưỡng' };
const CATS = { exam: 'Khám', lab: 'Xét nghiệm', imaging: 'Chẩn đoán hình ảnh', procedure: 'Thủ thuật', package: 'Gói khám' };
// Loại thành phần lương (máy chủ: modules/hr/pay.js COMPONENT_KINDS)
const KIND_LABEL = { earning: 'Cộng thêm', deduction: 'Khấu trừ (sau thuế)', attendance_bonus: 'Thưởng chuyên cần (giảm khi vi phạm)' };

export default function PayConfig() {
  const comps = useApi('/api/hr/pay-components');
  const rules = useApi('/api/hr/commission-rules');
  const emps = useApi('/api/hr/employees');
  const [run, busy] = useDo(() => { comps.reload(); rules.reload(); });

  const addComp = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    if (!b.tax_exempt_max) delete b.tax_exempt_max;
    if (await run(() => api('/api/hr/pay-components', 'POST', b), 'Đã thêm')) f.reset();
  };
  const assign = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f), id = b.eid;
    delete b.eid;
    b.component_id = Number(b.component_id);
    if (await run(() => api(`/api/hr/employees/${id}/components`, 'POST', b), 'Đã gán')) f.reset();
  };
  const addRule = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f), v = Number(b.value);
    const o = { name: b.name, category: b.category || null, type: b.type, role: b.role || 'orderer', staff_role: b.staff_role || null,
      service_code: b.service_code?.trim() || undefined, min_total: b.min_total ? Number(b.min_total) : null };
    if (b.type === 'percent') o.rate = v;
    else if (b.type === 'fixed') o.fixed_amount = v;
    else o.tiers = String(b.tiers || '').split(',').filter(Boolean).map((x) => { const [from, rate] = x.split(':'); return { from: Number(from), rate: Number(rate) }; });
    if (await run(() => api('/api/hr/commission-rules', 'POST', o), 'Đã thêm quy tắc')) f.reset();
  };
  const stopRule = async (r) => {
    if (await confirmBox(`Ngừng quy tắc "${r.name || r.id}"?`, { danger: true, okText: 'Ngừng' })) run(() => api('/api/hr/commission-rules/' + r.id, 'DELETE'));
  };

  return (
    <>
      <Card title="Thành phần lương">
        <Muted>Thêm phụ cấp hoặc khấu trừ mới không cần sửa mã. Gán cho từng nhân viên theo ngày hiệu lực.</Muted>
        <Async state={comps}>
          {(list) => (
            <>
              <Table
                rows={list}
                empty="Chưa có thành phần"
                columns={[
                  { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' },
                  { key: 'kind', label: 'Loại', render: (c) => KIND_LABEL[c.kind] || c.kind },
                  { key: 'taxable', label: 'Chịu thuế', render: (c) => (c.taxable ? 'Có' : 'Không') },
                ]}
              />
              <form onSubmit={addComp} id="comp-form">
                <FormGrid>
                  <Field label="Tên"><input name="name" required /></Field>
                  <Field label="Loại" hint="Thưởng chuyên cần: chỉ khoản này bị giảm khi vi phạm (đi trễ...)"><Select name="kind" options={Object.entries(KIND_LABEL)} /></Field>
                  <Field label="Miễn thuế tối đa (VND)"><input name="tax_exempt_max" type="number" /></Field>
                  <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm thành phần</Button></div>
                </FormGrid>
              </form>
              <form onSubmit={assign} id="assign-form">
                <FormGrid>
                  <Field label="Nhân viên">
                    <Select name="eid" options={(emps.data || []).map((e) => [e.id, e.full_name])} />
                  </Field>
                  <Field label="Thành phần"><Select name="component_id" options={list.filter((c) => c.active).map((c) => [c.id, c.name])} /></Field>
                  <Field label="Số tiền/tháng"><input name="amount" type="number" required /></Field>
                  <Field label="Hiệu lực từ"><input name="from_date" type="date" required /></Field>
                  <div><Button variant="pri" type="submit" icon="check" busy={busy}>Gán</Button></div>
                </FormGrid>
              </form>
            </>
          )}
        </Async>
      </Card>

      <Card title="Quy tắc hoa hồng">
        <Async state={rules}>
          {(list) => (
            <Table
              rows={list}
              empty="Chưa có quy tắc hoa hồng"
              columns={[
                { key: 'name', label: 'Tên', render: (r) => r.name || '' },
                { key: 'role', label: 'Người nhận', render: (r) => `${ROLE_LABEL[r.role] || r.role}${r.staff_role ? ' · ' + (STAFF_ROLES[r.staff_role] || r.staff_role) : ''}` },
                { key: 'category', label: 'Áp dụng cho', render: (r) => (r.service_id ? `${r.service_code} ${r.service_name}` : CATS[r.category] || r.category || 'Tất cả') },
                { key: 'type', label: 'Loại', render: (r) => RULE_TYPES[r.type] || r.type },
                { key: 'min_total', label: 'Ngưỡng', num: true, render: (r) => (r.min_total ? 'từ ' + money(r.min_total) : '') },
                {
                  key: 'level', label: 'Mức',
                  render: (r) => (r.type === 'fixed' ? money(r.fixed_amount) : r.type === 'tiered' ? r.tiers.map((t) => `từ ${money(t.from)}: ${t.rate * 100}%`).join('; ') : `${r.rate * 100}%`),
                },
                { key: 'act', label: '', render: (r) => <Button variant="ghost" iconOnly icon="trash" title="Ngừng quy tắc" onClick={() => stopRule(r)} /> },
              ]}
            />
          )}
        </Async>
        <form onSubmit={addRule} id="rule-form">
          <FormGrid>
            <Field label="Tên"><input name="name" /></Field>
            <Field label="Người nhận" hint="Người thực hiện = người nhập kết quả (vd. KTV xét nghiệm, chụp chiếu)"><Select name="role" options={Object.entries(ROLE_LABEL)} /></Field>
            <Field label="Chỉ cho vai trò"><Select name="staff_role" placeholder="Mọi người" options={Object.entries(STAFF_ROLES)} /></Field>
            <Field label="Áp dụng cho nhóm"><Select name="category" placeholder="Tất cả" options={Object.entries(CATS)} /></Field>
            <Field label="Hoặc một dịch vụ / gói (mã)" hint="Quy tắc riêng thay quy tắc nhóm và quy tắc chung"><input name="service_code" placeholder="vd. GK01" /></Field>
            <Field label="Loại"><Select name="type" options={RULE_TYPES} /></Field>
            <Field label="Tỉ lệ (0-1) hoặc số tiền cố định"><input name="value" type="number" step="any" required /></Field>
            <Field label="Bậc lũy tiến (từ:tỉ lệ, cách nhau dấu phẩy)"><input name="tiers" placeholder="0:0.05,3000000:0.1" /></Field>
            <Field label="Ngưỡng tối thiểu trong kỳ (đ)" hint="Tổng giá trị chưa đạt thì không có hoa hồng"><input name="min_total" type="number" min="0" placeholder="vd. 20000000" /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm quy tắc</Button></div>
          </FormGrid>
        </form>
        <Muted>Hoa hồng cộng vào phiếu lương của kỳ. Nhân viên xem số tạm tính ở Cổng nhân viên. Chia hoa hồng nhiều người cho một dịch vụ: dùng API /api/hr/commission-splits (tổng 100%). Hoàn tiền trong kỳ tự trừ ngược.</Muted>
      </Card>
    </>
  );
}
