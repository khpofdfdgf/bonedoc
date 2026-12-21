// Điều dưỡng: thủ thuật được giao (dịch vụ nhóm "procedure"). Bấm vào -> dd_task?id=
import { useState } from 'react';
import { useApi, ageGender } from '../lib.js';
import { Screen, Section, Load, Item, Empty, Badge, Chips, Spinner } from '../ui.js';
import { useVisibleInterval, yob } from '../dd/common.jsx';

export const roles = ['nurse'];

export default function DdTasks() {
  const [state, setState] = useState('open');
  const st = useApi('/api/m/dd/tasks?state=' + state);
  useVisibleInterval(st.reload, 30000);
  return (
    <Screen title="Thủ thuật">
      <Chips label="Trạng thái" value={state} onChange={setState} options={[{ value: 'open', label: 'Chờ làm' }, { value: 'done', label: 'Đã xong hôm nay' }]} />
      <Section>
        {st.data && st.data.state !== state ? <Spinner /> : <Load s={st} empty={(d) => !d.items.length}
          emptyView={<Empty icon="clipboard-list" title={state === 'open' ? 'Không có thủ thuật chờ làm' : 'Chưa có thủ thuật nào xong hôm nay'} />}>
          {(d) => (
            <div className="pa-list">
              {d.items.map((x) => (
                <Item key={x.id} icon="clipboard-list" title={x.service_name}
                  sub={`${x.full_name} · sinh ${yob(x.dob) || '—'} · ${ageGender(x.dob, x.gender)}${x.display_no ? ' · số ' + x.display_no : ''}`}
                  right={x.status === 'done' ? <Badge tone="ok">Đã xong</Badge> : <Badge tone="warn">Chờ làm</Badge>}
                  href={`#dd_task?id=${x.id}`} />
              ))}
            </div>
          )}
        </Load>}
      </Section>
    </Screen>
  );
}
