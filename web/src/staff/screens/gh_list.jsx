// Đơn cần giao: chờ nhận hàng + đang giao, sắp theo giờ hẹn. Dùng cho nhân viên giao hàng và đối tác vận chuyển (máy chủ lọc theo tài khoản).
import { useMemo } from 'react';
import { useApi, useInterval, money } from '../lib.js';
import { Screen, Section, Load, Btn, Empty } from '../ui.js';
import { splitOrders } from '../gh/core.js';
import { OrderCard, canUseGh, NoAccess } from '../gh/parts.jsx';

export default function GhList({ me }) {
  const ok = canUseGh(me);
  const st = useApi(ok ? '/api/delivery/mine' : null);
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 25000);
  const { todo, cold, cod } = useMemo(() => {
    const t = splitOrders(st.data).todo;
    return { todo: t, cold: t.filter((o) => o.cold).length, cod: t.reduce((s, o) => s + o.cod, 0) };
  }, [st.data]);
  if (!ok) return <Screen title="Cần giao"><NoAccess /></Screen>;
  return (
    <Screen title="Cần giao" actions={<Btn kind="ghost" icon="refresh" onClick={st.reload} aria-label="Làm mới" />}>
      <Load s={st}>
        {() => (todo.length ? (
          <Section title={`${todo.length} đơn cần giao`}>
            <div className="pa-muted" data-gh="summary">{cold ? `${cold} đơn giữ lạnh · ` : ''}Tiền cần thu hộ: {money(cod)}</div>
            <div className="pa-stack" data-gh="list">{todo.map((o) => <OrderCard key={o.id} o={o} />)}</div>
          </Section>
        ) : <Empty icon="truck" title="Chưa có đơn cần giao" text="Đơn mới được điều phối gán cho bạn sẽ hiện ở đây." />)}
      </Load>
    </Screen>
  );
}
