// Hợp đồng khám sức khỏe công ty và hợp đồng bảo hiểm tư nhân của bệnh nhân (thẻ con của trang Hóa đơn điện tử).
import { useState } from 'react';
import { formData } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../../ui/index.js';
import { DlButton, FIN, fin } from './common.jsx';

const clean = (b) => { const o = { ...b }; for (const k in o) if (o[k] === '' || o[k] == null) delete o[k]; return o; };

// Tìm bệnh nhân qua danh sách lượt khám (GET /visits?date=all&q=...)
function PatientPicker({ onPick, children }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [find, finding] = useAction(async () => {
    const r = await fin(`/visits?date=all&q=${encodeURIComponent(q)}`);
    setList([...new Map(r.map((v) => [v.patient_id, v.patient_name]))]);
  });
  return (
    <Toolbar>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm bệnh nhân (tên/mã)" aria-label="Tìm bệnh nhân"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
      <Button variant="ghost" icon="search" onClick={find} busy={finding}>Tìm</Button>
      <Select aria-label="Bệnh nhân" placeholder="-- Chọn bệnh nhân --" options={list.map(([id, n]) => [id, n])} onChange={(e) => onPick(Number(e.target.value) || null)} />
      {children}
    </Toolbar>
  );
}

export function ContractsTab({ canFix }) {
  const st = useApi(FIN + '/contracts');
  const [sel, setSel] = useState(null);
  const [create, creating] = useAction(async (b) => fin('/contracts', 'POST', b), { ok: 'Đã tạo hợp đồng', after: st.reload });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await create(clean(formData(f)))) f.reset();
  };
  return (
    <>
      {canFix && (
        <form className="card" onSubmit={submit}>
          <h3>Hợp đồng khám sức khỏe mới</h3>
          <FormGrid>
            <Field label="Mã hợp đồng"><input name="code" required /></Field>
            <Field label="Công ty"><input name="company_name" required /></Field>
            <Field label="Mã số thuế"><input name="tax_code" /></Field>
            <Field label="Địa chỉ"><input name="address" /></Field>
            <Field label="Số người theo hợp đồng"><input type="number" name="max_heads" min="0" /></Field>
            <Field label="Đơn giá/người (₫)"><input type="number" name="price_per_head" min="0" /></Field>
            <Field label="Hiệu lực từ"><input type="date" name="valid_from" /></Field>
            <Field label="Đến"><input type="date" name="valid_to" /></Field>
          </FormGrid>
          <Toolbar><Button variant="pri" type="submit" icon="save" busy={creating}>Tạo hợp đồng</Button></Toolbar>
        </form>
      )}
      <Card title="Hợp đồng công ty">
        <Async state={st}>{(list) => (
          <Table rows={list} empty="Chưa có hợp đồng" emptyIcon="briefcase" columns={[
            { key: 'code', label: 'Mã' }, { key: 'company_name', label: 'Công ty' },
            { key: 'members', label: 'Danh sách', num: true, render: (k) => `${k.members}${k.max_heads ? '/' + k.max_heads : ''}` },
            { key: 'examined', label: 'Đã khám', num: true },
            { key: 'billed_total', label: 'Đã ghi nhận', num: true, render: (k) => money(k.billed_total) },
            { key: 'uninvoiced', label: 'Chưa xuất HĐ', num: true, render: (k) => money(k.uninvoiced) },
            { key: 'status', label: 'Trạng thái', render: (k) => <Tag tone={k.status === 'active' ? 'ok' : 'bad'}>{k.status === 'active' ? 'Đang hiệu lực' : 'Đã đóng'}</Tag> },
            { key: 'act', label: '', render: (k) => <Button icon="eye" onClick={() => setSel(k.id)}>Chi tiết</Button> },
          ]} />
        )}</Async>
      </Card>
      {sel && <ContractView key={sel} id={sel} canFix={canFix} reloadList={st.reload} />}
    </>
  );
}

function ContractView({ id, canFix, reloadList }) {
  const st = useApi(`${FIN}/contracts/${id}/summary`);
  const [pick, setPick] = useState(null);
  const after = () => { st.reload(); reloadList(); };
  const [add, adding] = useAction(async () => {
    if (!pick) { toast('Chọn bệnh nhân', true); return undefined; }
    return fin(`/contracts/${id}/members`, 'POST', { patient_ids: [pick] });
  }, { after });
  const [invoice, invoicing] = useAction(async () => fin(`/contracts/${id}/invoice`, 'POST', {}), { ok: (r) => `Đã xuất hóa đơn số ${r.number}`, after });
  const [toggle] = useAction(async (status) => fin('/contracts/' + id, 'PUT', { status }), { after });
  return (
    <Async state={st}>{({ contract: k, members }) => (
      <Card title={`${k.company_name} · ${k.code}`}>
        <Stats>
          <Stat label="Người trong danh sách" value={`${k.members}${k.max_heads ? '/' + k.max_heads : ''}`} />
          <Stat label="Đã khám" value={k.examined} />
          <Stat label="Giá trị dự kiến" value={money(k.expected_total)} />
          <Stat label="Thực tế ghi nhận" value={money(k.billed_total)} />
        </Stats>
        <PatientPicker onPick={setPick}><Button icon="user-plus" onClick={add} busy={adding}>Thêm vào danh sách</Button></PatientPicker>
        <Table rows={members} rowKey="code" empty="Chưa có người lao động trong danh sách" emptyIcon="users" columns={[
          { key: 'code', label: 'Mã' }, { key: 'full_name', label: 'Người lao động' }, { key: 'visits', label: 'Số lượt khám', num: true },
        ]} />
        <Toolbar>
          {canFix && (
            <>
              <DlButton url={`${FIN}/contracts/${k.id}/statement?format=csv`} name={`bang-ke-${k.code}.csv`}>Bảng kê (CSV)</DlButton>
              <Button variant="pri" icon="invoice" onClick={invoice} busy={invoicing} disabled={!k.uninvoiced}>Xuất hóa đơn cho công ty ({money(k.uninvoiced)})</Button>
              <Button variant="ghost" onClick={() => toggle(k.status === 'active' ? 'closed' : 'active')}>{k.status === 'active' ? 'Đóng hợp đồng' : 'Mở lại'}</Button>
            </>
          )}
        </Toolbar>
        <p className="muted">Gắn lượt khám vào hợp đồng ở màn hình Thu ngân: phần người bệnh trả sẽ do công ty chi trả, người lao động không phải thanh toán tại quầy.</p>
      </Card>
    )}</Async>
  );
}

export function PoliciesTab({ canFix }) {
  const [pid, setPid] = useState(null);
  return (
    <Card title="Hợp đồng bảo hiểm tư nhân của bệnh nhân" icon="shield">
      <PatientPicker onPick={setPid} />
      {pid && <Policies key={pid} pid={pid} canFix={canFix} />}
    </Card>
  );
}

function Policies({ pid, canFix }) {
  const st = useApi(`${FIN}/policies?patient_id=${pid}`);
  const [create, saving] = useAction(async (b) => fin('/policies', 'POST', { ...b, patient_id: pid }), { ok: 'Đã thêm', after: st.reload });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await create(clean(formData(f)))) f.reset();
  };
  return (
    <>
      <Async state={st}>{(list) => (
        list.length
          ? (
            <Table rows={list} columns={[
              { key: 'insurer_name', label: 'Hãng' }, { key: 'policy_no', label: 'Số hợp đồng/thẻ' },
              { key: 'v', label: 'Hiệu lực', render: (p) => `${p.valid_from || '...'} → ${p.valid_to || '...'}` },
              { key: 'limit_total', label: 'Hạn mức', num: true, render: (p) => money(p.limit_total) },
              { key: 'remaining', label: 'Còn lại', num: true, render: (p) => money(p.remaining) },
              { key: 'copay_pct', label: 'Đồng chi trả', num: true, render: (p) => Math.round(p.copay_pct * 100) + '%' },
              { key: 'act', label: '', render: (p) => (canFix ? <DlButton url={`${FIN}/policies/${p.id}/claim?format=csv`} name={`bang-ke-bh-${p.id}.csv`}>Bảng kê CSV</DlButton> : null) },
            ]} />
          )
          : <Empty text="Bệnh nhân chưa có hợp đồng bảo hiểm tư nhân" icon="shield" />
      )}</Async>
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Hãng bảo hiểm"><input name="insurer_name" required /></Field>
          <Field label="Số hợp đồng/thẻ"><input name="policy_no" required /></Field>
          <Field label="Hạn mức (₫)"><input type="number" name="limit_total" min="1" required /></Field>
          <Field label="Đồng chi trả của người bệnh (0..1)"><input type="number" name="copay_pct" min="0" max="1" step="0.05" defaultValue="0" /></Field>
          <Field label="Hiệu lực từ"><input type="date" name="valid_from" /></Field>
          <Field label="Đến"><input type="date" name="valid_to" /></Field>
        </FormGrid>
        <Toolbar><Button variant="pri" type="submit" icon="plus" busy={saving}>Thêm hợp đồng bảo hiểm</Button></Toolbar>
      </form>
      <p className="muted">Dùng khi thu ngân: chọn hợp đồng ở màn hình Thu ngân; phần vượt hạn mức quyền lợi tự chuyển cho người bệnh. Chưa kết nối cổng hãng bảo hiểm.</p>
    </>
  );
}
