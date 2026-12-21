// Hoa hồng đối tác (KT-27): quy tắc hoa hồng, bảng đối soát theo kỳ, công nợ phải trả / phải thu. Kế toán và quản lý.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { money } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox, promptBox, toast } from '../ui/index.js';
import { useAll } from './pharmacy/common.jsx';

const ST = { draft: ['warn', 'Nháp'], confirmed: ['ok', 'Đã chốt'], paid: ['ok', 'Đã thanh toán'] };
const TY = { '*': 'Mọi loại', lab: 'Xét nghiệm', referral: 'Chuyển tuyến', insurance: 'Bảo hiểm' };
const KD = { percent: 'Phần trăm', fixed: 'Cố định/giao dịch', tiered: 'Bậc doanh số' };

export default function PhCommission() {
  const st = useAll(['/api/ph/commission/rules', '/api/ph/commission/statements', '/api/ph/commission/balances', '/api/ph/partners', '/api/ph/contracts']);
  return (
    <div data-page="ph_commission">
      <Async state={st}>
        {([rules, sts, bal, ps, cts]) => <Body rules={rules} sts={sts} bal={bal} ps={ps} cts={cts} reload={st.reload} />}
      </Async>
    </div>
  );
}

function Body({ rules, sts, bal, ps, cts, reload }) {
  const [detail, setDetail] = useState(null);
  const [kind, setKind] = useState('percent');
  const [create, creating] = useAction(async (f) => api('/api/ph/commission/statements', 'POST', f), {
    ok: (r) => `Đã lập ${r.code}: ${r.lines} giao dịch${r.skipped.length ? `, bỏ qua ${r.skipped.length}` : ''}`,
    after: reload,
  });
  const [addRule, addingRule] = useAction(async (f) => api('/api/ph/commission/rules', 'POST', f), { ok: 'Đã thêm quy tắc', after: reload });
  const [act, busy] = useAction(async (fn) => fn(), { after: reload });
  const [view] = useAction(async (id) => api('/api/ph/commission/statements/' + id), { after: setDetail });

  const makeStatement = (e) => { e.preventDefault(); const f = formData(e.currentTarget); f.partner_id = Number(f.partner_id); create(f); };
  const makeRule = async (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    f.contract_id = Number(f.contract_id);
    if (f.kind === 'tiered') {
      try { f.tiers = JSON.parse(f.tiers || '[]'); } catch { toast('Bậc doanh số phải là JSON hợp lệ, ví dụ [{"from":0,"rate":5}]', true); return; }
    } else delete f.tiers;
    await addRule(f);
  };
  const post = (s, path, body = {}) => act(() => api(`/api/ph/commission/statements/${s.id}/${path}`, 'POST', body));
  const ack = async (s) => {
    const n = await promptBox('Tên người đại diện đối tác xác nhận:', { required: true });
    if (n) post(s, 'partner-ack', { name: n });
  };
  const discard = async (s) => {
    if (await confirmBox(`Hủy bảng đối soát nháp ${s.code}?`, { danger: true, okText: 'Hủy nháp' })) post(s, 'discard');
  };

  return (
    <>
      <Stats>
        <Stat label="Phải trả đối tác" value={money(bal.payable)} />
        <Stat label="Phải thu từ đối tác" value={money(bal.receivable)} />
      </Stats>

      <form className="card" onSubmit={makeStatement}>
        <h3>Lập bảng đối soát</h3>
        <FormGrid>
          <Field label="Đối tác"><Select name="partner_id" options={ps.map((p) => [p.id, p.name])} /></Field>
          <Field label="Từ ngày"><input name="from" type="date" required /></Field>
          <Field label="Đến ngày"><input name="to" type="date" required /></Field>
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="percent" busy={creating}>Lập bảng</Button></Toolbar>
      </form>

      {detail && (
        <Card title={`${detail.code} · ${detail.partner_name}`} actions={<Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={() => setDetail(null)} />}>
          <Table rows={detail.lines} rowKey={(l, i) => l.id ?? i} empty="Bảng chưa có giao dịch" columns={[
            { key: 'txn_date', label: 'Ngày' },
            { key: 'service_type', label: 'Loại', render: (l) => TY[l.service_type] || 'Điều chỉnh' },
            { key: 'base_amount', label: 'Cơ sở tính', num: true, render: (l) => money(l.base_amount) },
            { key: 'direction', label: 'Chiều', render: (l) => (l.direction === 'pay' ? 'Trả' : 'Thu') },
            { key: 'amount', label: 'Hoa hồng', num: true, render: (l) => money(l.amount) },
            { key: 'note', label: 'Ghi chú' },
          ]} />
          <a href={`/api/ph/commission/statements/${detail.id}/export`} download><button type="button"><Icon name="download" size={16} /> Xuất Excel (CSV)</button></a>
        </Card>
      )}

      <Card title="Bảng đối soát">
        <Table rows={sts} empty={<Empty text="Chưa có bảng đối soát" icon="percent" />} columns={[
          { key: 'code', label: 'Mã' },
          { key: 'partner_name', label: 'Đối tác' },
          { key: 'period', label: 'Kỳ', render: (s) => `${s.period_from} → ${s.period_to}` },
          { key: 'total_pay', label: 'Phòng khám trả', num: true, render: (s) => money(s.total_pay) },
          { key: 'total_receive', label: 'Đối tác trả', num: true, render: (s) => money(s.total_receive) },
          { key: 'net', label: 'Ròng', num: true, render: (s) => money(s.net) },
          { key: 'status', label: 'Trạng thái', render: (s) => <Tag tone={ST[s.status]?.[0]}>{ST[s.status]?.[1] || s.status}</Tag> },
          { key: 'act', label: '', className: 'actions', render: (s) => (
            <>
              <Button variant="ghost" iconOnly icon="eye" title="Chi tiết" onClick={() => view(s.id)} />
              {s.status === 'draft' && (
                <>
                  <Button variant="ghost" disabled={busy} onClick={() => ack(s)}>Đối tác xác nhận{s.partner_ack ? ' ✓' : ''}</Button>
                  <Button disabled={busy} onClick={() => post(s, 'confirm')}>Chốt</Button>
                  <Button variant="ghost" className="danger" disabled={busy} onClick={() => discard(s)}>Hủy nháp</Button>
                </>
              )}
              {s.status === 'confirmed' && <Button disabled={busy} onClick={() => post(s, 'pay', { method: 'bank' })}>Đã thanh toán</Button>}
            </>
          ) },
        ]} />
      </Card>

      <form className="card" onSubmit={makeRule}>
        <h3>Thêm quy tắc hoa hồng</h3>
        <FormGrid>
          <Field label="Hợp đồng"><Select name="contract_id" options={cts.filter((c) => c.status === 'active').map((c) => [c.id, `${c.contract_no} · ${c.partner_name}`])} /></Field>
          <Field label="Loại dịch vụ"><Select name="service_type" options={TY} /></Field>
          <Field label="Cách tính"><Select name="kind" options={KD} value={kind} onChange={(e) => setKind(e.target.value)} /></Field>
          <Field label="Giá trị (% hoặc ₫)"><input name="value" type="number" step="any" min="0" defaultValue={0} /></Field>
          <Field label='Bậc (JSON: [{"from":0,"rate":5}])'><input name="tiers" disabled={kind !== 'tiered'} /></Field>
          <Field label="Chiều thu"><Select name="direction" options={{ pay: 'Phòng khám trả đối tác', receive: 'Đối tác trả phòng khám' }} /></Field>
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="plus" busy={addingRule}>Thêm quy tắc</Button></Toolbar>
      </form>

      <Card title="Quy tắc">
        <Table rows={rules} empty={<Empty text="Chưa có quy tắc (hợp đồng có tỷ lệ hoa hồng sẽ dùng làm mặc định)" icon="percent" />} columns={[
          { key: 'contract_no', label: 'Hợp đồng' },
          { key: 'service_type', label: 'Loại', render: (r) => TY[r.service_type] },
          { key: 'kind', label: 'Cách tính', render: (r) => KD[r.kind] },
          { key: 'value', label: 'Giá trị', num: true, render: (r) => (r.kind === 'tiered' ? r.tiers.map((t) => `≥${t.from}: ${t.rate}%`).join(', ') : r.kind === 'fixed' ? money(r.value) : r.value + '%') },
          { key: 'direction', label: 'Chiều', render: (r) => (r.direction === 'pay' ? 'Phòng khám trả' : 'Đối tác trả') },
          { key: 'act', label: '', render: (r) => (r.active
            ? <Button variant="ghost" disabled={busy} onClick={() => act(() => api(`/api/ph/commission/rules/${r.id}/deactivate`, 'POST', {}))}>Ngừng áp dụng</Button>
            : <Tag>Đã ngừng</Tag>) },
        ]} />
      </Card>
    </>
  );
}
