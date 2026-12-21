// Hồ sơ BHYT: lập lô theo kỳ, kiểm tra cấu trúc XML (mẫu 4210/QĐ-BYT: XML1 tổng hợp, XML2 thuốc, XML3 dịch vụ), gửi (mô phỏng), ghi kết quả giám định, xử lý xuất toán.
import { useState } from 'react';
import { raw } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { money, today } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox, promptBox, toast } from '../../ui/index.js';
import { DlButton, FIN, Note, Warn, fin } from './common.jsx';

export const STB = { draft: 'Nháp', validated: 'Đã kiểm tra', submitted: 'Đã gửi', reviewed: 'Đã giám định', closed: 'Đã đóng', cancelled: 'Đã hủy' };
export const tagOf = (s) => (['approved', 'paid', 'settled', 'closed', 'validated'].includes(s) ? 'ok' : ['rejected', 'cancelled', 'to_patient', 'written_off'].includes(s) ? 'bad' : 'warn');
export const StatusTag = ({ s, map }) => <Tag tone={tagOf(s)}>{map[s] || s}</Tag>;
const RES = { none: 'Chưa xử lý', adjust: 'Điều chỉnh giảm thu', receivable: 'Phải thu BHXH', patient: 'Chuyển người bệnh' };
const m = (v) => money(v ?? 0);

function ErrList({ errs }) {
  if (!errs?.length) return null;
  return (
    <div>
      {errs.map((e, i) => (
        <p key={i} className={'tag ' + (e.blocking === false ? 'warn' : 'bad')}>
          <Icon name="alert-triangle" size={14} /> {e.ma_lk || ''} {e.patient || ''} {e.message || (e.reasons || []).join('; ')}
        </p>
      ))}
    </div>
  );
}

export function BhytTab({ scopeQ, params }) {
  const [batchId, setBatchId] = useState(params?.batch ? Number(params.batch) : null);
  return batchId ? <Batch id={batchId} back={() => setBatchId(null)} /> : <BatchList open={setBatchId} scopeQ={scopeQ} />;
}

function BatchList({ open, scopeQ }) {
  const st = useApi(FIN + '/claims/batches');
  const sum = useApi(`${FIN}/claims/summary?from=${today().slice(0, 8)}01&to=${today()}${scopeQ}`);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const create = async (e) => {
    e.preventDefault();
    const v = formData(e.currentTarget);
    if (!v.facility_code) delete v.facility_code;
    setBusy(true);
    try {
      // dùng raw: lỗi lập lô kèm danh sách hồ sơ lỗi (errors/skipped) cần hiện ngay dưới form
      const r = await raw(FIN + '/claims/batches', 'POST', v);
      const d = r.data && typeof r.data === 'object' ? r.data : {};
      if (r.ok) { toast('Đã lập lô ' + d.code); open(d.id); return; }
      toast(d.error || 'Lỗi', true);
      setRes(d);
    } finally { setBusy(false); }
  };
  return (
    <>
      <Card title="Lập lô hồ sơ đề nghị thanh toán BHYT">
        <form onSubmit={create}>
          <FormGrid>
            <Field label="Từ ngày"><input type="date" name="from" defaultValue={today().slice(0, 8) + '01'} required /></Field>
            <Field label="Đến ngày"><input type="date" name="to" defaultValue={today()} required /></Field>
            <Field label="Mã cơ sở KCB (5 số, bỏ trống = theo cấu hình)"><input name="facility_code" maxLength={5} inputMode="numeric" /></Field>
            <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={busy}>Lập lô</Button></div>
          </FormGrid>
        </form>
        {res && (
          <div>
            <ErrList errs={res.errors} />
            {res.skipped?.length > 0 && <p className="muted">{res.skipped.length} hồ sơ đã nằm trong lô khác.</p>}
          </div>
        )}
      </Card>
      <Card title="Các lô hồ sơ">
        <Async state={st}>{(rows) => (
          <Table rows={rows} empty="Chưa có lô hồ sơ" emptyIcon="shield" columns={[
            { key: 'code', label: 'Mã lô' },
            { key: 'p', label: 'Kỳ', render: (b) => `${b.period_from} → ${b.period_to}` },
            { key: 'status', label: 'Trạng thái', render: (b) => <StatusTag s={b.status} map={STB} /> },
            { key: 'record_count', label: 'Số hồ sơ', num: true },
            { key: 'total_claimed', label: 'Đề nghị', num: true, render: (b) => m(b.total_claimed) },
            { key: 'total_approved', label: 'Được duyệt', num: true, render: (b) => (['draft', 'validated', 'submitted'].includes(b.status) ? '' : m(b.total_approved)) },
            { key: 'total_rejected', label: 'Xuất toán', num: true, render: (b) => (['draft', 'validated', 'submitted'].includes(b.status) ? '' : m(b.total_rejected)) },
            { key: 'act', label: '', render: (b) => <Button variant="ghost" icon="eye" onClick={() => open(b.id)}>Mở</Button> },
          ]} />
        )}</Async>
      </Card>
      <Card title="Tổng hợp theo kỳ (báo cáo)">
        {sum.error ? <p className="muted">Không có quyền xem báo cáo tổng hợp.</p> : sum.data && (
          <>
            <Stats>
              <Stat label="Đề nghị" value={m(sum.data.totals.claimed)} />
              <Stat label="Được duyệt" value={m(sum.data.totals.approved)} />
              <Stat label="Xuất toán" value={m(sum.data.totals.rejected)} />
              <Stat label="Xuất toán chưa xử lý" value={m(sum.data.totals.unresolved)} />
            </Stats>
            <Toolbar><DlButton url={`${FIN}/claims/summary?format=csv${scopeQ}`} name="tong-hop-bhyt.csv" /></Toolbar>
          </>
        )}
      </Card>
    </>
  );
}

function Batch({ id, back }) {
  const st = useApi(`${FIN}/claims/batches/${id}`);
  return <Async state={st}>{(d) => <BatchBody d={d} id={id} back={back} reload={st.reload} />}</Async>;
}

function BatchBody({ d, id, back, reload }) {
  const b = d.batch;
  const pre = ['draft', 'validated'].includes(b.status);   // chưa gửi
  const hideSums = pre || b.status === 'submitted';
  const [run, busy] = useAction((fn) => fn(), { after: reload });
  const [res, setRes] = useState(() => Object.fromEntries(d.items.map((i) => [i.id, { approved: i.claimed, reason: '' }])));
  const setRow = (iid, patch) => setRes((s) => ({ ...s, [iid]: { ...s[iid], ...patch } }));

  const saveFacility = (e) => { e.preventDefault(); const v = formData(e.currentTarget); return run(async () => { await fin('/claims/batches/' + id, 'PUT', v); toast('Đã lưu'); }); };
  const validate = () => run(async () => { const r = await fin(`/claims/batches/${id}/validate`, 'POST', {}); toast(r.ok ? 'Cấu trúc đạt' : `Còn ${r.blocking} lỗi chặn`, !r.ok); });
  const submit = () => run(async () => { const r = await fin(`/claims/batches/${id}/submit`, 'POST', {}); toast('Đã gửi (mô phỏng): ' + r.ref); });
  const cancel = async () => {
    const reason = await promptBox('Lý do hủy lô (≥ 5 ký tự)', { required: true, title: 'Hủy lô hồ sơ' });
    if (!reason) return;
    const ok = await run(() => fin(`/claims/batches/${id}/cancel`, 'POST', { reason }));
    if (ok !== undefined) back();
  };
  const saveResult = () => run(async () => {
    const items = d.items.map((i) => ({ item_id: i.id, approved: Number(res[i.id].approved), reject_reason: res[i.id].reason }));
    await fin(`/claims/batches/${id}/result`, 'POST', { items });
    toast('Đã ghi kết quả giám định');
  });
  const resolve = async (item, value) => {
    if (!value) return;
    const reason = await promptBox('Lý do xử lý (≥ 5 ký tự)', { required: true });
    if (!reason) return;
    const body = { resolution: value, reason };
    if (value === 'adjust') {
      const ap = await promptBox('Mã phê duyệt (loại "adjust", do quản lý duyệt, số tiền ≥ khoản xuất toán)', { required: true, type: 'number' });
      if (!ap) return;
      body.approval_id = Number(ap);
    }
    run(async () => { await fin(`/claims/items/${item.id}/resolve`, 'POST', body); toast('Đã xử lý khoản xuất toán'); });
  };

  return (
    <>
      <Toolbar>
        <Button variant="ghost" icon="arrow-left" onClick={back}>Danh sách lô</Button>
        {['xml1', 'xml2', 'xml3'].map((f) => <DlButton key={f} url={`${FIN}/claims/batches/${id}/xml?file=${f}`} name={`${f.toUpperCase()}.xml`}>{f.toUpperCase()}.xml</DlButton>)}
        <DlButton url={`${FIN}/claims/batches/${id}/report?format=csv`} name={`doi-chieu-${b.code}.csv`}>Đối chiếu CSV</DlButton>
      </Toolbar>
      <Warn>{d.gateway.note}</Warn>
      <Stats>
        <Stat label="Mã lô" value={b.code} />
        <Stat label="Trạng thái" value={<StatusTag s={b.status} map={STB} />} />
        <Stat label="Đề nghị" value={m(b.total_claimed)} />
        <Stat label="Được duyệt" value={hideSums ? '—' : m(b.total_approved)} />
        <Stat label="Xuất toán" value={hideSums ? '—' : m(b.total_rejected)} />
      </Stats>
      <Card>
        <form className="toolbar" onSubmit={saveFacility}>
          <Field label="Mã cơ sở KCB"><input name="facility_code" defaultValue={b.facility_code} maxLength={5} disabled={b.status !== 'draft'} /></Field>
          {b.status === 'draft' && <Button variant="ghost" type="submit" icon="save" disabled={busy}>Lưu</Button>}
          {pre && <Button variant="pri" icon="check" onClick={validate} disabled={busy}>Kiểm tra cấu trúc XML</Button>}
          {b.status === 'validated' && <Button variant="pri" icon="upload" onClick={submit} disabled={busy}>Gửi (mô phỏng)</Button>}
          {pre && <Button variant="danger" icon="x" onClick={cancel} disabled={busy}>Hủy lô</Button>}
        </form>
        {b.validation && (
          <div>
            <p className="muted">Kiểm tra lần cuối {b.validation.at}: {b.validation.ok ? 'đạt' : 'không đạt'}</p>
            <ErrList errs={b.validation.errors} />
          </div>
        )}
        {b.errors.length > 0 && (
          <>
            <h3>Hồ sơ lỗi khi lập lô (không đưa vào lô, sửa dữ liệu rồi lập lại)</h3>
            <ErrList errs={b.errors} />
          </>
        )}
      </Card>
      <Card title="Hồ sơ trong lô">
        <Table rows={d.items} empty="Lô chưa có hồ sơ" columns={[
          { key: 'ma_lk', label: 'Mã LK' },
          { key: 'patient_name', label: 'Người bệnh' },
          { key: 'claimed', label: 'Đề nghị', num: true, render: (i) => m(i.claimed) },
          { key: 'approved', label: 'Được duyệt', num: true, render: (i) => (b.status === 'submitted'
            ? <input type="number" min="0" max={i.claimed} value={res[i.id].approved} onChange={(e) => setRow(i.id, { approved: e.target.value })} aria-label={`Số tiền duyệt ${i.ma_lk}`} style={{ width: '8em' }} />
            : i.approved == null ? '' : m(i.approved)) },
          { key: 'rejected', label: 'Xuất toán', num: true, render: (i) => (i.rejected ? m(i.rejected) : '') },
          { key: 'reason', label: 'Kết quả', render: (i) => (b.status === 'submitted'
            ? <input value={res[i.id].reason} onChange={(e) => setRow(i.id, { reason: e.target.value })} placeholder="Lý do xuất toán" aria-label={`Lý do ${i.ma_lk}`} />
            : i.reject_reason || '') },
          { key: 'res', label: 'Xử lý xuất toán', render: (i) => (i.rejected > 0
            ? (i.resolution === 'none' && b.status === 'reviewed'
              ? <Select value="" onChange={(e) => resolve(i, e.target.value)} aria-label="Cách xử lý" disabled={busy} placeholder="Chọn cách xử lý…"
                options={[['adjust', 'Điều chỉnh giảm thu (cần duyệt)'], ['patient', 'Chuyển người bệnh'], ['receivable', 'Giữ phải thu BHXH']]} />
              : RES[i.resolution])
            : '') },
        ]} />
        {b.status === 'submitted' && <Toolbar><Button variant="pri" icon="save" onClick={saveResult} disabled={busy}>Ghi kết quả giám định</Button></Toolbar>}
      </Card>
      {d.adjustments.length > 0 && (
        <Card title="Điều chỉnh giảm thu">
          {d.adjustments.map((a, i) => <p key={i}>{m(a.amount)} — {a.reason} ({a.created_at})</p>)}
        </Card>
      )}
      <Note />
    </>
  );
}

export { confirmBox, Empty };
