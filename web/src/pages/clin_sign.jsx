// Tab "Ký số hàng loạt" (KB-27): chọn các tài liệu chờ ký (bệnh án hoàn tất, giấy chuyển tuyến/nghỉ ốm, báo cáo CĐHA nháp), ký một lần cho cả lô.
// Chữ ký đang ở chế độ giả lập (mock CA); ký thật cần nhà cung cấp chữ ký số (CA).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Icon, Stat, Stats, Table, Tag, toast } from '../ui/index.js';

const A = '/api/clinical';
const DOC = { sick_leave: 'Giấy nghỉ ốm', referral: 'Giấy chuyển tuyến' };
const CERT = { valid: ['ok', 'Còn hiệu lực'], expired: ['bad', 'Hết hạn'], revoked: ['bad', 'Đã thu hồi'], not_yet: ['warn', 'Chưa hiệu lực'] };

function items(q) {
  const who = (x) => `${x.full_name} (${x.patient_code})`;
  return [
    ...q.encounters.map((x) => ({ kind: 'encounters', id: x.id, label: `Bệnh án ${x.visit_code}${x.dx_primary_icd ? ` (${x.dx_primary_icd})` : ''}`, who: who(x) })),
    ...q.documents.map((x) => ({ kind: 'documents', id: x.id, label: `${DOC[x.doc_type] || x.doc_type} ${x.code}`, who: who(x) })),
    ...q.imaging.map((x) => ({ kind: 'imaging', id: x.id, label: `Báo cáo CĐHA: ${x.service_name}`, who: who(x) })),
  ];
}

function SignForm({ q, onSigned }) {
  const list = items(q);
  const keyOf = (x) => `${x.kind}:${x.id}`;
  const [sel, setSel] = useState(() => new Set(list.map(keyOf)));
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const all = list.length > 0 && sel.size === list.length;
  const toggle = (k) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const submit = async (e) => {
    e.preventDefault();
    const body = { encounters: [], documents: [], imaging: [], pin: pin || undefined };
    list.filter((x) => sel.has(keyOf(x))).forEach((x) => body[x.kind].push(Number(x.id)));
    if (!body.encounters.length && !body.documents.length && !body.imaging.length) { toast('Chưa chọn tài liệu', true); return; }
    setBusy(true);
    try {
      const r = await api(`${A}/sign-batch`, 'POST', body);
      toast(`Đã ký ${r.signed}/${r.total}`, !!r.failed);
      onSigned(r);
    } catch { /* api đã hiện toast */ } finally { setBusy(false); }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h3 className="inline"><Icon name="signature" /> Tài liệu chờ ký</h3>
      {list.length ? (
        <>
          <div className="toolbar">
            <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={all} onChange={(e) => setSel(e.target.checked ? new Set(list.map(keyOf)) : new Set())} /> Chọn tất cả
            </label>
            <input name="pin" type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Mã PIN chữ ký số (nhập một lần)" autoComplete="off" style={{ minWidth: 230 }} aria-label="Mã PIN chữ ký số" />
            <Button variant="pri" type="submit" icon="signature" iconSize={14} busy={busy}>Ký các mục đã chọn</Button>
          </div>
          <Table rowKey={keyOf} rows={list} columns={[
            { key: 'sel', label: '', render: (x) => <input type="checkbox" checked={sel.has(keyOf(x))} onChange={() => toggle(keyOf(x))} aria-label={`Chọn ${x.label}`} /> },
            { key: 'label', label: 'Tài liệu' },
            { key: 'who', label: 'Bệnh nhân' },
          ]} />
        </>
      ) : <Empty text="Không có tài liệu chờ ký" icon="signature" />}
    </form>
  );
}

export default function ClinSign() {
  const q = useApi(`${A}/sign-queue`);
  const certs = useApi(`${A}/certs`);
  const [result, setResult] = useState(null);
  const done = (r) => { setResult(r); q.reload(); };
  return (
    <div data-page="clin_sign">
      <Async state={q}>
        {(queue) => (
          <Async state={certs}>
            {(cs) => (
              <>
                <Stats>
                  <Stat label="Chờ ký" value={queue.encounters.length + queue.documents.length + queue.imaging.length} />
                  <Stat label="Chứng thư số" value={<span style={{ fontSize: 15 }}>{cs.length
                    ? cs.map((c) => <Tag key={c.serial} tone={CERT[c.state]?.[0]} title={c.serial}>{CERT[c.state]?.[1] || c.state}</Tag>)
                    : 'Giả lập (mock)'}</span>} />
                </Stats>
                {result && (
                  <Card className={result.failed ? 'warn' : ''}>
                    <b>Đã ký {result.signed}/{result.total}</b>
                    {result.failed ? <>, {result.failed} lỗi:<ul>{result.results.filter((x) => !x.ok).map((x) => <li key={`${x.kind}${x.id}`}>{x.kind} #{x.id}: {x.error}</li>)}</ul></> : null}
                  </Card>
                )}
                <SignForm key={items(queue).map((x) => `${x.kind}${x.id}`).join(",")} q={queue} onSigned={done} />
              </>
            )}
          </Async>
        )}
      </Async>
    </div>
  );
}
