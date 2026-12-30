// Xét nghiệm & CĐHA: kỹ thuật viên nhận mẫu, nhập/trả kết quả; bác sĩ xem kết quả và cảnh báo nguy kịch.
// Khoảng tham chiếu bỏ trống sẽ được điền theo giới và tuổi của bệnh nhân.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { date, qs } from '../lib/format.js';
import { useAction, useApi, useDebounced } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Icon, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../ui/index.js';
import { A } from './clinical/common.js';

const LAB = `${A}/lab`;
const STAGES = { ordered: 'Chờ lấy mẫu', collected: 'Đã lấy mẫu', in_progress: 'Đang làm', resulted: 'Chờ duyệt', approved: 'Đã trả kết quả' };
const FLAG = { N: '', L: '↓ thấp', H: '↑ cao', LL: '↓↓ NGUY KỊCH', HH: '↑↑ NGUY KỊCH', A: 'bất thường' };
const GENDER = { male: 'Nam', female: 'Nữ', other: 'Khác', M: 'Nam', F: 'Nữ' };

// Thao tác lâm sàng cần máy chủ xác nhận: chặn ngay khi offline, không xếp hàng.
const needNet = (what) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    toast(`Cần có mạng để ${what}`, true);
    return false;
  }
  return true;
};

export default function ClinLab() {
  const { hasRole } = useSession();
  const tech = hasRole('technician'), doctor = hasRole('doctor');
  const [f, setF] = useState({ date: '', stage: '', category: '' });
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 400);
  const [panel, setPanel] = useState(null);   // { mode: 'mwl' | 'result' | 'view', id, cat, correct }
  const rows = useApi(`${LAB}/worklist${qs({ ...f, mine: tech && mine ? 1 : '', q: dq })}`);
  const alerts = useApi(doctor ? `${LAB}/alerts?open=1` : null);
  const after = () => { rows.reload(); if (doctor) alerts.reload(); };

  const [act] = useAction(async (fn) => fn(), { after });
  const collect = (o) => act(async () => { if (!needNet('nhận mẫu')) return null; const r = await api(`${LAB}/${o.id}/collect`, 'POST', {}); toast(`Đã nhận mẫu ${r.sample_code}`); });
  const start = (o) => act(async () => { if (!needNet('bắt đầu')) return null; return api(`${LAB}/${o.id}/start`, 'POST', {}); });
  const approve = (o) => act(async () => { if (!needNet('duyệt kết quả')) return null; await api(`${LAB}/${o.id}/approve`, 'POST', {}); toast('Đã duyệt'); });
  const ack = (a) => act(async () => { if (!needNet('xác nhận cảnh báo')) return null; return api(`${LAB}/alerts/${a.id}/ack`, 'POST', {}); });

  return (
    <div data-page="clin_lab">
      {(alerts.data || []).length > 0 && (
        <div className="card" role="alert" style={{ borderLeft: '4px solid var(--bad)', background: 'var(--bad-bg)' }}>
          <h3 className="inline" style={{ color: 'var(--bad)' }}><Icon name="alert-triangle" /> Kết quả nguy kịch cần xử trí</h3>
          {alerts.data.map((a) => (
            <p key={a.id} style={{ margin: '4px 0' }}>
              <b>{a.message}</b> <Button variant="ghost" icon="check" iconSize={14} onClick={() => ack(a)}>Đã xem</Button>
            </p>
          ))}
        </div>
      )}
      <Async state={rows}>
        {(list) => {
          const cnt = (s) => list.filter((o) => o.stage === s).length;
          return (
            <>
              <Stats>
                <Stat label="Chờ lấy mẫu" value={cnt('ordered')} />
                <Stat label="Đang thực hiện" value={cnt('collected') + cnt('in_progress')} />
                <Stat label="Chờ duyệt" value={cnt('resulted')} />
                <Stat label="Đã trả kết quả" value={cnt('approved')} />
              </Stats>
              <Toolbar>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên, mã BN, dịch vụ, mã mẫu" style={{ minWidth: 240 }} aria-label="Tìm" />
                <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Ngày chỉ định" />
                <Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })} options={STAGES} placeholder="Mọi trạng thái" aria-label="Trạng thái" />
                <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={{ lab: 'Xét nghiệm', imaging: 'CĐHA' }} placeholder="Xét nghiệm + CĐHA" aria-label="Nhóm" />
                <Button variant="ghost" icon="refresh" onClick={rows.reload}>Làm mới</Button>
                {tech && (
                  <label className="inline" style={{ gap: 6 }}>
                    <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} data-f="mine" /> Chỉ việc của tôi
                  </label>
                )}
                <span className="grow" />
                <Button variant="ghost" icon="scan" onClick={() => setPanel({ mode: 'mwl' })}>Danh sách chờ chụp (DICOM, mô phỏng)</Button>
              </Toolbar>
              <Card>
                <Table rows={list} empty={<Empty text="Không có chỉ định phù hợp" icon="flask" />} columns={[
                  { key: 'patient_code', label: 'Mã BN' },
                  { key: 'full_name', label: 'Họ tên', render: (o) => <b>{o.full_name}</b> },
                  { key: 'birth_year', label: 'Năm sinh', num: true },
                  { key: 'gender', label: 'Giới', render: (o) => GENDER[o.gender] || '' },
                  { key: 'service_name', label: 'Chỉ định', render: (o) => <>{o.service_name} <span className="muted">{o.category === 'imaging' ? 'CĐHA' : 'XN'}</span></> },
                  { key: 'note', label: 'Ghi chú / CĐ sơ bộ', render: (o) => [o.order_note, o.dx_hint].filter(Boolean).join(' · ') },
                  { key: 'sample_code', label: 'Mã vạch', render: (o) => o.sample_code || o.order_barcode || '' },
                  { key: 'stage', label: 'Trạng thái', render: (o) => <Tag tone={o.critical ? 'bad' : o.stage === 'approved' ? 'ok' : 'warn'}>{STAGES[o.stage] || o.stage}</Tag> },
                  { key: 'act', label: '', render: (o) => (
                    <>
                      {tech && o.stage === 'ordered' && <Button icon="flask" iconSize={14} onClick={() => collect(o)} data-act="collect">Nhận mẫu</Button>}
                      {tech && o.stage === 'collected' && <Button icon="timer" iconSize={14} onClick={() => start(o)} data-act="start">Bắt đầu</Button>}
                      {tech && ['collected', 'in_progress', 'resulted'].includes(o.stage) && <Button variant="pri" icon="edit" iconSize={14} onClick={() => setPanel({ mode: 'result', id: o.id, cat: o.category })} data-act="enter">Nhập kết quả</Button>}
                      {tech && o.stage === 'resulted' && o.can_approve && <Button icon="check" iconSize={14} onClick={() => approve(o)} data-act="approve">Duyệt</Button>}
                      {tech && o.stage === 'resulted' && o.is_enterer && <span className="muted" data-role="self-approve-note">Người khác duyệt</span>}
                      {o.stage === 'approved' && <Button icon="eye" iconSize={14} onClick={() => setPanel({ mode: 'view', id: o.id })} data-act="view">Xem</Button>}
                    </>
                  ) },
                ]} />
              </Card>
            </>
          );
        }}
      </Async>
      {panel?.mode === 'mwl' && <Mwl />}
      {panel?.mode === 'result' && <ResultForm key={`${panel.id}:${panel.correct ? 1 : 0}`} id={panel.id} cat={panel.cat} correct={panel.correct} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); after(); }} needNet={needNet} />}
      {panel?.mode === 'view' && <View key={panel.id} id={panel.id} tech={tech} onCorrect={(cat) => setPanel({ mode: 'result', id: panel.id, cat, correct: true })} />}
    </div>
  );
}

function Mwl() {
  const st = useApi(`${A}/imaging/mwl`);
  return (
    <Async state={st}>
      {(r) => (
        <Card title="Danh sách chờ chụp (DICOM Modality Worklist)" icon="scan" actions={<Tag tone="warn">mô phỏng</Tag>}>
          <p className="muted" style={{ marginTop: 0 }}>{r.note}</p>
          <Table rows={r.items} rowKey="AccessionNumber" empty={<Empty text="Không có chỉ định chờ chụp" icon="scan" />} columns={[
            { key: 'AccessionNumber', label: 'Mã tiếp nhận' },
            { key: 'PatientName', label: 'Bệnh nhân', render: (i) => <>{i.PatientName} <span className="muted">{i.PatientID}</span></> },
            { key: 'PatientBirthDate', label: 'Sinh' },
            { key: 'PatientSex', label: 'Giới' },
            { key: 'Modality', label: 'Máy' },
            { key: 'RequestedProcedureDescription', label: 'Chỉ định' },
            { key: 'ReasonForTheRequestedProcedure', label: 'Lý do chụp' },
          ]} />
        </Card>
      )}
    </Async>
  );
}

const VAL_COLS = [['name', 'Chỉ số'], ['value', 'Giá trị'], ['unit', 'Đơn vị'], ['ref_low', 'Tham chiếu thấp'], ['ref_high', 'Tham chiếu cao'], ['crit_low', 'Nguy kịch thấp'], ['crit_high', 'Nguy kịch cao']];
let rowSeq = 0;
const blankRow = () => ({ _k: ++rowSeq, name: '', value: '', unit: '', ref_low: '', ref_high: '', crit_low: '', crit_high: '' });

function ResultForm({ id, cat, correct, onClose, onSaved, needNet }) {
  const [rows, setRows] = useState(() => [blankRow()]);
  const [save, saving] = useAction(async (fm) => {
    if (!needNet(correct ? 'sửa kết quả' : 'lưu kết quả')) return null;
    const body = { conclusion: fm.elements.conclusion.value, description: fm.elements.description?.value };
    if (correct) body.reason = fm.elements.reason.value;
    if (cat === 'lab') body.values = rows.filter((v) => v.name).map(({ _k, ...v }) => v);
    await api(`${LAB}/${id}/${correct ? 'correct' : 'result'}`, 'POST', body);
    toast('Đã lưu');
    return true;
  }, { after: (r) => { if (r) onSaved(); } });
  const setCell = (k, name, v) => setRows((rs) => rs.map((r) => (r._k === k ? { ...r, [name]: v } : r)));
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save(e.currentTarget); }}>
      <h3 className="inline"><Icon name="edit" /> {correct ? 'Bản đính chính' : 'Nhập kết quả'}</h3>
      {correct && <Field label="Lý do đính chính"><input name="reason" required style={{ width: '100%' }} /></Field>}
      {cat === 'lab' ? (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr>{VAL_COLS.map(([k, l]) => <th key={k}>{l}</th>)}<th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._k}>
                    {VAL_COLS.map(([k, l], i) => (
                      <td key={k}>
                        <input value={r[k]} onChange={(e) => setCell(r._k, k, e.target.value)} aria-label={l}
                          {...(i >= 3 ? { type: 'number', step: 'any' } : {})} style={{ width: i === 0 ? 150 : 84 }} />
                      </td>
                    ))}
                    <td><Button variant="ghost" iconOnly icon="trash" iconSize={14} title="Bỏ dòng" onClick={() => setRows((rs) => rs.filter((x) => x._k !== r._k))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="toolbar" style={{ margin: '8px 0' }}>
            <Button icon="plus" iconSize={14} onClick={() => setRows((rs) => [...rs, blankRow()])}>Thêm chỉ số</Button>
            <span className="muted">Bỏ trống khoảng tham chiếu để hệ thống điền theo giới và tuổi (nếu có trong danh mục).</span>
          </div>
        </>
      ) : <Field label="Mô tả"><textarea name="description" placeholder="Mô tả hình ảnh" /></Field>}
      <Field label={`Kết luận${cat === 'imaging' ? ' (bắt buộc)' : ''}`}><textarea name="conclusion" required={cat === 'imaging'} /></Field>
      <div className="toolbar" style={{ margin: '8px 0 0' }}>
        <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu kết quả</Button>
        <Button variant="ghost" onClick={onClose}>Hủy</Button>
      </div>
    </form>
  );
}

function View({ id, tech, onCorrect }) {
  const st = useApi(`${LAB}/${id}`);
  return (
    <Async state={st}>
      {(o) => (
        <Card>
          <h3 className="inline"><Icon name="file-medical" /> {o.service_name} — {o.full_name} <span className="muted">({o.sample_code || o.order_barcode || ''})</span></h3>
          {(o.values || []).length > 0 && (
            <Table rows={o.values} rowKey={(v, i) => i} columns={[
              { key: 'name', label: 'Chỉ số' },
              { key: 'value', label: 'Kết quả', num: true, render: (v) => <b style={v.flag !== 'N' ? { color: 'var(--bad)' } : undefined}>{v.value}</b> },
              { key: 'unit', label: 'Đơn vị' },
              { key: 'ref', label: 'Tham chiếu', render: (v) => `${v.ref_low ?? ''} - ${v.ref_high ?? ''}` },
              { key: 'flag', label: 'Cờ', render: (v) => (v.flag === 'N' ? '' : <Tag tone={v.flag.length === 2 ? 'bad' : 'warn'}>{FLAG[v.flag]}</Tag>) },
            ]} />
          )}
          {o.description && <p>{o.description}</p>}
          {o.conclusion && <p><b>Kết luận:</b> {o.conclusion}</p>}
          {o.result_text && <p>{o.result_text}</p>}
          {(o.corrections || []).map((c, i) => <p key={i} className="muted">Đính chính {date(c.at)} bởi {c.by_name}: {c.reason}</p>)}
          {tech && o.stage === 'approved' && (
            <div className="toolbar" style={{ margin: '8px 0 0' }}><Button icon="edit" iconSize={14} onClick={() => onCorrect(o.category)}>Đính chính</Button></div>
          )}
        </Card>
      )}
    </Async>
  );
}
