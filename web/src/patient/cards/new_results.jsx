// Thẻ trang chủ: kết quả mới (trong 7 ngày gần đây). Không có thì không hiện thẻ.
import { addDays, today, usePapi, qs } from '../lib.js';
import { Badge, Item, Section } from '../ui.jsx';
import { KIND_ICON, dateOf } from '../hs/parts.jsx';

export const order = 25;

export default function NewResults({ profile }) {
  const st = usePapi(profile ? '/results' + qs({ profile_id: profile.id }) : null);
  const since = addDays(today(), -7);
  const recent = (st.data?.items || []).filter((r) => String(r.approved_at || '').slice(0, 10) >= since).slice(0, 3);
  if (!recent.length) return null;
  return (
    <Section title="Kết quả mới" action={<a href="#results">Xem tất cả</a>}>
      <div className="pa-list">
        {recent.map((r) => (
          <Item key={`${r.tenant_code}:${r.kind}:${r.id}`} icon={KIND_ICON[r.kind]} title={r.title} sub={`${dateOf(r.approved_at)} · ${r.tenant_name || r.tenant_code}`}
            right={r.abnormal ? <Badge tone="warn">Bất thường</Badge> : null} href={`#result?clinic=${r.tenant_code}&kind=${r.kind}&id=${r.id}`} />
        ))}
      </div>
    </Section>
  );
}
