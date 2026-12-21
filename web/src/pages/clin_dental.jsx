// Sơ đồ răng & hình vẽ (KB-07): sơ đồ răng FDI theo từng mặt răng, lịch sử tình trạng răng, hình vẽ chú thích trên hình giải phẫu, in.
// Sơ đồ SVG do máy chủ dựng (mỗi mặt răng có data-t, data-s): chèn bằng dangerouslySetInnerHTML (SVG máy chủ tạo, không chứa dữ liệu người dùng
// chưa thoát), bấm chọn bằng một trình xử lý sự kiện ở khung ngoài.
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { date } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Table, Tabs, Toolbar, promptBox, toast } from '../ui/index.js';
import { A } from './clinical/common.js';
import DrawPad from './clinical/DrawPad.jsx';

export default function ClinDental() {
  const { hasRole } = useSession();
  const isDoctor = hasRole('doctor');
  const meta = useApi(`${A}/dental/meta`);
  return <div data-page="clin_dental"><Async state={meta}>{(m) => <Dental meta={m} isDoctor={isDoctor} />}</Async></div>;
}

function Dental({ meta, isDoctor }) {
  const [q, setQ] = useState('');
  const found = useApi(q ? `${A}/records?q=${encodeURIComponent(q)}` : null);
  const queue = useApi(isDoctor ? `${A}/queue?all=1` : null);
  const [S, setS] = useState({ pid: null, patient: '', encId: null });
  const [staged, setStaged] = useState([]);
  const mine = (queue.data || []).filter((x) => x.encounter_id && x.status === 'examining');
  const picked = useRef(false);

  // Mở sẵn lượt khám đầu tiên đang mở (như trang cũ)
  useEffect(() => {
    if (picked.current || !queue.data) return;
    picked.current = true;
    if (mine.length) setS({ pid: mine[0].patient_id, patient: mine[0].full_name, encId: Number(mine[0].encounter_id) });
  }, [queue.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const openPatient = (p) => { setS({ pid: p.id, patient: p.full_name, encId: S.encId }); setStaged([]); };
  const pickEnc = (v) => {
    const x = mine.find((m) => String(m.encounter_id) === v);
    if (!x) { setS((s) => ({ ...s, encId: null })); return; }
    setS({ pid: x.patient_id, patient: x.full_name, encId: Number(x.encounter_id) });
    setStaged([]);
  };

  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setQ(formData(e.currentTarget).q.trim()); }}>
        <input name="q" placeholder="Tìm bệnh nhân: họ tên, mã hoặc số điện thoại" required minLength={2} style={{ minWidth: 300 }} aria-label="Tìm bệnh nhân" />
        <Button variant="pri" type="submit" icon="search">Tìm</Button>
        {isDoctor && (
          <select value={S.encId ?? ''} onChange={(e) => pickEnc(e.target.value)} aria-label="Lượt khám đang mở để ghi nhận">
            <option value="">Chọn lượt khám đang mở để ghi…</option>
            {mine.map((x) => <option key={x.encounter_id} value={x.encounter_id}>{x.code} - {x.full_name}</option>)}
          </select>
        )}
      </form>
      {q && (
        <Async state={found}>
          {(rows) => (
            <Card>
              <Table rows={rows} empty={<Empty text="Không tìm thấy bệnh nhân trong phạm vi của bạn" icon="search" />} columns={[
                { key: 'code', label: 'Mã' },
                { key: 'full_name', label: 'Họ tên', render: (p) => <b>{p.full_name}</b> },
                { key: 'dob', label: 'Ngày sinh' },
                { key: 'act', label: '', render: (p) => <Button icon="eye" iconSize={14} onClick={() => openPatient(p)}>Mở sơ đồ</Button> },
              ]} />
            </Card>
          )}
        </Async>
      )}
      {S.pid
        ? <Work key={S.pid} meta={meta} isDoctor={isDoctor} S={S} staged={staged} setStaged={setStaged} />
        : <Empty text="Tìm bệnh nhân hoặc chọn lượt khám đang mở để xem sơ đồ răng" icon="clipboard-list" />}
    </>
  );
}

function Work({ meta, isDoctor, S, staged, setStaged }) {
  const [dentition, setDentition] = useState('permanent');
  const [sel, setSel] = useState(null);
  const [cond, setCond] = useState(meta.conditions[0].key);
  const d = useApi(`${A}/patients/${S.pid}/dental?dentition=${dentition}`);
  const chartRef = useRef(null);
  const canWrite = isDoctor && S.encId;
  const condLabel = Object.fromEntries(meta.conditions.map((c) => [c.key, c.label]));
  const svg = d.data?.svg;

  // Tô viền mặt răng đang chọn (DOM của sơ đồ do máy chủ dựng nên tô trực tiếp)
  useEffect(() => {
    const root = chartRef.current;
    if (!root) return;
    root.querySelectorAll('[data-t]').forEach((x) => { x.style.stroke = ''; x.style.strokeWidth = ''; });
    if (sel) root.querySelectorAll(`[data-t="${CSS.escape(sel.tooth)}"][data-s="${CSS.escape(sel.surface)}"]`).forEach((x) => { x.style.stroke = 'var(--brand)'; x.style.strokeWidth = '2.5'; });
  }, [sel, svg]);

  const [voidMark] = useAction(async (h) => {
    const reason = await promptBox('Lý do vô hiệu dấu răng này?', { required: true });
    if (!reason) return undefined;
    await api(`${A}/dental/${h.id}/void`, 'POST', { reason });
    return true;
  }, { after: (r) => { if (r) { toast('Đã vô hiệu'); d.reload(); } } });

  const add = (e) => {
    e.preventDefault();
    if (!sel) { toast('Chọn mặt răng trên sơ đồ trước', true); return; }
    const f = formData(e.currentTarget);
    const whole = !!meta.conditions.find((c) => c.key === f.condition)?.whole;
    setStaged((s) => [...s, { tooth: sel.tooth, surface: whole ? 'W' : sel.surface, condition: f.condition, procedure: f.procedure || undefined }]);
  };
  const [saveMarks, saving] = useAction(
    () => api(`${A}/encounters/${S.encId}/dental`, 'POST', { marks: staged }),
    { ok: 'Đã lưu', after: () => { setStaged([]); d.reload(); } },
  );

  return (
    <Async state={d}>
      {(data) => (
        <>
          <Card title={S.patient} icon="clipboard-list">
            <Toolbar>
              <Tabs value={dentition} onChange={setDentition} tabs={[{ key: 'permanent', label: 'Người lớn' }, { key: 'primary', label: 'Trẻ em (răng sữa)' }]} />
              <span className="muted">Bấm vào mặt răng để chọn. Răng cả hàm (mất, nhổ, implant, bọc sứ, điều trị tủy) chọn vạch ngoài răng.</span>
            </Toolbar>
            <div
              ref={chartRef}
              style={{ overflowX: 'auto' }}
              onClick={(e) => { const n = e.target.closest?.('[data-t]'); if (n) setSel({ tooth: n.dataset.t, surface: n.dataset.s }); }}
              dangerouslySetInnerHTML={{ __html: data.svg }}
            />
            {canWrite ? (
              <>
                <form onSubmit={add} style={{ marginTop: 8 }}>
                  <FormGrid>
                    <Field label="Răng - mặt"><input readOnly placeholder="Chưa chọn" value={sel ? `${sel.tooth} - ${meta.surfaces[sel.surface]}` : ''} /></Field>
                    <Field label="Tình trạng">
                      <select name="condition" value={cond} onChange={(e) => setCond(e.target.value)}>
                        {meta.conditions.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                      </select>
                    </Field>
                    <Field label="Thủ thuật / ghi chú"><input name="procedure" maxLength={200} /></Field>
                    <div className="toolbar" style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" iconSize={14}>Thêm vào danh sách</Button></div>
                  </FormGrid>
                </form>
                {staged.length > 0 && (
                  <>
                    <Table rows={staged} rowKey={(_, i) => i} columns={[
                      { key: 'tooth', label: 'Răng' },
                      { key: 'surface', label: 'Mặt', render: (m) => meta.surfaces[m.surface] },
                      { key: 'condition', label: 'Tình trạng', render: (m) => condLabel[m.condition] },
                      { key: 'rm', label: '', render: (_, i) => <Button variant="ghost" iconOnly icon="x" iconSize={14} title="Bỏ dòng" onClick={() => setStaged((s) => s.filter((__, j) => j !== i))} /> },
                    ]} />
                    <div className="toolbar"><Button variant="pri" icon="save" busy={saving} onClick={saveMarks}>Lưu {staged.length} dấu vào bệnh án</Button></div>
                  </>
                )}
              </>
            ) : <p className="muted">{isDoctor ? 'Chọn một lượt khám đang mở ở trên để ghi nhận tình trạng răng.' : 'Chỉ bác sĩ được ghi nhận.'}</p>}
          </Card>
          <Card title="Lịch sử tình trạng răng">
            <Table rows={data.history} empty={<Empty text="Chưa có ghi nhận tình trạng răng" icon="clipboard-list" />}
              rowClass={(h) => (h.voided_at ? 'voided' : '')}
              columns={[
                { key: 'at', label: 'Lúc', render: (h) => <span style={h.voided_at ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>{String(h.at).slice(0, 16)}</span> },
                { key: 'tooth', label: 'Răng' },
                { key: 'surface', label: 'Mặt', render: (h) => meta.surfaces[h.surface] },
                { key: 'condition', label: 'Tình trạng', render: (h) => condLabel[h.condition] },
                { key: 'note', label: 'Ghi chú', render: (h) => h.procedure_note || h.note || '' },
                { key: 'by_name', label: 'Người ghi' },
                { key: 'act', label: '', render: (h) => (!h.voided_at && isDoctor
                  ? <Button variant="ghost" iconOnly icon="x" iconSize={14} title="Vô hiệu dấu này" onClick={() => voidMark(h)} />
                  : (h.void_reason || '')) },
              ]} />
          </Card>
          {(S.encId || isDoctor) && <Drawings meta={meta} encId={S.encId} key={S.encId ?? 'none'} />}
        </>
      )}
    </Async>
  );
}

function Drawings({ meta, encId }) {
  const list = useApi(encId ? `${A}/encounters/${encId}/drawings` : null);
  return (
    <Card title="Hình vẽ minh họa trong bệnh án" icon="edit">
      {encId ? <DrawPad meta={meta} encId={encId} onSaved={list.reload} /> : <p className="muted">Chọn lượt khám đang mở để vẽ.</p>}
      <div className="toolbar" style={{ marginTop: 10 }}>
        {(list.data || []).map((x) => (
          <figure key={x.id} style={{ margin: 0, maxWidth: 160 }}>
            {/* svg do máy chủ dựng từ nét vẽ đã kiểm tra khi lưu */}
            <div dangerouslySetInnerHTML={{ __html: x.svg }} />
            <figcaption className="muted">{x.title || x.base_label}<br />{x.by_name || ''}</figcaption>
          </figure>
        ))}
      </div>
      {encId && (
        <a href={`${A}/encounters/${encId}/dental/print`} target="_blank" rel="noopener">
          <Button variant="ghost" icon="printer" iconSize={14}>In sơ đồ và hình vẽ</Button>
        </a>
      )}
    </Card>
  );
}
