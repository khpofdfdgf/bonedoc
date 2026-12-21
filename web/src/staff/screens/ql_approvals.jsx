// Quản lý: mọi việc chờ duyệt gom một chỗ (nghỉ phép, tăng ca, ứng lương, điều chỉnh kho, đơn mua...). Chỉ hiện việc tài khoản này được quyết.
import { useState } from 'react';
import { useApi, href, money } from '../lib.js';
import { Screen, Section, Load, Item, Badge, Empty, Chips } from '../ui.js';
import { useLive, ago } from '../ql/common.jsx';

export const roles = ['owner', 'admin', 'manager'];

export default function QlApprovals() {
  const st = useApi('/api/m/ql/approvals');
  const [type, setType] = useState('');
  useLive(st.reload, 30000);
  return (
    <Screen title="Chờ duyệt">
      <Load s={st} empty={(d) => !d.items.length}
        emptyView={<Empty icon="circle-check" title="Không có việc chờ duyệt" text="Việc mới cần bạn quyết định sẽ hiện ở đây. Danh sách tự làm mới." />}>
        {(d) => {
          const shown = d.items.filter((x) => !type || x.type === type);
          const groups = d.types.filter((t) => !type || t.type === type);
          return (
            <div className="pa-stack" data-role="ql-approvals">
              <p className="pa-muted ql-count">{d.items.length} việc đang chờ bạn quyết định</p>
              {d.types.length > 1 && (
                <Chips label="Lọc theo loại" value={type} onChange={setType}
                  options={[{ value: '', label: 'Tất cả', sub: String(d.items.length) }, ...d.types.map((t) => ({ value: t.type, label: t.label, sub: String(d.items.filter((x) => x.type === t.type).length) }))]} />
              )}
              {groups.map((g) => (
                <Section key={g.type} title={g.label}>
                  <div className="pa-list">
                    {shown.filter((x) => x.type === g.type).map((x) => (
                      <Item key={x.type + x.id} icon={x.icon} href={href('ql_approval', { type: x.type, id: x.id })} title={x.title} sub={x.sub}
                        right={<span className="ql-r">{x.amount != null ? <b>{money(x.amount)}</b> : null}<small>{ago(x.at)}</small>{x.blocked ? <Badge tone="warn">Hạn chế</Badge> : null}</span>} />
                    ))}
                  </div>
                </Section>
              ))}
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}
