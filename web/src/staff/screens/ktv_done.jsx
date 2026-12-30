// KTV: kết quả đã duyệt trả hôm nay. API: GET /api/clinical/lab/worklist?stage=approved (lọc theo ngày duyệt trên máy).
import { useInterval, useApi, go, today, useStored } from '../lib.js';
import { Badge, Empty, Item, Load, Screen, Chips } from '../ui.js';
import { hhmm } from '../ktv/lab.js';
import '../ktv/ktv.css';

export const roles = ['technician'];
export const tab = 'ktv_done';

export default function KtvDone() {
  const [mine, setMine] = useStored('ktv.done.mine', false);
  const st = useApi('/api/clinical/lab/worklist?stage=approved' + (mine ? '&mine=1' : ''));
  useInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) st.reload(); }, 30000);
  const day = today();
  return (
    <Screen title="Đã trả hôm nay">
      <div data-ktv="mine-filter">
        <Chips label="Phạm vi" value={mine ? 'mine' : 'all'} onChange={(v) => setMine(v === 'mine')}
          options={[{ value: 'all', label: 'Cả chi nhánh' }, { value: 'mine', label: 'Của tôi' }]} />
      </div>
      <Load s={st}>
        {(rows) => {
          const list = rows.filter((x) => String(x.approved_at || '').slice(0, 10) === day).sort((a, b) => String(b.approved_at).localeCompare(String(a.approved_at)));
          if (!list.length) return <Empty icon="check" title="Chưa có kết quả đã trả" text={mine ? 'Chưa có kết quả nào trong phần việc của bạn.' : 'Kết quả đã duyệt trong ngày sẽ hiện ở đây.'} />;
          return (
            <div className="pa-list" data-ktv="done-list">
              {list.map((x) => (
                <Item key={x.id} icon={x.category === 'imaging' ? 'scan' : 'flask'} title={`${x.full_name} · ${x.birth_year || '—'}`}
                  sub={`${x.service_name} · trả ${hhmm(x.approved_at)}${x.sample_code ? ' · ' + x.sample_code : ''}`}
                  right={x.corrected_count ? <Badge tone="warn">Đã sửa {x.corrected_count}</Badge> : x.critical ? <Badge tone="bad">Nguy kịch</Badge> : <Badge tone="ok">Đã trả</Badge>}
                  onClick={() => go('ktv_order', { id: x.id })} />
              ))}
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}
