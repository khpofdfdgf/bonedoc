// Ca chụp (đối tác CĐHA): danh sách ca phòng khám gửi, lọc theo trạng thái, tìm mã/tên. API: GET /api/imaging/ptl/orders (máy chủ lọc theo đối tác của tài khoản).
import { useMemo, useState } from 'react';
import { useApi, useInterval, useDebounced, href, cx } from '../lib.js';
import { Badge, Chips, Empty, Input, Load, Screen } from '../ui.js';
import { GROUPS, countGroups, listCases, readyImages, birthYear } from '../cd/lib.js';
import { StatusBadge, PriorityBadge, typeText, apptText } from '../cd/parts.jsx';
import '../cd/cd.css';

export const tab = 'cd_cases';

export default function CdCases() {
  const st = useApi('/api/imaging/ptl/orders');
  const [group, setGroup] = useState('open');
  const [text, setText] = useState('');
  const k = useDebounced(text, 200);
  // Làm mới 30 giây khi màn hình đang hiện (không tải lúc mất mạng hay tab ẩn)
  useInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) st.reload(); }, 30000);
  const counts = useMemo(() => countGroups(st.data), [st.data]);
  const options = GROUPS.map((g) => ({ value: g.key, label: `${g.label} (${counts[g.key] ?? 0})` }));

  return (
    <Screen title="Ca chụp">
      <div className="pa-stack">
        <Chips options={options} value={group} onChange={setGroup} label="Trạng thái" />
        <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tìm mã ca hoặc tên người bệnh" aria-label="Tìm ca chụp" data-cd="search" />
        <Load s={st}>
          {(rows) => {
            const list = listCases(rows, group, k);
            if (!list.length) return <Empty icon="scan" title="Không có ca" text={k ? 'Không có ca khớp từ khóa.' : 'Chưa có ca ở nhóm này.'} />;
            return (
              <div className="pa-stack" data-cd="list">
                {list.map((o) => {
                  const n = readyImages(o), appt = apptText(o);
                  return (
                    <a key={o.id} className={cx('cd-row', 'p-' + o.priority)} href={href('cd_case', { id: o.id })} data-cd="row" data-code={o.code}>
                      <div className="cd-row-top"><span className="cd-code">{o.code}</span><StatusBadge status={o.status} /></div>
                      <div className="cd-name">{o.patient?.full_name} · {birthYear(o.patient?.dob)}</div>
                      <div className="cd-meta"><span>{typeText(o)}</span>{appt ? <span>Hẹn {appt}</span> : null}<span>{n} ảnh</span></div>
                      <div className="cd-badges">
                        <PriorityBadge priority={o.priority} />
                        {o.contrast ? <Badge tone="warn">Cản quang</Badge> : null}
                        {o.mismatch ? <Badge tone="bad">Lệch thông tin</Badge> : null}
                      </div>
                    </a>
                  );
                })}
              </div>
            );
          }}
        </Load>
      </div>
    </Screen>
  );
}
