// Mã dùng chung của nhóm Tài chính F2 (sổ cái & thuế, BHYT & bảo hiểm, hóa đơn điện tử, báo cáo tài chính).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { downloadUrl } from '../../lib/download.js';
import { money, qs, today } from '../../lib/format.js';
import { useApi } from '../../lib/hooks.js';
import { Button, Empty, ErrorBox, Icon, Loading, Select, Table, Toolbar } from '../../ui/index.js';

export const FIN = '/api/finance';
export const fin = (u, m, b, o) => api(FIN + u, m, b, o);

// Phạm vi báo cáo (khu vực/chi nhánh người dùng được xem). Lỗi quyền: không lọc.
export function useScope() {
  const st = useApi(FIN + '/reports/scope');
  return st.data || { regions: [], branches: [] };
}

// Bộ lọc kỳ + khu vực/chi nhánh. f = trạng thái đang nhập, applied = giá trị đã bấm "Xem".
export function useFilter(initial = {}) {
  const base = { from: today().slice(0, 8) + '01', to: today(), region_id: '', branch_id: '', ...initial };
  const [f, setF] = useState(base);
  const [applied, setApplied] = useState(base);
  const [n, setN] = useState(0);
  const apply = (next) => { setApplied({ ...(next || f) }); setN((x) => x + 1); };
  return { f, setF, applied, apply, n };
}

// Chuỗi truy vấn không có dấu ?: from, to, region_id, branch_id
export const rangeQs = (a, keys = ['from', 'to', 'region_id', 'branch_id']) => qs(Object.fromEntries(keys.map((k) => [k, a[k]]))).slice(1);

export function FilterBar({ scope, flt, dates = true, hideSingle = false, regionAll = 'Mọi khu vực', branchAll = 'Mọi chi nhánh', children }) {
  const { f, setF, apply } = flt;
  const single = hideSingle && scope.regions.length < 2 && scope.branches.length < 2;
  const branches = scope.branches.filter((b) => !f.region_id || String(b.region_id) === String(f.region_id));
  return (
    <Toolbar>
      {dates && <>
        <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="Từ ngày" />
        <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="Đến ngày" />
      </>}
      {!single && <>
        <Select value={f.region_id} aria-label="Khu vực" placeholder={regionAll} options={scope.regions.map((r) => [r.id, r.name])}
          onChange={(e) => { const next = { ...f, region_id: e.target.value, branch_id: '' }; setF(next); if (!dates) apply(next); }} />
        <Select value={f.branch_id} aria-label="Chi nhánh" placeholder={branchAll} options={branches.map((b) => [b.id, b.name])}
          onChange={(e) => { const next = { ...f, branch_id: e.target.value }; setF(next); if (!dates) apply(next); }} />
      </>}
      {dates && <Button variant="pri" icon="refresh" onClick={() => apply()}>Xem</Button>}
      {children}
    </Toolbar>
  );
}

// Nút tải tệp từ API (CSV/XML) bằng cookie phiên.
export function DlButton({ url, name, children = 'Xuất CSV', icon = 'download' }) {
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await downloadUrl(url, name || 'tai-ve'); } catch { /* downloadUrl đã báo lỗi */ } finally { setBusy(false); } };
  return <Button variant="ghost" icon={icon} onClick={go} busy={busy}>{children}</Button>;
}
export const csvUrl = (u) => `${FIN}${u}${u.includes('?') ? '&' : '?'}format=csv`;
export const CsvButton = ({ url, name = 'bao-cao.csv' }) => <DlButton url={csvUrl(url)} name={name} />;

// Cảnh báo / ghi chú pháp lý
export const Warn = ({ children }) => <p className="tag warn"><Icon name="alert-triangle" size={14} /> {children}</p>;
export const Note = ({ children }) => (children ? <p className="muted">{children}</p> : null);

// Chờ nhiều lệnh tải cùng lúc
export function AsyncAll({ states, children }) {
  const bad = states.find((s) => s.error && s.data === undefined);
  if (bad) return <ErrorBox error={bad.error} retry={bad.reload} />;
  if (states.some((s) => s.data === undefined)) return <Loading />;
  return children(...states.map((s) => s.data));
}

// Bảng theo cột do máy chủ mô tả { key, label }: số -> tiền (trừ các cột đếm)
const COUNT = /^(receipts|visits|qty|n|handovers|orders|claims)$/;
export function DataTable({ columns, rows, empty = 'Không có dữ liệu trong kỳ' }) {
  return (
    <Table rows={rows} empty={empty} emptyIcon="chart" rowKey={(_, i) => i}
      columns={columns.map((c) => ({
        key: c.key,
        label: c.label,
        num: (rows || []).some((r) => typeof r[c.key] === 'number'),
        render: (r) => (typeof r[c.key] === 'number' ? (COUNT.test(c.key) ? r[c.key] : money(r[c.key])) : String(r[c.key] ?? '')),
      }))} />
  );
}

export function Missing({ text = 'Không có dữ liệu', icon = 'database' }) { return <Empty text={text} icon={icon} />; }

// Lỗi tải dữ liệu phụ (vd. danh mục tài khoản): hiện hộp lỗi, không chặn trang
export const ErrorOrNull = ({ state }) => (state.error ? <ErrorBox error={state.error} retry={state.reload} /> : null);
