// Các bảng tĩnh của trang Phân quyền (vai trò, quyền hạn riêng, menu x vai trò).
import { Card } from '../../ui/index.js';

export function RolesCard({ roles }) {
  return (
    <Card title="Vai trò và phạm vi" icon="shield">
      <div className="grid">
        {roles.map((r) => <div className="card" key={r.key}><b>{r.label}</b> <span className="muted">({r.key})</span><p>{r.scope}</p></div>)}
      </div>
      <p className="muted">Admin là quản trị hệ thống, không tự có quyền chuyên môn. Người cần cả hai phải được gán thêm vai trò tương ứng.</p>
    </Card>
  );
}

export function PermsCard({ permissions, roles }) {
  const labelOf = (k) => roles.find((r) => r.key === k)?.label || k;
  return (
    <Card title="Quyền hạn riêng" icon="key">
      <p className="muted">Mỗi tài khoản có nhiều vai trò và nhiều quyền hạn. Quyền hạn có sẵn theo vai trò dưới đây; admin cấp thêm hoặc thu hồi cho từng người ở trang Người dùng.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Quyền hạn</th><th>Mô-đun</th><th>Mặc định cho</th></tr></thead>
          <tbody>
            {permissions.map((p) => (
              <tr key={p.key}>
                <td><b>{p.label}</b> <span className="muted">{p.key}</span></td>
                <td>{p.module || ''}</td>
                <td>{p.roles.length ? p.roles.map(labelOf).join(', ') : <span className="muted">chỉ cấp riêng</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function MenuCard({ menus, roles, mark }) {
  return (
    <Card title="Menu x vai trò" icon="table">
      <div className="table-wrap">
        <table>
          <thead><tr><th>Menu</th><th>Mô-đun</th>{roles.map((r) => <th key={r.key} title={r.key}>{r.label}</th>)}</tr></thead>
          <tbody>
            {menus.map((m) => (
              <tr key={m.key}>
                <td>{m.label} <span className="muted">{m.key}</span></td>
                <td>{m.module || ''}</td>
                {roles.map((r) => <td key={r.key}>{mark(m.roles, r.key)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
