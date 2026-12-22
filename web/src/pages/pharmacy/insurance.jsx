// Các thẻ của trang Bảo hiểm (ph_insurance): tính bảo hiểm, hồ sơ thanh toán, gói bảo hiểm.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, promptBox } from '../../ui/index.js';
import { useAll } from './common.jsx';

const ST = { draft: ['', 'Nháp'], sent: ['warn', 'Đã gửi'], approved: ['ok', 'Đã duyệt'], rejected: ['bad', 'Từ chối'], paid: ['ok', 'Đã thanh toán'] };

// ---------- Tính bảo hiểm
export function CalcTab() {
  const [res, setRes] = useState(null); // { c, f }
  const [calc, calcBusy] = useAction(async (f) => ({ c: await api('/api/ph/insurance/calc', 'POST', f), f }), { after: setRes });
  const [save, saving] = useAction(async () => api('/api/ph/insurance/lines', 'POST', res.f), { ok: 'Đã ghi nhận' });
  const submit = (e) => { e.preventDefault(); calc(formData(e.currentTarget)); };
  const c = res?.c;
  return (
    <>
      <form className="card" onSubmit={submit}>
        <h3>Tách phần bảo hiểm chi trả và phần tự trả</h3>
        <FormGrid>
          <Field label="Mã lượt khám (visit_id)"><input name="visit_id" type="number" required /></Field>
          <Field label="Mã hợp đồng bảo hiểm của bệnh nhân"><input name="policy_id" type="number" required /></Field>
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="percent" busy={calcBusy}>Tính</Button></Toolbar>
      </form>
      {c && (
        <Card title={`${c.plan_name} · BH chi trả ${c.insurer_pct}%`}>
          <Table rows={c.lines} rowKey={(l, i) => i} columns={[
            { key: 'name', label: 'Khoản', render: (l) => <>{l.name} {!l.covered && <Tag>Ngoài danh mục</Tag>}</> },
            { key: 'amount', label: 'Chi phí', num: true, render: (l) => money(l.amount) },
            { key: 'insurer', label: 'BH chi trả', num: true, render: (l) => money(l.insurer) },
            { key: 'patient', label: 'Bệnh nhân trả', num: true, render: (l) => money(l.patient) },
          ]} foot={(
            <tr>
              <td><b>Tổng</b></td>
              <td className="num"><b>{money(c.total)}</b></td>
              <td className="num"><b>{money(c.insurer_amount)}</b></td>
              <td className="num"><b>{money(c.patient_amount)}</b></td>
            </tr>
          )} />
          <p className="muted">Hạn mức {c.limit.limit ? money(c.limit.limit) + ', đã dùng ' + money(c.limit.used) + (c.limit.capped ? ' (đã chạm hạn mức)' : '') : 'không giới hạn'}</p>
          <Button variant="pri" icon="save" busy={saving} onClick={() => save()}>Ghi nhận vào hồ sơ bảo hiểm</Button>
        </Card>
      )}
    </>
  );
}

// ---------- Hồ sơ thanh toán
export function ClaimsTab() {
  const st = useAll(['/api/ph/insurance/claims', '/api/ph/insurance/receivable', '/api/ph/partners']);
  return <Async state={st}>{([claims, rv, ps]) => <ClaimsBody claims={claims} rv={rv} ins={ps.filter((p) => p.types.includes('insurance'))} reload={st.reload} />}</Async>;
}

function ClaimsBody({ claims, rv, ins, reload }) {
  const [create, creating] = useAction(async (f) => api('/api/ph/insurance/claims', 'POST', f), { ok: (r) => 'Đã lập ' + r.code, after: reload });
  const [act, busy] = useAction(async (fn) => fn(), { after: reload });
  const submit = (e) => { e.preventDefault(); const f = formData(e.currentTarget); f.partner_id = Number(f.partner_id); create(f); };
  const post = (c, path, body = {}) => act(() => api(`/api/ph/insurance/claims/${c.id}/${path}`, 'POST', body));
  const reject = async (c) => {
    const reason = await promptBox('Lý do bị từ chối:', { required: true });
    if (!reason) return;
    post(c, 'decide', { decision: 'rejected', reason });
  };
  return (
    <>
      <Stats>
        <Stat label="Phải thu bảo hiểm" value={money(rv.receivable)} />
        <Stat label="Chưa vào hồ sơ" value={money(rv.unclaimed)} />
      </Stats>
      <form className="card" onSubmit={submit}>
        <h3>Lập hồ sơ theo kỳ</h3>
        <FormGrid>
          <Field label="Công ty bảo hiểm"><Select name="partner_id" options={ins.map((p) => [p.id, p.name])} /></Field>
          <Field label="Từ ngày"><input name="from" type="date" required /></Field>
          <Field label="Đến ngày"><input name="to" type="date" required /></Field>
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="plus" busy={creating}>Lập hồ sơ</Button></Toolbar>
      </form>
      <Card title="Hồ sơ">
        <Table rows={claims} empty={<Empty text="Chưa có hồ sơ" icon="shield" />} columns={[
          { key: 'code', label: 'Mã' },
          { key: 'partner_name', label: 'Công ty' },
          { key: 'period', label: 'Kỳ', render: (c) => `${c.period_from} → ${c.period_to}` },
          { key: 'total_requested', label: 'Đề nghị', num: true, render: (c) => money(c.total_requested) },
          { key: 'total_approved', label: 'Được duyệt', num: true, render: (c) => (c.total_approved == null ? '—' : money(c.total_approved)) },
          { key: 'status', label: 'Trạng thái', render: (c) => (
            <>
              <Tag tone={ST[c.status]?.[0]}>{ST[c.status]?.[1] || c.status}</Tag>
              {c.reject_reason && <div className="muted">{c.reject_reason}</div>}
            </>
          ) },
          { key: 'act', label: '', className: 'actions', render: (c) => (
            <>
              <a href={`/api/ph/insurance/claims/${c.id}/pdf`} download><button type="button" className="ghost btn-icon" title="Tải PDF hồ sơ" aria-label="Tải PDF hồ sơ"><Icon name="file-medical" size={16} /></button></a>
              <a href={`/api/ph/insurance/claims/${c.id}/export`} download><button type="button" className="ghost btn-icon" title="Xuất Excel (CSV)" aria-label="Xuất Excel (CSV)"><Icon name="download" size={16} /></button></a>
              {c.status === 'draft' && <Button disabled={busy} onClick={() => post(c, 'send')}>Gửi</Button>}
              {c.status === 'sent' && <Button disabled={busy} onClick={() => post(c, 'decide', { decision: 'approved' })}>Được duyệt</Button>}
              {c.status === 'sent' && <Button variant="ghost" disabled={busy} onClick={() => reject(c)}>Từ chối</Button>}
              {c.status === 'approved' && <Button disabled={busy} onClick={() => post(c, 'pay')}>Đã thanh toán</Button>}
              {c.status === 'rejected' && !c.resubmitted_to && <Button disabled={busy} onClick={() => post(c, 'resubmit')}>Gửi lại</Button>}
            </>
          ) },
        ]} />
      </Card>
    </>
  );
}

// ---------- Gói bảo hiểm
export function PlansTab() {
  const st = useAll(['/api/ph/insurance/plans', '/api/ph/partners']);
  return <Async state={st}>{([plans, ps]) => <PlansBody plans={plans} ins={ps.filter((p) => p.types.includes('insurance'))} reload={st.reload} />}</Async>;
}

function PlansBody({ plans, ins, reload }) {
  const [add, busy] = useAction(async (b) => api('/api/ph/insurance/plans', 'POST', b), { ok: 'Đã thêm gói bảo hiểm', after: reload });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    const cats = String(f.cats || '').trim() === '*' ? '*' : String(f.cats || '').split(',').map((s) => s.trim()).filter(Boolean);
    const r = await add({ partner_id: Number(f.partner_id), name: f.name, insurer_pct: f.insurer_pct, limit_amount: f.limit_amount || 0, coverage: { services: cats, drugs: true } });
    if (r) form.reset();
  };
  return (
    <>
      <form className="card" onSubmit={submit}>
        <h3>Thêm gói bảo hiểm</h3>
        <FormGrid>
          <Field label="Công ty bảo hiểm"><Select name="partner_id" options={ins.map((p) => [p.id, p.name])} /></Field>
          <Field label="Tên gói"><input name="name" required /></Field>
          <Field label="Bảo hiểm chi trả (%)"><input name="insurer_pct" type="number" min="0" max="100" step="any" required /></Field>
          <Field label="Hạn mức (₫, 0 = không giới hạn)"><input name="limit_amount" type="number" min="0" step="1" defaultValue={0} /></Field>
          <Field label="Nhóm dịch vụ được chi trả (cách nhau dấu phẩy, * = tất cả)"><input name="cats" defaultValue="*" /></Field>
        </FormGrid>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm</Button></Toolbar>
      </form>
      <Card title="Gói bảo hiểm">
        <Table rows={plans} empty={<Empty text="Chưa có gói" icon="shield" />} columns={[
          { key: 'partner_name', label: 'Công ty' },
          { key: 'name', label: 'Gói' },
          { key: 'insurer_pct', label: 'BH trả %', num: true },
          { key: 'patient_pct', label: 'Đồng chi trả %', num: true },
          { key: 'limit_amount', label: 'Hạn mức', num: true, render: (p) => (p.limit_amount ? money(p.limit_amount) : 'Không giới hạn') },
        ]} />
      </Card>
    </>
  );
}
