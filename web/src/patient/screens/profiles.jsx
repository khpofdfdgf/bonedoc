// Hồ sơ người: bản thân và người nhà (con, bố mẹ...). Bấm một hồ sơ để sửa; "Thêm hồ sơ người nhà" mở màn hình profile_edit.
import { usePapi } from '../lib.js';
import { Badge, Btn, Empty, Item, Load, Screen } from '../ui.jsx';
import '../lk/lk.css';

export const tab = 'account';

export default function Profiles() {
  const st = usePapi('/profiles');
  return (
    <Screen title="Hồ sơ của tôi và người nhà" back="account">
      <Load s={st} empty={(d) => !d.length} emptyView={<Empty icon="users" title="Chưa có hồ sơ" />}>
        {(rows) => (
          <div className="pa-list">
            {rows.map((p) => (
              <Item key={p.id} icon={p.is_self ? 'user' : 'users'} title={p.full_name}
                sub={`${p.relation_label}${p.dob ? ' · ' + (String(p.dob).length === 4 ? 'sinh ' + p.dob : String(p.dob).split('-').reverse().join('/')) : ''}`}
                right={p.links ? <Badge tone="ok">{p.links} phòng khám</Badge> : <Badge>Chưa liên kết</Badge>} href={`#profile_edit?id=${p.id}`} />
            ))}
          </div>
        )}
      </Load>
      <Btn icon="user-plus" block onClick={() => { location.hash = '#profile_edit'; }}>Thêm hồ sơ người nhà</Btn>
      <p className="pa-fine">Mỗi hồ sơ liên kết với hồ sơ khám của đúng người đó ở từng phòng khám.</p>
    </Screen>
  );
}
