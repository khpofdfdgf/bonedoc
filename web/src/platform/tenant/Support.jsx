// Truy cập hỗ trợ: quyền chủ phòng khám cấp (có hạn) + xem cấu hình khi còn quyền. Mỗi lần xem đều ghi nhật ký ở hai phía.
import { useState } from 'react';
import { raw } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Table, Tag } from '../../ui/index.js';

const simple = (head, rows) => <Table rows={rows} rowKey={(_, i) => i} className="scroll-y" columns={head.map((h, i) => ({ key: String(i), label: h, render: (r) => String(r[i] ?? '') }))} />;

export default function Support({ base }) {
  const grants = useApi(base + '/support');
  const [view, setView] = useState(null);   // { error } | { d }
  const [load, busy] = useAction(async () => {
    const r = await raw(base + '/support/view');
    setView(r.ok ? { d: r.data } : { error: r.data?.error || 'Không xem được' });
  });
  const yn = (v) => (v ? 'Có' : 'Không');
  return (
    <Card title="Truy cập hỗ trợ">
      <p className="muted">Admin hệ thống chỉ xem được cấu hình (không có bệnh án, mật khẩu, 2FA) khi chủ phòng khám cấp quyền còn hạn. Mỗi lần xem đều được ghi nhật ký ở cả hai phía.</p>
      <div id="gr">
        <Async state={grants}>{(rows) => (rows.length ? (
          <Table rows={rows.slice(0, 5)} columns={[
            { key: 'created_at', label: 'Cấp lúc', render: (g) => date(g.created_at) },
            { key: 'expires_at', label: 'Hết hạn', render: (g) => date(g.expires_at) },
            { key: 'reason', label: 'Lý do' },
            { key: 'st', label: 'Tình trạng', render: (g) => (g.active ? <Tag tone="ok">Còn hạn</Tag> : g.revoked_at ? <Tag>Đã thu hồi</Tag> : <Tag>Hết hạn</Tag>) },
          ]} />
        ) : <p className="muted">Chủ chưa cấp quyền hỗ trợ.</p>)}</Async>
      </div>
      <Button id="sv" icon="eye" busy={busy} onClick={() => load()}>Xem cấu hình phòng khám</Button>
      <div id="sout">
        {view?.error && <p className="warn">{view.error}</p>}
        {view?.d && (() => {
          const d = view.d;
          return (
            <>
              <h3>Cấu hình (quyền đến {date(d.grant.expires_at)})</h3>
              <h4>Settings</h4>{simple(['Khóa', 'Giá trị'], d.settings.map((s) => [s.key, s.value]))}
              <h4>Chi nhánh</h4>{simple(['Mã', 'Tên', 'Khu vực', 'Hoạt động'], d.branches.map((b) => [b.code, b.name, b.region_id, yn(b.active)]))}
              <h4>Khu vực</h4>{simple(['Mã', 'Tên', 'Hoạt động'], d.regions.map((b) => [b.code, b.name, yn(b.active)]))}
              <h4>Tài khoản (không gồm mật khẩu, 2FA)</h4>{simple(['Tên đăng nhập', 'Họ tên', 'Loại', 'Vai trò', 'Hoạt động'], d.users.map((x) => [x.username, x.full_name, x.kind, x.roles, yn(x.active)]))}
              <h4>Nhật ký thao tác (không gồm nội dung)</h4>{simple(['Lúc', 'Người', 'Hành động', 'Đối tượng'], d.audit.map((a) => [date(a.at), a.username, a.action, a.entity]))}
            </>
          );
        })()}
      </div>
    </Card>
  );
}
