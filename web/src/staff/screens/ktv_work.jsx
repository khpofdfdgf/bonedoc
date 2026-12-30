// KTV: việc cần làm theo bước (chờ lấy mẫu, đang làm, chờ duyệt). API: GET /api/clinical/lab/worklist.
import { useMemo, useState } from 'react';
import { useApi, useInterval, useDebounced, go, href, useStored } from '../lib.js';
import { Badge, Chips, Empty, Input, Item, Load, Screen, Section } from '../ui.js';
import { GROUPS, hhmm, norm } from '../ktv/lab.js';
import { StageBadge } from '../ktv/parts.jsx';
import Lis from '../ktv/Lis.jsx';

export const roles = ['technician'];
export const tab = 'ktv_work';

export default function KtvWork() {
  const [mine, setMine] = useStored('ktv.mine', false);
  const st = useApi('/api/clinical/lab/worklist' + (mine ? '?mine=1' : ''));
  const [group, setGroup] = useState('ordered');
  const [text, setText] = useState('');
  const q = norm(useDebounced(text, 200));
  // Làm mới 25 giây khi màn hình đang hiện (không tải lại lúc mất mạng hay tab ẩn)
  useInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) st.reload(); }, 25000);
  const counts = useMemo(() => Object.fromEntries(GROUPS.map((g) => [g.key, (st.data || []).filter((x) => g.stages.includes(x.stage)).length])), [st.data]);
  const options = GROUPS.map((g) => ({ value: g.key, label: `${g.label} (${counts[g.key] ?? 0})` }));
  const cur = GROUPS.find((g) => g.key === group) || GROUPS[0];

  return (
    <Screen title="Việc cần làm" actions={<a className="pa-btn k-ghost" href={href('ktv_imaging')} aria-label="Danh sách chụp chiếu">Chụp chiếu</a>}>
      <div className="pa-stack">
        <Chips options={options} value={group} onChange={setGroup} label="Bước" />
        <div data-ktv="mine-filter">
          <Chips label="Phạm vi" value={mine ? 'mine' : 'all'} onChange={(v) => setMine(v === 'mine')}
            options={[{ value: 'all', label: 'Cả chi nhánh' }, { value: 'mine', label: 'Của tôi' }]} />
        </div>
        <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tìm tên, mã bệnh nhân, xét nghiệm, mã mẫu" aria-label="Tìm nhanh" />
        <Load s={st}>
          {(rows) => {
            const list = rows.filter((x) => cur.stages.includes(x.stage)
              && (!q || norm(`${x.full_name} ${x.patient_code} ${x.service_name} ${x.sample_code ?? ''}`).includes(q)));
            if (!list.length) return <Empty icon="clipboard-list" title="Không có việc" text={q ? 'Không có chỉ định khớp từ khóa.' : mine ? 'Chưa có việc được phân công cho bạn.' : `Chưa có chỉ định ở bước "${cur.label}".`} />;
            return (
              <div className="pa-list" data-ktv="list">
                {list.map((x) => (
                  <Item key={x.id} icon={x.category === 'imaging' ? 'scan' : 'flask'} title={`${x.full_name} · ${x.birth_year || '—'}`}
                    sub={`${x.service_name} · ${hhmm(x.created_at)}${x.sample_code ? ' · ' + x.sample_code : ''}`}
                    right={x.critical ? <Badge tone="bad">Nguy kịch</Badge> : <StageBadge stage={x.stage} />}
                    onClick={() => go('ktv_order', { id: x.id })} />
                ))}
              </div>
            );
          }}
        </Load>
        <Lis reloadAll={st.reload} />
        <Section><a className="pa-muted" href="/quan-ly#clin_lab">Mở bản đầy đủ</a></Section>
      </div>
    </Screen>
  );
}
