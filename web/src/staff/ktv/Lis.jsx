// Kết quả từ máy xét nghiệm (LIS) đã gắn mẫu, đang chờ người duyệt nhận vào phiếu. Chỉ hiện khi gọi được API (vai trò/khu vực cho phép).
import { useState } from 'react';
import { api, useApi, useAction, toast } from '../lib.js';
import { Badge, Btn, Item, Section, Sheet, ask } from '../ui.js';
import { FLAG_TEXT, flagTone, hhmm } from './lab.js';

function Detail({ id, onDone }) {
  const st = useApi(`/api/adm/lis/messages/${id}`);
  const [approve, busy] = useAction(async () => {
    if (!navigator.onLine) { toast('Cần có mạng để nhận kết quả', true); return null; }
    if (!(await ask('Nhận kết quả của máy này vào phiếu xét nghiệm? Sau đó cần người khác duyệt trả.', { title: 'Nhận kết quả máy', ok: 'Nhận vào phiếu' }))) return null;
    return api(`/api/adm/lis/messages/${id}/approve`, 'POST', {});
  }, { ok: 'Đã nhận kết quả vào phiếu', after: (r) => { if (r) onDone(); } });
  if (st.error) return <p className="ktv-msg bad">{st.error.message}</p>;
  if (!st.data) return <p className="pa-muted">Đang tải...</p>;
  const m = st.data;
  return (
    <div className="pa-stack">
      <p className="pa-muted">Mẫu <b>{m.sample_code || '(không rõ)'}</b> · máy {m.device_name}</p>
      <div className="ktv-vals">
        {m.results.map((x) => (
          <div className="ktv-v" key={x.id}>
            <span>{x.name || x.device_code}</span>
            <span><b>{x.value}</b> {x.unit || ''} <Badge tone={flagTone(x.flag)}>{FLAG_TEXT[x.flag] || x.flag}</Badge></span>
          </div>
        ))}
      </div>
      <Btn block busy={busy} icon="check" onClick={() => approve()}>Nhận kết quả vào phiếu</Btn>
    </div>
  );
}

export default function Lis({ reloadAll }) {
  const st = useApi('/api/adm/lis/messages?status=matched');
  const [open, setOpen] = useState(null);
  const rows = Array.isArray(st.data) ? st.data.filter((m) => m.direction === 'in') : [];
  if (!rows.length) return null;
  return (
    <Section title={`Kết quả từ máy chờ nhận (${rows.length})`}>
      <div className="pa-list ktv-lis" data-ktv="lis">
        {rows.map((m) => (
          <Item key={m.id} icon="flask" title={`Mẫu ${m.sample_code || '(không rõ)'}`} sub={`${m.device_name} · ${hhmm(m.created_at)}`} onClick={() => setOpen(m.id)} />
        ))}
      </div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Kết quả từ máy">
        {open ? <Detail id={open} onDone={() => { setOpen(null); st.reload(); reloadAll?.(); }} /> : null}
      </Sheet>
    </Section>
  );
}
