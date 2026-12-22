// Đọc phim: danh sách chờ đọc, gộp 2 nguồn (ca đối tác theo hợp đồng 6.1; chỉ định nội bộ). Khẩn/Ưu tiên lên đầu, chờ lâu trước.
// Nguồn chưa có route (DPS chưa xong): báo "Đang cập nhật", không lỗi. Tự làm mới 30 giây khi màn hình đang hiện.
import { href } from '../lib.js';
import { Screen, Item, Badge, Empty, Spinner, ErrorView } from '../ui.js';
import { usePolled, loadWork, merged } from '../dp/data.js';
import { countBy, rowSub, priorityLabel, PRIORITY, SRC_LABEL } from '../dp/lib.js';
import { REMIND } from '../dp/parts.jsx';
import '../dp/dp.css';

const NOTE = {
  updating: 'Đang cập nhật: máy chủ chưa mở danh sách ca đối tác. Vui lòng thử lại sau.',
  forbidden: 'Tài khoản này không có quyền xem danh sách chờ đọc.',
};

export default function DpWork({ me }) {
  const w = usePolled(() => loadWork(me), [me.user.id]);
  const d = w.data;
  const items = merged(d);
  const cnt = countBy(items);
  const srcs = [d?.ptl, d?.in].filter(Boolean);
  const err = srcs.find((s) => s.state === 'error');
  const soft = srcs.find((s) => NOTE[s.state]);
  const list = items;
  return (
    <Screen title="Chờ đọc">
      <div className="pa-stack">
        {!w.data && w.loading ? <Spinner /> : null}
        {err && !items.length ? <ErrorView error={err.error} retry={w.reload} /> : null}
        {soft && !items.length ? <Empty icon="info" title="Đang cập nhật" text={NOTE[soft.state]} /> : null}
        {d && (items.length || srcs.every((s) => s.state === 'ok')) ? (
          <>
            <p className="pa-muted" data-role="dp-count">{cnt.all} ca chờ đọc{cnt.urgent ? ` · ${cnt.urgent} ca khẩn/ưu tiên` : ''}</p>
            {list.length ? (
              <div className="pa-list" data-role="dp-list">
                {list.map((x) => (
                  <Item key={x.key} href={href('dp_read', { src: x.src, id: x.id, y: x.year, g: x.gender })}
                    title={<span className="dp-row"><span className="dp-row-top"><b>{x.name || '(không rõ tên)'}</b>
                      <span className="dp-tags">
                        {x.priority !== 'routine' ? <Badge tone={PRIORITY[x.priority].tone}>{priorityLabel(x.priority)}</Badge> : null}
                        {x.critical ? <Badge tone="bad">Nguy kịch</Badge> : null}
                        {x.returned ? <Badge tone="bad">Bị trả về</Badge> : null}
                        {x.draftMine ? <Badge tone="info">Nháp của tôi</Badge> : x.draftOther ? <Badge tone="warn">Nháp bác sĩ khác</Badge> : null}
                        <span className="dp-tag-src">{SRC_LABEL[x.src]}</span>
                      </span></span></span>}
                    sub={rowSub(x)} />
                ))}
              </div>
            ) : <Empty icon="eye" title="Không có ca chờ đọc" text={'Chưa có ca nào có ảnh sẵn sàng để đọc.'} />}
            {soft ? <p className="pa-muted" data-role="dp-soft">{NOTE[soft.state]}</p> : null}
          </>
        ) : null}
        <p className="dp-remind">{REMIND}</p>
      </div>
    </Screen>
  );
}
