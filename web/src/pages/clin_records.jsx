// Tra cứu bệnh án: tìm bệnh nhân, dòng thời gian khám (lọc ICD-10/ngày), bệnh mạn tính, báo cáo tái khám đúng hẹn.
// Mỗi lần xem hồ sơ được ghi nhật ký; ngoài phạm vi được xem thì dùng "truy cập khẩn cấp" (bắt buộc lý do).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { date, qs } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, ErrorBox, Field, Icon, Stat, Stats, Table, Tabs, Tag } from '../ui/index.js';
import ChronicPanel from './clinical/ChronicPanel.jsx';
import { A, ENC_STATUS, inlineLabel } from './clinical/common.js';

export default function ClinRecords() {
  const [tab, setTab] = useState('search');
  return (
    <div data-page="clin_records">
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'search', label: 'Tra cứu', icon: 'search' }, { key: 'report', label: 'Tái khám đúng hẹn', icon: 'chart' }]} />
      {tab === 'search' ? <SearchTab /> : <AdherenceTab />}
    </div>
  );
}

function SearchTab() {
  const [q, setQ] = useState('');
  const [pid, setPid] = useState(null);
  const rows = useApi(q ? `${A}/records${qs({ q })}` : null);
  if (pid) return <Timeline pid={pid} onBack={() => setPid(null)} />;
  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setQ(formData(e.currentTarget).q.trim()); }}>
        <input name="q" placeholder="Họ tên, mã bệnh nhân hoặc số điện thoại" required minLength={2} style={{ minWidth: 300 }} aria-label="Tìm bệnh nhân" />
        <Button variant="pri" type="submit" icon="search">Tìm</Button>
      </form>
      {q && (
        <Async state={rows}>
          {(list) => (
            <Card>
              <Table rows={list} empty={<Empty text="Không thấy bệnh nhân phù hợp" icon="search" />} columns={[
                { key: 'code', label: 'Mã' },
                { key: 'full_name', label: 'Họ tên', render: (p) => <b>{p.full_name}</b> },
                { key: 'dob', label: 'Ngày sinh' },
                { key: 'phone', label: 'Điện thoại', render: (p) => (
                  <>
                    {p.phone}
                    {p.region_id && p.records_visible === false && (
                      <> <Tag tone="warn" title="Khu vực khác chỉ liên kết phần bệnh nhân: xem bệnh án cần truy cập khẩn cấp">KV{p.region_id}: chưa chia sẻ bệnh án</Tag></>
                    )}
                  </>
                ) },
                { key: 'act', label: '', render: (p) => <Button icon="eye" iconSize={14} onClick={() => setPid(p.id)}>Xem hồ sơ</Button> },
              ]} />
            </Card>
          )}
        </Async>
      )}
    </>
  );
}

// Ngoài phạm vi điều trị/ca chờ cùng chi nhánh: chỉ xem qua "truy cập khẩn cấp" (bắt buộc lý do, có hạn, ghi nhật ký mức cao).
function BreakGlass({ pid, onGranted, onBack }) {
  const [go, busy] = useAction(
    (reason) => api(`${A}/break-glass`, 'POST', { patient_id: Number(pid), reason }),
    { ok: (r) => 'Đã cấp quyền đến ' + String(r.expires_at).replace('T', ' ').slice(0, 16) + ' (UTC)', after: onGranted },
  );
  return (
    <>
      <div className="toolbar"><Button variant="ghost" icon="arrow-left" onClick={onBack}>Quay lại danh sách</Button></div>
      <form className="card" style={{ borderLeft: '4px solid var(--bad)' }} onSubmit={(e) => { e.preventDefault(); go(formData(e.currentTarget).reason); }}>
        <h3 className="inline"><Icon name="alert-triangle" /> Truy cập khẩn cấp</h3>
        <p className="muted">Bạn không thuộc nhóm được xem hồ sơ này. Nếu khẩn cấp, nhập lý do; việc truy cập được ghi nhật ký mức cao và quản lý sẽ xem lại.</p>
        <textarea name="reason" placeholder="Lý do truy cập khẩn cấp (tối thiểu 15 ký tự)" required minLength={15} aria-label="Lý do truy cập khẩn cấp" />
        <div className="toolbar" style={{ margin: '8px 0 0' }}>
          <Button variant="danger" type="submit" icon="alert-triangle" busy={busy}>Xác nhận truy cập khẩn cấp</Button>
        </div>
      </form>
    </>
  );
}

function Timeline({ pid, onBack }) {
  const [f, setF] = useState({});
  const st = useApi(`${A}/records/${pid}${qs(f)}`);
  if (st.error && st.data === undefined) {
    if (st.error.status === 403) return <BreakGlass pid={pid} onGranted={st.reload} onBack={onBack} />;
    return <><div className="toolbar"><Button variant="ghost" icon="arrow-left" onClick={onBack}>Quay lại danh sách</Button></div><ErrorBox error={st.error} retry={st.reload} /></>;
  }
  return (
    <Async state={st}>
      {(d) => {
        const p = d.patient;
        return (
          <>
            <div className="card" style={{ borderLeft: `4px solid ${p.allergy ? 'var(--bad)' : 'var(--ok)'}` }}>
              <div className="toolbar" style={{ margin: 0 }}>
                <h3 className="inline" style={{ margin: 0 }}><Icon name="user" /> {p.full_name} <span className="muted">{p.code} · {p.dob}</span></h3>
                <span className="grow" />
                <Button variant="ghost" icon="arrow-left" onClick={onBack}>Quay lại danh sách</Button>
              </div>
              {p.allergy
                ? <p style={{ margin: '6px 0 0', color: 'var(--bad)', fontWeight: 700 }}><Icon name="alert-triangle" /> DỊ ỨNG: {p.allergy}</p>
                : <p className="muted" style={{ margin: '6px 0 0' }}>Chưa ghi nhận dị ứng.</p>}
              {p.medical_history && <p className="muted" style={{ margin: '4px 0 0' }}>Tiền sử: {p.medical_history}</p>}
            </div>
            <ChronicPanel pid={pid} />
            <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setF(formData(e.currentTarget)); }}>
              <input name="icd" placeholder="Lọc theo mã ICD-10 (vd. I10)" defaultValue={f.icd || ''} style={{ width: 190 }} aria-label="Mã ICD-10" />
              <Field label="Từ" style={inlineLabel} className="muted"><input name="from" type="date" defaultValue={f.from || ''} /></Field>
              <Field label="Đến" style={inlineLabel} className="muted"><input name="to" type="date" defaultValue={f.to || ''} /></Field>
              <Button type="submit" icon="filter">Lọc</Button>
            </form>
            {d.encounters.length ? d.encounters.map((e) => (
              <div className="card" key={e.id}>
                <div className="toolbar" style={{ margin: '0 0 6px' }}>
                  <b>{date(e.registered_at)}</b>
                  <span>{e.doctor_name}</span>
                  <Tag tone={e.status === 'signed' || e.status === 'completed' ? 'ok' : 'warn'}>{ENC_STATUS[e.status] || e.status}</Tag>
                  {e.copied_from && <Tag tone="warn" title="Có nội dung sao chép từ lượt khám trước">có nội dung sao chép</Tag>}
                  <span className="grow" />
                  <a href={`${A}/encounters/${e.id}/print`} target="_blank" rel="noopener"><Icon name="printer" size={14} /> In bệnh án</a>
                </div>
                <p style={{ margin: '2px 0' }}>
                  <b>{e.dx_primary_icd}</b> {e.dx_primary_text}{' '}
                  {(e.dx_secondary || []).map((x, i) => <span key={i}><Tag>{x.icd}</Tag>{' '}</span>)}
                </p>
                {e.reason && <p className="muted" style={{ margin: '2px 0' }}>Lý do: {e.reason}</p>}
                {e.conclusion && <p style={{ margin: '2px 0' }}>{e.conclusion}</p>}
                <p className="muted" style={{ margin: '2px 0' }}>
                  Đơn: {e.prescriptions.length
                    ? e.prescriptions.map((r, i) => <span key={r.id}>{i > 0 && ', '}<a href={`${A}/prescriptions/${r.id}/print`} target="_blank" rel="noopener">{r.code}</a></span>)
                    : '—'}
                  {' '}· CLS: {e.orders.map((o) => o.service_name).join(', ') || '—'}
                </p>
              </div>
            )) : <div className="card"><Empty text="Không có bệnh án phù hợp bộ lọc" icon="file-medical" /></div>}
          </>
        );
      }}
    </Async>
  );
}

const pctText = (v) => (v == null ? '—' : v + '%');

function AdherenceTab() {
  const [f, setF] = useState({});
  const st = useApi(`${A}/reports/followup-adherence${qs(f)}`);
  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setF(formData(e.currentTarget)); }}>
        <Field label="Từ" style={inlineLabel} className="muted"><input name="from" type="date" /></Field>
        <Field label="Đến" style={inlineLabel} className="muted"><input name="to" type="date" /></Field>
        <Button variant="pri" type="submit" icon="chart">Xem báo cáo</Button>
      </form>
      <Async state={st}>
        {(r) => (
          <>
            <Stats>
              <Stat label="Lượt có hẹn tái khám" value={r.total} />
              <Stat label="Tái khám đúng hẹn" value={r.on_time} />
              <Stat label="Tỷ lệ đúng hẹn" value={pctText(r.rate)} />
            </Stats>
            <Card>
              {r.by_disease.length ? (
                <>
                  <Table rows={r.by_disease} rowKey="icd" columns={[
                    { key: 'icd', label: 'Bệnh (ICD-10)', render: (x) => <><b>{x.icd}</b> {x.name}</> },
                    { key: 'total', label: 'Có hẹn', num: true },
                    { key: 'on_time', label: 'Đúng hẹn', num: true },
                    { key: 'late', label: 'Trễ', num: true },
                    { key: 'missed', label: 'Bỏ hẹn', num: true },
                    { key: 'pending', label: 'Đang chờ', num: true },
                    { key: 'rate', label: 'Tỷ lệ', num: true, render: (x) => pctText(x.rate) },
                  ]} />
                  <p className="muted">Đúng hẹn: quay lại không quá {r.grace_days} ngày sau ngày hẹn. Nhắc tái khám do lễ tân gửi theo ngày hẹn bác sĩ ghi.</p>
                </>
              ) : <Empty text="Chưa có lượt khám hẹn tái khám trong khoảng này" icon="calendar-check" />}
            </Card>
          </>
        )}
      </Async>
    </>
  );
}
