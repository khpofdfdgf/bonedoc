// Phân quyền: đọc GET /api/permissions (sinh từ khai báo route/menu trong code) và hiển thị theo vai trò. Có xuất CSV.
import { useMemo, useState } from 'react';
import { useApi } from '../lib/hooks.js';
import { saveFile } from '../lib/download.js';
import { Async, Button, Card, Field, Tag, Toolbar } from '../ui/index.js';
import { MenuCard, PermsCard, RolesCard } from './admin/PermTables.jsx';

const groupOf = (path) => { const m = /^\/api\/([^/]+)/.exec(path); return m ? '/api/' + m[1] + '/' : path; };
// Chống chèn công thức khi mở CSV bằng Excel.
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

export default function AdmPermissions() {
  const st = useApi('/api/permissions');
  return <Async state={st}>{(P) => <Matrix P={P} />}</Async>;
}

function Matrix({ P }) {
  const roles = P.roles;
  const [filter, setFilter] = useState('');
  // 'perm:<key>' = quyền hạn: mặc định theo vai trò của quyền đó, admin cấp thêm/thu hồi riêng từng người.
  const permRoles = useMemo(() => Object.fromEntries((P.permissions || []).map((p) => [p.key, p.roles])), [P]);
  const has = (list, key) => {
    const l = list.flatMap((x) => (String(x).startsWith('perm:') ? (permRoles[x.slice(5)] || []) : [x]));
    return l.includes('*') || l.includes('public') || l.includes(key);
  };
  const mark = (list, key) => (has(list, key) ? '[x]' : '');
  const routeRows = useMemo(() => P.routes.map((r) => ({ ...r, group: groupOf(r.path) }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method)), [P]);
  const f = filter.trim().toLowerCase();
  const shown = f ? routeRows.filter((r) => (r.method + ' ' + r.path).toLowerCase().includes(f)
    || r.roles.some((x) => x.toLowerCase().includes(f) || (roles.find((y) => y.key === x)?.label || '').toLowerCase().includes(f))) : routeRows;

  const exportCsv = () => {
    const lines = [['Loại', 'Nhóm', 'Mục', ...roles.map((r) => r.key)]];
    for (const m of P.menus) lines.push(['menu', m.module || '', m.key, ...roles.map((r) => mark(m.roles, r.key))]);
    for (const r of shown) lines.push(['route', r.group, `${r.method} ${r.path}`, ...roles.map((x) => mark(r.roles, x.key))]);
    saveFile('phan-quyen.csv', '\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'));
  };

  const cols = roles.length + 2;
  let g = null;
  const body = [];
  for (const r of shown) {
    if (r.group !== g) { g = r.group; body.push(<tr key={'g' + g}><th colSpan={cols} style={{ textAlign: 'left' }}>{g}</th></tr>); }
    body.push(
      <tr key={r.method + r.path}>
        <td>{r.method}</td>
        <td>{r.path}{r.roles.includes('public') && <> <Tag tone="warn">công khai</Tag></>}</td>
        {roles.map((x) => <td key={x.key}>{mark(r.roles, x.key)}</td>)}
      </tr>,
    );
  }
  return (
    <>
      <RolesCard roles={roles} />
      <PermsCard permissions={P.permissions || []} roles={roles} />
      <MenuCard menus={P.menus} roles={roles} mark={mark} />
      <Card title="Route x vai trò" icon="route">
        <Toolbar>
          <Field label="Lọc (đường dẫn, phương thức, vai trò)">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="vd. /api/pharmacy hoặc doctor" />
          </Field>
          <Button variant="pri" icon="download" data-a="csv" onClick={exportCsv}>Xuất CSV</Button>
        </Toolbar>
        <p className="muted">Ô [x]: vai trò được gọi route. Route mở cho mọi người dùng đã đăng nhập (*) hoặc công khai đều đánh dấu cho tất cả vai trò.</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Method</th><th>Đường dẫn</th>{roles.map((r) => <th key={r.key} title={r.key}>{r.label}</th>)}</tr></thead>
            <tbody>{body.length ? body : <tr><td colSpan={cols} className="muted">Không có route khớp</td></tr>}</tbody>
          </table>
        </div>
        <p className="muted">{shown.length}/{routeRows.length} route</p>
      </Card>
    </>
  );
}
