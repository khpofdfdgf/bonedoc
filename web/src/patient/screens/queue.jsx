// Số thứ tự hôm nay ở các phòng khám đã liên kết. Tự cập nhật 15 giây một lần và dừng khi rời màn hình hoặc khi trang bị ẩn.
import { usePapi, useProfile } from '../lib.js';
import { Screen, Load, Empty, Btn } from '../ui.jsx';
import { Ticket, hm, useLive } from '../dk/common.jsx';

export const tab = 'home';

export default function Queue() {
  const profile = useProfile();
  const st = usePapi(profile ? `/queue?profile_id=${profile.id}` : null);
  useLive(st.reload);
  return (
    <Screen title="Số thứ tự" back="home">
      <Load s={st} empty={(d) => !d.items.length && !d.errors?.length}
        emptyView={<Empty icon="list-ordered" title="Hôm nay bạn chưa có lượt khám" text="Số thứ tự hiện sau khi lễ tân check-in cho bạn và hồ sơ đã liên kết với tài khoản app." action={<a className="pa-btn k-secondary" href="#book">Đặt khám</a>} />}>
        {(d) => (
          <>
            {d.errors?.length ? <p className="pa-muted" role="status">Chưa lấy được số thứ tự từ: {d.errors.map((e) => e.tenant_name).join(', ')}.</p> : null}
            {d.items.map((v) => <Ticket key={v.tenant_code + v.visit_id} v={v} />)}
            <p className="pa-fine" role="status">Tự cập nhật mỗi 15 giây{st.data ? ` · lúc ${hm(d.items[0]?.updated_at || '').trim() || '—'}` : ''}. <Btn kind="ghost" onClick={st.reload}>Cập nhật ngay</Btn></p>
          </>
        )}
      </Load>
    </Screen>
  );
}

