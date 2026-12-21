// Điều dưỡng: bệnh nhân đã check-in, nổi bật người chưa đo sinh hiệu. Bấm vào -> dd_vitals?visit=
import { useState } from 'react';
import { useApi, useStored, cx, ageGender } from '../lib.js';
import { Screen, Section, Load, Item, Empty, Badge, Chips } from '../ui.js';
import { useVisibleInterval, AllergyBadge, yob } from '../dd/common.jsx';

export const roles = ['nurse'];

export default function DdQueue() {
  const [room, setRoom] = useStored('dd.room', '');
  const [only, setOnly] = useState(false);
  const st = useApi('/api/m/dd/queue' + (room ? '?room=' + encodeURIComponent(room) : ''));
  useVisibleInterval(st.reload, 25000);
  return (
    <Screen title="Bệnh nhân chờ">
      <Load s={st}>{(d) => {
        const rooms = d.rooms || [];
        // Chưa đo lên trước (giữ thứ tự gọi số trong từng nhóm); người đã đo xuống dưới
        const items = [...d.items.filter((x) => !x.vitals_done), ...d.items.filter((x) => x.vitals_done)].filter((x) => !only || !x.vitals_done);
        return (
          <>
            <div className="dd-summary">
              <b data-testid="dd-pending">{d.pending ? `${d.pending} người chưa đo sinh hiệu` : 'Đã đo sinh hiệu cho tất cả'}</b>
              <button type="button" className={cx('pa-chip', only && 'on')} onClick={() => setOnly(!only)} aria-pressed={only}>Chỉ người chưa đo</button>
            </div>
            {(rooms.length > 1 || room) ? (
              <Chips label="Lọc theo phòng" value={room} onChange={setRoom} options={[{ value: '', label: 'Tất cả' }, ...rooms.map((r) => ({ value: r, label: r }))]} />
            ) : null}
            <Section>
              {items.length ? (
                <div className="pa-list">
                  {items.map((x) => (
                    <Item key={x.visit_id} className={x.vitals_done ? 'dd-item-ok' : 'dd-item-todo'}
                      icon={x.vitals_done ? 'check' : 'heart'}
                      title={<><span className="dd-row-no">{x.display_no || `#${x.queue_no}`}</span> {x.full_name}</>}
                      sub={`Sinh ${yob(x.dob) || '—'} · ${ageGender(x.dob, x.gender)} · ${x.patient_code}${x.room ? ' · P.' + x.room : ''}${x.wait_minutes != null ? ' · chờ ' + x.wait_minutes + ' phút' : ''}`}
                      right={<>{<AllergyBadge on={x.has_allergy} />} {x.vitals_done ? <Badge tone="ok">Đã đo</Badge> : <Badge tone="warn">Chưa đo</Badge>}</>}
                      href={`#dd_vitals?visit=${x.visit_id}`} />
                  ))}
                </div>
              ) : <Empty icon="users" title="Không có bệnh nhân" text={only ? 'Không còn ai chưa đo sinh hiệu.' : 'Chưa có ai check-in chờ khám.'} />}
            </Section>
          </>
        );
      }}</Load>
    </Screen>
  );
}
