// Đã giao: đơn đã giao / giao không thành công / hoàn kho gần đây (máy chủ trả các đơn đã xong trong ngày).
import { useMemo } from 'react';
import { useApi, useInterval, money } from '../lib.js';
import { Screen, Section, Load, Btn, Empty } from '../ui.js';
import { splitOrders } from '../gh/core.js';
import { OrderCard, canUseGh, NoAccess } from '../gh/parts.jsx';

export default function GhDone({ me }) {
  const ok = canUseGh(me);
  const st = useApi(ok ? '/api/delivery/mine' : null);
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 30000);
  const done = useMemo(() => splitOrders(st.data).done, [st.data]);
  if (!ok) return <Screen title="Đã giao"><NoAccess /></Screen>;
  const delivered = done.filter((o) => o.status === 'delivered');
  return (
    <Screen title="Đã giao" actions={<Btn kind="ghost" icon="refresh" onClick={st.reload} aria-label="Làm mới" />}>
      <Load s={st}>
        {() => (done.length ? (
          <Section title={`Hôm nay: ${delivered.length} đã giao, ${done.length - delivered.length} chưa thành công`}>
            <div className="pa-muted" data-gh="done-sum">Thu hộ hôm nay: {money(delivered.reduce((s, o) => s + o.cod, 0))}</div>
            <div className="pa-stack" data-gh="done-list">{done.map((o) => <OrderCard key={o.id} o={o} />)}</div>
          </Section>
        ) : <Empty icon="check" title="Hôm nay chưa có đơn nào xong" text="Đơn đã giao hoặc giao không thành công trong ngày sẽ hiện ở đây." />)}
      </Load>
    </Screen>
  );
}
