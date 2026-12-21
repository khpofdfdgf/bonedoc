// Đặt khám: danh bạ phòng khám dùng được app (phòng khám của tôi lên trước).
import { useState } from 'react';
import { usePapi, useDebounced, useProfile } from '../lib.js';
import { Screen, Section, Load, Item, Badge, Empty, Input } from '../ui.jsx';
import '../dk/dk.css';

export const tab = 'book';

export default function Book() {
  const profile = useProfile();
  const [kw, setKw] = useState('');
  const q = useDebounced(kw.trim(), 300);
  const st = usePapi('/clinics' + (q ? '?q=' + encodeURIComponent(q) : ''));
  return (
    <Screen title="Đặt khám">
      <div className="pa-list">
        <Item icon="calendar" title="Lịch hẹn của tôi" sub={profile ? `Hồ sơ: ${profile.full_name}` : undefined} href="#appointments" />
        <Item icon="repeat" title="Lịch tái khám" sub="Việc bác sĩ dặn tái khám" href="#followups" />
      </div>
      <Section title="Chọn phòng khám">
        <Input type="search" placeholder="Tìm theo tên hoặc địa chỉ" aria-label="Tìm phòng khám" value={kw} onChange={(e) => setKw(e.target.value)} />
        <Load s={st} empty={(d) => !d.items.length} emptyView={<Empty icon="building" title="Không có phòng khám nào" text={q ? 'Không tìm thấy phòng khám phù hợp. Thử từ khóa khác.' : 'Chưa có phòng khám nào dùng app bệnh nhân.'} />}>
          {(d) => (
            <div className="pa-list">
              {d.items.map((c) => (
                <Item key={c.code} icon="building" title={c.name} sub={c.address || 'Chưa có địa chỉ'}
                  right={!c.booking_enabled ? <Badge tone="muted">Tạm ngừng đặt</Badge> : c.mine ? <Badge tone="brand">Của tôi</Badge> : null}
                  href={'#book_clinic?code=' + encodeURIComponent(c.code)} />
              ))}
            </div>
          )}
        </Load>
      </Section>
      <p className="pa-fine">Phòng khám chỉ nhận được thông tin bạn khai khi đặt lịch. Lý do khám không được gửi qua tin nhắn.</p>
    </Screen>
  );
}
