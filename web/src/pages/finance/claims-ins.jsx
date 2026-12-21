// Bảo hiểm tư nhân (công nợ theo hãng, tuổi nợ, thanh toán theo lô) và khoản phải thu BHXH / hãng / người bệnh.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { money, today } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Table, Toolbar, promptBox, toast } from '../../ui/index.js';
import { AsyncAll, DlButton, FIN, fin } from './common.jsx';
import { StatusTag } from './claims-bhyt.jsx';

const STI = { pending: 'Chờ gửi', submitted: 'Đã gửi', approved: 'Đã duyệt', rejected: 'Từ chối', paid: 'Đã thanh toán', to_patient: 'Chuyển người bệnh' };
const STR = { open: 'Đang nợ', settled: 'Đã tất toán', written_off: 'Đã xóa nợ' };
const PAYER = { bhyt: 'BHXH', insurer: 'Hãng bảo hiểm', patient: 'Người bệnh' };
const m = (v) => money(v ?? 0);

export function InsTab({ scopeQ }) {
  // Đồng bộ hồ sơ từ phiếu thu trước (như trang cũ), rồi mới tải danh sách
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    api(FIN + '/ins/claims/sync', 'POST', {}, { quiet: true }).catch(() => {}).finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, []);
  const u = (p) => (ready ? FIN + p : null);
  const claims = useApi(u('/ins/claims'));
  const aging = useApi(u(`/ins/aging?as_of=${today()}${scopeQ}`));
  const sm = useApi(u('/ins/summary?' + scopeQ.slice(1)));
  const rem = useApi(u('/ins/reminders'));
  const pays = useApi(u('/ins/payments'));
  const reloadAll = () => { claims.reload(); aging.reload(); sm.reload(); rem.reload(); pays.reload(); };
  return (
    <AsyncAll states={[claims, rem, pays]}>
      {(cl, rm, py) => <InsBody claims={cl} rem={rm} pays={py} aging={aging} sm={sm} scopeQ={scopeQ} reload={reloadAll} />}
    </AsyncAll>
  );
}

function InsBody({ claims, rem, pays, aging, sm, scopeQ, reload }) {
  const [run, busy] = useAction((fn) => fn(), { ok: 'Đã cập nhật', after: reload });
  const act = (c, a) => async () => {
    const body = {};
    if (a === 'reject') { const r = await promptBox('Lý do hãng từ chối', { required: true }); if (!r) return; body.reason = r; }
    if (a === 'approve') {
      const v = await promptBox('Số tiền được duyệt (bỏ trống = đủ số đề nghị)', { type: 'number' });
      if (v === null) return;
      if (v) { body.approved_amount = Number(v); body.reason = (await promptBox('Lý do duyệt thiếu')) || ''; }
    }
    if (a === 'to-patient') { const r = await promptBox('Lý do chuyển về người bệnh (≥ 5 ký tự)', { required: true }); if (!r) return; body.reason = r; }
    run(() => fin(`/ins/claims/${c.id}/${a}`, 'POST', body));
  };
  const open = claims.filter((c) => c.status === 'approved' && c.outstanding > 0);
  const ag = aging.data;
  return (
    <>
      {rem.length > 0 && (
        <Card title="Nhắc hạn thanh toán" icon="bell">
          {rem.map((c, i) => <p key={i} className="tag bad">{c.insurer} · {c.receipt_code} · hạn {c.due_date} (quá {c.days_overdue} ngày) · còn {m(c.outstanding)}</p>)}
        </Card>
      )}
      <Card title="Tuổi nợ theo hãng">
        {ag ? (
          <>
            <Table rowKey={(_, i) => i} rows={[...ag.rows, ag.total, ...(ag.bhxh.claims ? [ag.bhxh] : [])]} columns={ag.columns.map((c) => ({
              key: c.key, label: c.label, num: c.key !== 'insurer',
              render: (r) => (c.key === 'insurer' || c.key === 'claims' ? r[c.key] : m(r[c.key])),
            }))} />
            <p className="muted">{ag.note}</p>
            <Toolbar><DlButton url={`${FIN}/ins/aging?format=csv&as_of=${today()}${scopeQ}`} name="tuoi-no-bao-hiem.csv" /></Toolbar>
          </>
        ) : <p className="muted">Không có quyền xem báo cáo.</p>}
      </Card>
      {sm.data?.rows.length > 0 && (
        <Card title="Trạng thái theo hãng">
          <Table rowKey={(_, i) => i} rows={sm.data.rows} columns={[
            { key: 'insurer', label: 'Hãng' },
            ...sm.data.statuses.map((s) => ({ key: s, label: STI[s], num: true, render: (r) => `${r['n_' + s]} · ${m(r['amt_' + s])}` })),
            { key: 'outstanding', label: 'Còn phải thu', num: true, render: (r) => m(r.outstanding) },
          ]} />
        </Card>
      )}
      <Card title="Hồ sơ bảo hiểm tư nhân">
        <Table rows={claims} empty="Chưa có hồ sơ bảo hiểm tư nhân" emptyIcon="briefcase" columns={[
          { key: 'insurer', label: 'Hãng' },
          { key: 'receipt_code', label: 'Phiếu thu' },
          { key: 'patient_name', label: 'Người bệnh' },
          { key: 'amount', label: 'Đề nghị', num: true, render: (c) => m(c.amount) },
          { key: 'approved_amount', label: 'Được duyệt', num: true, render: (c) => (c.approved_amount == null ? '' : m(c.approved_amount)) },
          { key: 'paid_amount', label: 'Đã nhận', num: true, render: (c) => m(c.paid_amount) },
          { key: 'due', label: 'Gửi / hạn', render: (c) => `${c.submitted_at || ''}${c.due_date ? ' → ' + c.due_date : ''}` },
          { key: 'status', label: 'Trạng thái', render: (c) => <><StatusTag s={c.status} map={STI} /> {c.reject_reason && <span className="muted">{c.reject_reason}</span>}</> },
          { key: 'act', label: '', render: (c) => (
            <>
              {c.status === 'pending' && <Button variant="ghost" onClick={act(c, 'submit')} disabled={busy}>Gửi hồ sơ</Button>}
              {c.status === 'submitted' && <><Button variant="ghost" onClick={act(c, 'approve')} disabled={busy}>Duyệt</Button> <Button variant="ghost" onClick={act(c, 'reject')} disabled={busy}>Từ chối</Button></>}
              {c.status === 'rejected' && <Button variant="ghost" onClick={act(c, 'to-patient')} disabled={busy}>Chuyển người bệnh</Button>}
            </>
          ) },
        ]} />
      </Card>
      <Card title="Ghi nhận thanh toán theo lô">
        {open.length ? <PayForm open={open} reload={reload} /> : <p className="muted">Không có hồ sơ đã duyệt chờ thanh toán.</p>}
        {pays.length > 0 && (
          <>
            <h3>Lô đã nhận</h3>
            {pays.map((p, i) => <p key={p.id ?? i}>{p.received_at} · {p.insurer} · {m(p.amount)} · {p.allocations.length} hồ sơ {p.ref ? '· ' + p.ref : ''}</p>)}
          </>
        )}
      </Card>
    </>
  );
}

function PayForm({ open, reload }) {
  const insurers = [...new Set(open.map((c) => c.insurer))];
  const [insurer, setInsurer] = useState(insurers[0]);
  const [alloc, setAlloc] = useState({});
  const rows = open.filter((c) => c.insurer === insurer);
  const total = rows.reduce((a, c) => a + Number(alloc[c.id] || 0), 0);
  const [save, saving] = useAction(async (body) => api(FIN + '/ins/payments', 'POST', body), { ok: 'Đã ghi nhận thanh toán lô', after: reload });
  const submit = (e) => {
    e.preventDefault();
    const v = formData(e.currentTarget);
    const allocations = rows.filter((c) => Number(alloc[c.id]) > 0).map((c) => ({ claim_id: c.id, amount: Number(alloc[c.id]) }));
    save({ insurer, amount: Number(v.amount), ref: v.ref, received_at: v.received_at, allocations });
  };
  return (
    <form onSubmit={submit}>
      <FormGrid>
        <Field label="Hãng"><Select value={insurer} onChange={(e) => { setInsurer(e.target.value); setAlloc({}); }} options={insurers} /></Field>
        <Field label="Tổng lô (₫)"><input type="number" name="amount" min="1" required /></Field>
        <Field label="Mã tham chiếu"><input name="ref" /></Field>
        <Field label="Ngày nhận"><input type="date" name="received_at" defaultValue={today()} /></Field>
      </FormGrid>
      <Table rowKey="id" rows={rows} columns={[
        { key: 'receipt_code', label: 'Hồ sơ' },
        { key: 'insurer', label: 'Hãng' },
        { key: 'outstanding', label: 'Còn phải thu', num: true, render: (c) => m(c.outstanding) },
        { key: 'al', label: 'Phân bổ (₫)', num: true, render: (c) => (
          <input type="number" min="0" max={c.outstanding} value={alloc[c.id] ?? ''} onChange={(e) => setAlloc({ ...alloc, [c.id]: e.target.value })}
            aria-label={`Phân bổ ${c.receipt_code}`} style={{ width: '9em' }} />
        ) },
      ]} />
      <p className="muted">Tổng phân bổ: {money(total)} (phải bằng tổng lô)</p>
      <Button variant="pri" type="submit" icon="save" busy={saving}>Ghi nhận</Button>
    </form>
  );
}

export function ReceivablesTab() {
  const st = useApi(FIN + '/receivables');
  const [settle] = useAction(async (v, amount) => fin(`/receivables/${v.id}/settle`, 'POST', { amount, fund: 'bank' }), { ok: 'Đã ghi sổ quỹ tiền gửi', after: st.reload });
  const pay = async (v) => {
    const s = await promptBox('Số tiền thu (tối đa ' + v.outstanding + ')', { required: true, type: 'number', value: v.outstanding });
    const amount = Number(s);
    if (!amount) { if (s != null) toast('Số tiền không hợp lệ', true); return; }
    settle(v, amount);
  };
  return (
    <Card title="Khoản phải thu từ BHXH / hãng bảo hiểm / người bệnh">
      <Async state={st}>{(rows) => (
        <Table rows={rows} empty="Chưa có khoản phải thu" emptyIcon="coins" columns={[
          { key: 'payer', label: 'Đối tượng', render: (v) => `${PAYER[v.payer_type] || v.payer_type} ${v.payer_ref || ''}` },
          { key: 'note', label: 'Ghi chú' },
          { key: 'patient_name', label: 'Người bệnh' },
          { key: 'amount', label: 'Số tiền', num: true, render: (v) => m(v.amount) },
          { key: 'paid', label: 'Đã thu', num: true, render: (v) => m(v.paid) },
          { key: 'status', label: 'Trạng thái', render: (v) => <StatusTag s={v.status} map={STR} /> },
          { key: 'act', label: '', render: (v) => (v.status === 'open' ? <Button variant="ghost" onClick={() => pay(v)}>Thu tiền</Button> : null) },
        ]} />
      )}</Async>
    </Card>
  );
}

export { Empty, Icon };
