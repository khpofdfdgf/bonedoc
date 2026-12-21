// Bảng dữ liệu.
//   <Table rows={rows} empty="Chưa có bệnh nhân" columns={[
//     { key: 'code', label: 'Mã' },
//     { key: 'full_name', label: 'Họ tên', render: (r) => <b>{r.full_name}</b> },
//     { key: 'total', label: 'Tổng', num: true, render: (r) => money(r.total) },
//     { key: 'act', label: '', render: (r) => <Button onClick={() => open(r)}>Mở</Button> },
//   ]} onRowClick={(r) => open(r)} />
// rowKey: tên trường hoặc hàm (mặc định 'id', thiếu thì dùng số thứ tự). foot: nội dung <tfoot>.
import { Empty } from './basic.jsx';
import { cx } from '../lib/format.js';

export function Table({ columns, rows, rowKey = 'id', empty = 'Không có dữ liệu', emptyIcon, onRowClick, rowClass, foot, wrap = true, className, caption }) {
  if (!rows || !rows.length) return typeof empty === 'string' ? <Empty text={empty} icon={emptyIcon} /> : empty;
  const keyOf = (r, i) => (typeof rowKey === 'function' ? rowKey(r, i) : r?.[rowKey] ?? i);
  const t = (
    <table className={className}>
      {caption && <caption className="sr-only">{caption}</caption>}
      <thead>
        <tr>{columns.map((c) => <th key={c.key} className={cx(c.num && 'num', c.className)} style={c.width ? { width: c.width } : undefined}>{c.label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={keyOf(r, i)} className={cx(onRowClick && 'clickable', rowClass && rowClass(r, i))} onClick={onRowClick ? (e) => { if (!e.target.closest('button,a,input,select,textarea,label')) onRowClick(r, i); } : undefined}>
            {columns.map((c) => <td key={c.key} className={cx(c.num && 'num', c.className)}>{c.render ? c.render(r, i) : fmt(r?.[c.key])}</td>)}
          </tr>
        ))}
      </tbody>
      {foot && <tfoot>{foot}</tfoot>}
    </table>
  );
  return wrap ? <div className="table-wrap">{t}</div> : t;
}

const fmt = (v) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'Có' : 'Không') : String(v));
