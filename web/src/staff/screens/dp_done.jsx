// Đọc phim: báo cáo tôi đã ký gần đây (cả 2 nguồn: ca đối tác, chỉ định nội bộ), mã băm/chữ ký rút gọn. Bấm để xem lại (chỉ đọc).
import { href } from '../lib.js';
import { localStamp } from '../lib.js';
import { Screen, Item, Badge, Empty, Spinner, ErrorView } from '../ui.js';
import { usePolled, loadDone } from '../dp/data.js';
import { SRC_LABEL } from '../dp/lib.js';
import '../dp/dp.css';

export default function DpDone({ me }) {
  const w = usePolled(() => loadDone(me), [me.user.id], 60000);
  const d = w.data;
  return (
    <Screen title="Đã đọc">
      <div className="pa-stack">
        {!d && w.loading ? <Spinner /> : null}
        {d?.state === 'error' ? <ErrorView error={d.error} retry={w.reload} /> : null}
        {d?.state === 'updating' ? <Empty icon="info" title="Đang cập nhật" text="Máy chủ chưa mở danh sách ca đã đọc của đối tác. Vui lòng thử lại sau." /> : null}
        {d?.state === 'forbidden' ? <Empty icon="lock" title="Không có quyền" text="Tài khoản này không xem được danh sách ca đã đọc." /> : null}
        {d?.state === 'ok' ? (d.items.length ? (
          <div className="pa-list" data-role="dp-done-list">
            {d.items.map((x) => (
              <Item key={x.key} href={href('dp_read', { src: x.src, id: x.id, y: x.year })}
                title={<span className="dp-row"><span className="dp-row-top"><b>{x.name || '(không rõ tên)'}</b>
                  <span className="dp-tags">{x.critical ? <Badge tone="bad">Nguy kịch</Badge> : null}<span className="dp-tag-src">{SRC_LABEL[x.src]}</span></span></span></span>}
                sub={[x.year ? `Sinh ${x.year}` : '', x.title, x.signedAt ? `ký ${localStamp(x.signedAt)}` : '', x.hash ? `mã ${x.hash}` : ''].filter(Boolean).join(' · ')} />
            ))}
          </div>
        ) : <Empty icon="check" title="Chưa có báo cáo đã ký" text="Báo cáo bạn ký sẽ hiện ở đây." />) : null}
      </div>
    </Screen>
  );
}
