// Đơn chờ phát thuốc (dược sĩ). Danh sách tự làm mới 25 giây khi màn hình đang hiện.
import { useMemo, useState } from 'react';
import { useApi, useInterval, href, dmy } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Badge, Empty, Input } from '../ui.js';
import { isCtrl } from '../ds/parts.jsx';

export const roles = ['pharmacist', 'manager'];

export default function DsQueue() {
  const st = useApi('/api/m/ds/queue');
  const [find, setFind] = useState('');
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 25000);
  const rows = useMemo(() => {
    const k = find.trim().toLowerCase();
    return (st.data || []).filter((p) => !k || [p.patient.name, p.patient.code, p.code].some((x) => String(x || '').toLowerCase().includes(k)));
  }, [st.data, find]);
  return (
    <Screen title="Đơn chờ phát" actions={<Btn kind="ghost" icon="refresh" onClick={st.reload} aria-label="Làm mới" />}>
      <Section>
        <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Tìm theo tên, mã bệnh nhân, mã đơn" aria-label="Tìm đơn" />
      </Section>
      <Load s={st} empty={(d) => !d.length} emptyView={<Empty icon="receipt" title="Không có đơn chờ phát" text="Đơn mới sẽ hiện ở đây." />}>
        {() => (rows.length ? (
          <Section title={`${rows.length} đơn`}>
            <div className="pa-list">
              {rows.map((p) => {
                const ctrl = p.items.some((i) => isCtrl(i.control_class));
                const short = p.items.some((i) => i.remaining > 0 && i.in_stock < i.remaining);
                return (
                  <Item key={p.id} href={href('ds_rx', { id: p.id })} icon="pill" title={p.patient.name}
                    sub={`Sinh ${String(p.patient.dob || '').slice(0, 4) || '—'} · ${p.patient.code || ''} · ${p.items.length} thuốc · ${dmy(p.issued_at)}`}
                    right={<span className="pa-row">{ctrl ? <Badge tone="bad">KSĐB</Badge> : null}{p.expired ? <Badge tone="bad">Quá hạn</Badge> : short ? <Badge tone="warn">Thiếu tồn</Badge> : p.status === 'partially_dispensed' ? <Badge tone="info">Phát 1 phần</Badge> : null}</span>} />
                );
              })}
            </div>
          </Section>
        ) : <Empty icon="search" title="Không có đơn khớp" text="Xóa từ khóa để xem tất cả." />)}
      </Load>
    </Screen>
  );
}
