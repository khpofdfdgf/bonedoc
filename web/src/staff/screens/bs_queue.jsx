// Bác sĩ: hàng chờ của tôi (mặc định) hoặc tất cả. Bấm một lượt để xem nhanh và mời vào khám.
import { useState } from 'react';
import { useApi, href } from '../lib.js';
import { Screen, Load, Item, Badge, Empty, Chips } from '../ui.js';
import { useLive, waitText, ageText, genderText } from '../bs/common.jsx';

export const roles = ['doctor'];

export default function BsQueue() {
  const [all, setAll] = useState(false);
  const st = useApi('/api/clinical/queue' + (all ? '?all=1' : ''));
  useLive(st.reload, 20000);
  return (
    <Screen title="Hàng chờ">
      <div className="pa-stack">
        <Chips label="Phạm vi hàng chờ" value={all} onChange={setAll} options={[{ value: false, label: 'Của tôi' }, { value: true, label: 'Tất cả' }]} />
        <Load s={st} empty={(rows) => !rows.length}
          emptyView={<Empty icon="list-ordered" title="Hàng chờ trống" text={all ? 'Chưa có bệnh nhân chờ khám.' : 'Chưa có bệnh nhân chờ khám của bạn. Chọn "Tất cả" để xem cả hàng.'} />}>
          {(rows) => {
            const exam = rows.filter((x) => x.status === 'examining').length;
            return (
              <>
                <p className="pa-muted" data-role="bs-queue-count">{exam} đang khám · {rows.length - exam} đang chờ</p>
                <div className="pa-list" data-role="bs-queue">
                  {rows.map((v) => (
                    <Item key={v.id} href={href('bs_visit', { id: v.id })}
                      icon={null}
                      title={<span className="bs-row"><span className={`bs-stt${v.status === 'examining' ? ' on' : ''}${v.priority ? ' pri' : ''}`}>{v.queue_no ?? '·'}</span><span>{v.full_name}</span></span>}
                      sub={[ageText(v.dob), genderText(v.gender), v.reason, v.status === 'waiting' ? 'chờ ' + waitText(v.registered_at) : ''].filter(Boolean).join(' · ')}
                      right={<span className="pa-stack">
                        {v.status === 'examining' ? <Badge tone="brand">Đang khám</Badge> : <Badge tone="muted">Chờ</Badge>}
                        {v.priority ? <Badge tone="bad">Ưu tiên</Badge> : null}
                        {v.has_allergy ? <Badge tone="bad">Dị ứng</Badge> : null}
                      </span>} />
                  ))}
                </div>
              </>
            );
          }}
        </Load>
      </div>
    </Screen>
  );
}
