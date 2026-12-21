// Báo cáo nhân sự và lương: lọc theo kỳ, phòng ban, khu vực; xuất CSV; cột lương chỉ cho người có quyền hr.salary.view.
// Bảng kê BHXH và quyết toán thuế TNCN (CSV, XML mẫu 05/QTT) tải nhanh ở cuối trang.
import { useState } from 'react';
import { useApi } from '../lib/hooks.js';
import { downloadUrl } from '../lib/download.js';
import { money, qs, thisMonth } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Muted, Select, Toolbar } from '../ui/index.js';
import { useHrRoles } from './hr-people/common.jsx';

const MONEY = /gross|net|tax|insurance|cost|revenue|amount|balance|repaid|bhxh|bhyt|bhtn|attendance_cut|penalty|advance|labor|base|employee_total|employer_total/;
const GROUPS = [['', 'Mặc định'], ['department', 'Phòng ban'], ['position', 'Chức danh'], ['branch', 'Chi nhánh'], ['employee', 'Nhân viên'], ['category', 'Nhóm dịch vụ (hoa hồng)']];
const dl = (url, name) => downloadUrl(url, name).catch(() => {});

export default function HrReports({ params }) {
  const { canSal } = useHrRoles();
  const { scope } = useSession();
  const regions = scope?.regions || [];
  const m = thisMonth();
  const [f, setF] = useState({ type: params?.type || 'structure', from_month: m, to_month: m, group_by: '', department: '', region_id: '', include_draft: false });
  const [draft, setDraft] = useState(f);
  const [im, setIm] = useState(m);
  const [ty, setTy] = useState(new Date().getFullYear());
  const types = useApi('/api/hr/reports');
  const list = types.data?.types;
  const type = list && !list.find((t) => t.key === f.type)?.allowed ? 'structure' : f.type;
  const query = qs({ from_month: f.from_month, to_month: f.to_month, group_by: f.group_by, department: f.department, region_id: f.region_id, include_draft: f.include_draft });
  const out = useApi(list ? `/api/hr/reports/${type}${query}` : null);
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const cell = (v, k, bold) => (typeof v === 'number'
    ? <td key={k} className="num" style={bold ? { fontWeight: 600 } : undefined}>{MONEY.test(k) ? money(v) : v}</td>
    : <td key={k} style={bold ? { fontWeight: 600 } : undefined}>{v ?? ''}</td>);

  return (
    <>
      <Async state={types}>
        {({ types: ts }) => (
          <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setF({ ...draft, type }); }}>
            <Field label="Báo cáo">
              <select value={draft.type === f.type ? type : draft.type} onChange={(e) => { const x = { ...draft, type: e.target.value, group_by: '' }; setDraft(x); setF(x); }}>
                {ts.map((t) => <option key={t.key} value={t.key} disabled={!t.allowed} title={t.allowed ? undefined : 'Cần quyền xem lương'}>{t.title}{t.allowed ? '' : ' (cần quyền xem lương)'}</option>)}
              </select>
            </Field>
            <Field label="Từ tháng"><input type="month" value={draft.from_month} onChange={set('from_month')} /></Field>
            <Field label="Đến tháng"><input type="month" value={draft.to_month} onChange={set('to_month')} /></Field>
            <Field label="Nhóm theo"><Select value={draft.group_by} onChange={set('group_by')} options={GROUPS} /></Field>
            <Field label="Phòng ban"><input value={draft.department} onChange={set('department')} /></Field>
            {regions.length > 1 && <Field label="Khu vực"><Select value={draft.region_id} onChange={set('region_id')} placeholder="Tất cả" options={regions.map((r) => [r, `KV ${r}`])} /></Field>}
            <Field label=""><span><input type="checkbox" checked={draft.include_draft} onChange={set('include_draft')} /> Gồm kỳ nháp</span></Field>
            <Button variant="pri" type="submit" icon="search">Xem</Button>
            <Button variant="ghost" icon="download" onClick={() => dl(`/api/hr/reports/${type}${query}${query ? '&' : '?'}format=csv`, `bao-cao-${type}.csv`)}>Xuất CSV</Button>
          </form>
        )}
      </Async>
      <Card>
        <Async state={out}>
          {(o) => (
            <>
              <h3>{o.title}</h3>
              {o.periods && <Muted>Kỳ lương: {o.periods.map((p) => `${p.month} (${p.status === 'locked' ? 'đã chốt' : 'nháp'})`).join(', ') || 'chưa có kỳ đã chốt trong khoảng này'}</Muted>}
              {o.rows.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr>{o.columns.map((c) => <th key={c.key} className={typeof o.total?.[c.key] === 'number' ? 'num' : ''}>{c.label}</th>)}</tr></thead>
                    <tbody>{o.rows.map((r, i) => <tr key={i}>{o.columns.map((c) => cell(r[c.key], c.key))}</tr>)}</tbody>
                    {o.total && <tfoot><tr>{o.columns.map((c) => cell(o.total[c.key], c.key, true))}</tr></tfoot>}
                  </table>
                </div>
              ) : <Empty text="Không có dữ liệu" icon="chart" />}
            </>
          )}
        </Async>
      </Card>
      {canSal && (
        <Card title="Tải nhanh" icon="download">
          <Toolbar>
            <Field label="Tháng BH"><input type="month" value={im} onChange={(e) => setIm(e.target.value)} /></Field>
            <Button variant="ghost" onClick={() => dl(`/api/hr/insurance/statement?month=${im}&format=csv`, `bang-ke-bhxh-${im}.csv`)}>Bảng kê BHXH (CSV)</Button>
            <Field label="Năm thuế"><input type="number" value={ty} min="2020" max="2100" onChange={(e) => setTy(e.target.value)} /></Field>
            <Button variant="ghost" onClick={() => dl(`/api/hr/tax/annual?year=${ty}&format=csv`, `quyet-toan-thue-${ty}.csv`)}>Quyết toán thuế (CSV)</Button>
            <Button variant="ghost" onClick={() => dl(`/api/hr/tax/annual?year=${ty}&format=xml`, `quyet-toan-thue-${ty}.xml`)}>Quyết toán thuế (XML 05/QTT)</Button>
          </Toolbar>
        </Card>
      )}
    </>
  );
}
