// Báo cáo chuyên môn (KB-29): số liệu khám và điều trị theo khoảng ngày, chi nhánh, bác sĩ; xuất CSV (mở bằng Excel) và bản in (PDF qua in trình duyệt).
import { useState } from 'react';
import { downloadUrl } from '../lib/download.js';
import { qs, today } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Stat, Stats } from '../ui/index.js';
import { A } from './clinical/common.js';

const pct = (v) => (v == null ? '—' : `${v}%`);

function Bar({ n, max }) {
  return (
    <div style={{ background: 'var(--brand-soft)', borderRadius: 4, height: 8, minWidth: 60 }}>
      <div style={{ background: 'var(--brand)', height: 8, borderRadius: 4, width: `${max ? Math.round((n / max) * 100) : 0}%` }} />
    </div>
  );
}

// Bảng rút gọn: [nhãn, số, thanh tỷ lệ (tùy chọn)]
function Mini({ title, rows, max, empty, icon }) {
  return (
    <Card title={title}>
      {rows.length ? (
        <table style={{ width: '100%' }}>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.label}</td>
                <td className="num">{r.n}</td>
                {max != null && <td style={{ width: 90 }}><Bar n={r.bar} max={max} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty text={empty} icon={icon} />}
    </Card>
  );
}

export default function ClinReports() {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const [f, setF] = useState({ from: today().slice(0, 8) + '01', to: today(), branch_id: '', doctor_id: '' });
  const doctors = useApi(isMgr ? '/api/users/lookup?role=doctor' : null);
  const q = (extra = {}) => qs({ from: f.from, to: f.to, branch_id: f.branch_id, doctor_id: isMgr ? f.doctor_id : '', ...extra });
  const st = useApi(`${A}/reports/summary${q()}`);
  const dl = (extra, name) => downloadUrl(`${A}/reports/summary${q(extra)}`, name).catch(() => {});

  return (
    <div data-page="clin_reports">
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setF(formData(e.currentTarget)); }}>
        <Field label="Từ"><input type="date" name="from" defaultValue={f.from} required /></Field>
        <Field label="Đến"><input type="date" name="to" defaultValue={f.to} required /></Field>
        <Field label="Chi nhánh"><input type="number" name="branch_id" min={1} defaultValue={f.branch_id ?? ''} placeholder="Tất cả" style={{ width: 110 }} /></Field>
        {isMgr && (
          <Field label="Bác sĩ">
            <select name="doctor_id" defaultValue={f.doctor_id ?? ''}>
              <option value="">Tất cả</option>
              {(doctors.data || []).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
            </select>
          </Field>
        )}
        <Button variant="pri" type="submit" icon="filter">Xem</Button>
        <span className="grow" />
        <Button variant="ghost" icon="download" iconSize={14} onClick={() => dl({ format: 'csv' }, 'bao-cao-chuyen-mon.csv')}>Excel (CSV)</Button>
        <Button variant="ghost" icon="download" iconSize={14} onClick={() => dl({ format: 'csv', detail: 1 }, 'bao-cao-chi-tiet.csv')}>Chi tiết từng lượt</Button>
        <a href={`${A}/reports/summary${q({ format: 'html' })}`} target="_blank" rel="noopener"><Button variant="ghost" icon="printer" iconSize={14}>In / PDF</Button></a>
      </form>
      <Async state={st}>
        {(r) => {
          const t = r.totals, maxI = Math.max(1, ...r.top_icd.map((x) => x.n)), maxD = Math.max(1, ...r.top_drugs.map((x) => x.rx));
          return (
            <>
              <Stats>
                <Stat label="Lượt khám hoàn tất" value={t.encounters} />
                <Stat label="Bệnh nhân" value={t.patients} />
                <Stat label="Đơn thuốc" value={t.prescriptions} />
                <Stat label="Thời gian khám TB" value={t.avg_exam_minutes == null ? '—' : t.avg_exam_minutes + ' phút'} />
                <Stat label="Đơn có kháng sinh" value={pct(r.antibiotic.rate)} />
                <Stat label="Đơn có cảnh báo bị bỏ qua" value={pct(r.ignored_alerts.rate)} />
                <Stat label="Bệnh mạn tính đạt mục tiêu" value={pct(r.chronic.at_goal_rate)} />
              </Stats>
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
                <Mini title="Top bệnh ICD-10" icon="chart" empty="Chưa có dữ liệu" max={maxI}
                  rows={r.top_icd.map((x) => ({ label: <><b>{x.icd}</b> {x.name || ''}</>, n: x.n, bar: x.n }))} />
                <Mini title="Thuốc kê nhiều nhất" icon="pill" empty="Chưa có dữ liệu" max={maxD}
                  rows={r.top_drugs.map((x) => ({ label: <>{x.name} <span className="muted">{x.active_ingredient}</span></>, n: `${x.rx} đơn`, bar: x.rx }))} />
                <Mini title="Theo bác sĩ" icon="users" empty="Chưa có dữ liệu" rows={r.by_doctor.map((x) => ({ label: x.name, n: x.n }))} />
                <Mini title="Theo chuyên khoa" icon="stethoscope" empty="Chưa có dữ liệu" rows={r.by_specialty.map((x) => ({ label: x.specialty, n: x.n }))} />
                <Mini title="Theo chương ICD-10" icon="list-ordered" empty="Chưa có dữ liệu" rows={r.icd_chapters.map((x) => ({ label: x.chapter, n: x.n }))} />
              </div>
              <p className="muted">{r.note}</p>
            </>
          );
        }}
      </Async>
    </div>
  );
}
