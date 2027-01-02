// Phiếu khám của một lượt khám: tải dữ liệu, giữ trạng thái chỉnh sửa, tự lưu nháp (localStorage như trang cũ, mỗi 30 giây),
// lưu bệnh án, kết thúc khám. Mỗi thẻ nằm trong tệp riêng của thư mục này.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useApi, useInterval } from '../../lib/hooks.js';
import { Button, Card, ErrorBox, Icon, Loading, confirmBox, toast } from '../../ui/index.js';
import { A, VITALS, draftKey, numOrNull } from './common.js';
import { DiagnosisCard, SystemsCard, TemplateCard } from './ExamTemplateDx.jsx';
import { FootBar, RevisionsCard } from './FootRevisions.jsx';
import { AttachCard, DocsCard, OrdersCard } from './OrdersDocsFiles.jsx';
import ExternalSummary from './ExternalSummary.jsx';
import PatientCard from './PatientCard.jsx';
import PrescriptionCard from './Prescription.jsx';
import VoiceScribe from './VoiceScribe.jsx';
import { ConclusionCard, HistoryCard, VitalsCard } from './VitalsHistory.jsx';
import s from './exam.module.css';

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function initialDoc(e) {
  return {
    reason: e.reason || '', history: e.history || '', conclusion: e.conclusion || '', disposition: e.disposition || '', followup_date: e.followup_date || '',
    exam: { ...(e.exam_json || {}) }, form: { ...(e.form_data || {}) }, tpl: e.form_template || null,
    dx: { icd: e.dx_primary_icd || '', text: e.dx_primary_text || '' }, sec: [...(e.dx_secondary || [])], pregnancy: e.pregnancy || '',
  };
}
const readDraft = (id) => { try { return JSON.parse(localStorage.getItem(draftKey(id)) || 'null'); } catch { return null; } };
const dropDraft = (id) => { try { localStorage.removeItem(draftKey(id)); } catch { /* bỏ qua */ } };

// Trường kiểu số của mẫu được giữ dạng chuỗi khi gõ, đổi sang số khi lưu
function formForSave(form, tpl) {
  const out = { ...form };
  for (const f of tpl?.fields || []) if (f.type === 'number' && out[f.key] !== undefined && out[f.key] !== '') out[f.key] = Number(out[f.key]);
  return out;
}

function Exam({ d, lists, reload, onChanged }) {
  const e = d.encounter, lock = d.locked, id = e.id;
  const female = (d.patient.gender === 'female' || d.patient.gender === 'F') && d.patient.age_months >= 120 && d.patient.age_months <= 660;
  const [doc, setDoc] = useState(() => initialDoc(e));
  const [vit, setVit] = useState(() => Object.fromEntries(VITALS.map(([k]) => [k, e.vitals?.[k] ?? ''])));
  const [savedVit, setSavedVit] = useState(e.vitals || {});
  const [patient, setPatient] = useState(d.patient);
  const [draft, setDraft] = useState(null);
  const [showRev, setShowRev] = useState(false);
  const [savedAt, setSavedAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [vbusy, setVbusy] = useState(false);
  const dirty = useRef(false);
  const ref = useRef({});
  ref.current = { doc, vit, savedVit };

  const patch = (p) => { dirty.current = true; setDoc((x) => ({ ...x, ...p })); };

  // Bản nháp: ghi mỗi khi người dùng sửa; hỏi khôi phục khi mở lại phiếu chưa lưu
  useEffect(() => {
    if (lock || !dirty.current) return;
    try {
      localStorage.setItem(draftKey(id), JSON.stringify({ t: Date.now(), basic: { reason: doc.reason, history: doc.history }, exam: doc.exam, form: doc.form, tpl: doc.tpl?.id ?? null, dx: doc.dx, sec: doc.sec }));
    } catch { /* đầy bộ nhớ: bỏ qua */ }
  }, [doc, id, lock]);
  useEffect(() => {
    if (lock) return;
    const dr = readDraft(id);
    if (!dr) return;
    const cur = initialDoc(e);
    if (sameJson(dr.basic, { reason: cur.reason, history: cur.history }) && sameJson(dr.exam, cur.exam) && sameJson(dr.form, cur.form)) return;
    setDraft(dr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const restore = () => {
    const t = lists.tpls.find((x) => x.id === draft.tpl);
    patch({ ...(draft.basic || {}), exam: draft.exam || {}, form: draft.form || {}, dx: draft.dx || doc.dx, sec: draft.sec || [], tpl: t ? { ...t } : doc.tpl });
    setDraft(null);
    toast('Đã khôi phục bản nháp');
  };
  const discard = () => { dropDraft(id); setDraft(null); };

  async function saveVitals() {
    const { vit: v, savedVit: sv } = ref.current;
    const body = {};
    for (const [k] of VITALS) body[k] = numOrNull(v[k]);
    setVbusy(true);
    try {
      let r = await api(`${A}/encounters/${id}/vitals`, 'PUT', body);
      if (r.needs_confirmation) {
        if (!(await confirmBox(`Giá trị bất thường:\n${r.issues.join('\n')}\nVẫn lưu?`))) return false;
        r = await api(`${A}/encounters/${id}/vitals`, 'PUT', { ...body, confirm: true });
      }
      if (r.ok) { setSavedVit({ ...sv, ...r.vitals }); toast('Đã lưu sinh hiệu'); }
      return !!r.ok;
    } catch { return false; } finally { setVbusy(false); }
  }

  async function saveAll(quiet) {
    if (lock) return true;
    try {
      const { doc: x, vit: v, savedVit: sv } = ref.current;
      await api(`${A}/encounters/${id}`, 'PUT', {
        reason: x.reason, history: x.history, conclusion: x.conclusion, disposition: x.disposition || '', followup_date: x.followup_date || '',
        dx_primary_icd: x.dx.icd || '', dx_secondary: x.sec.map((y) => ({ icd: y.icd, text: y.text })),
      });
      const st = { form_data: formForSave(x.form, x.tpl), template_id: x.tpl ? x.tpl.id : null };
      if (Object.keys(x.exam).length || e.exam_json) st.exam_json = x.exam;   // không ghi đè phần khám dạng chữ cũ khi chưa dùng hệ cơ quan
      if (female) st.pregnancy = x.pregnancy || null;
      await api(`${A}/encounters/${id}/structured`, 'PUT', st);
      if (VITALS.some(([k]) => (numOrNull(v[k]) ?? null) !== (sv[k] ?? null))) { if (!(await saveVitals())) return false; }
      dirty.current = false;
      dropDraft(id);
      setSavedAt(new Date().toLocaleTimeString('vi-VN'));
      if (!quiet) toast('Đã lưu bệnh án');
      return true;
    } catch { return false; }
  }
  const refresh = async () => { await saveAll(true); reload(); };
  useInterval(() => { if (dirty.current) saveAll(true); }, lock ? null : 30000);   // tự lưu nháp mỗi 30 giây

  const guarded = async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const finish = () => guarded(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { toast('Cần có mạng để kết thúc khám', true); return; }
    if (!doc.dx.icd) { toast('Cần chẩn đoán chính (ICD-10) để kết thúc khám', true); return; }
    if (!(await saveAll(true))) return;
    try {
      const r = await api(`${A}/encounters/${id}/finish`, 'POST', {});
      if (r.ok) { dropDraft(id); toast('Đã kết thúc khám'); reload(); onChanged(); }
    } catch { /* api đã hiện toast */ }
  });

  return (
    <>
      {draft && (
        <Card className={s.noteBox}>
          <b><Icon name="info" /> Có bản nháp chưa lưu</b> ({new Date(draft.t).toLocaleString('vi-VN')}){' '}
          <Button variant="pri" onClick={restore}>Khôi phục</Button> <Button variant="ghost" onClick={discard}>Bỏ bản nháp</Button>
        </Card>
      )}
      {showRev && <RevisionsCard encId={id} onClose={() => setShowRev(false)} />}
      <PatientCard d={d} patient={patient} lock={lock} onHistory={() => setShowRev(true)} onReviewed={reload}
        onAllergy={(allergy) => setPatient((p) => ({ ...p, allergy }))} />
      <ExternalSummary visitId={e.visit_id} lock={lock} onImported={refresh} />
      <VitalsCard lock={lock} vit={vit} setVit={setVit} saved={savedVit} female={female} pregnancy={doc.pregnancy} setPregnancy={(v) => patch({ pregnancy: v })} onSave={saveVitals} busy={vbusy} />
      <VoiceScribe lock={lock} patient={patient} doc={doc} vit={vit} sys={lists.sys} patch={patch} />
      <HistoryCard lock={lock} doc={doc} patch={patch} />
      <SystemsCard lock={lock} sys={lists.sys} exam={doc.exam} setExam={(exam) => patch({ exam })} />
      <TemplateCard lock={lock} tpls={lists.tpls} tpl={doc.tpl} setTpl={(tpl) => patch({ tpl })} form={doc.form} setForm={(form) => patch({ form })}
        patientId={d.patient.id} encId={id} saveAll={saveAll} onCopied={reload} />
      <DiagnosisCard lock={lock} dx={doc.dx} sec={doc.sec} patch={patch} />
      <OrdersCard lock={lock} encId={id} orders={d.orders} refresh={refresh} />
      <PrescriptionCard lock={lock} d={{ ...d, patient }} lists={lists} allergy={[patient.allergy, e.extra_allergy].filter(Boolean).join('; ')}
        dx={doc.dx} followupDate={doc.followup_date} saveAll={saveAll} refresh={refresh} />
      <ConclusionCard lock={lock} doc={doc} patch={patch} />
      <DocsCard encId={id} documents={d.documents} hasDx={!!e.dx_primary_icd} refresh={refresh} />
      <AttachCard encId={id} attachments={d.attachments || []} refresh={refresh} />
      <FootBar lock={lock} d={d} savedAt={savedAt} busy={busy} onSave={() => guarded(() => saveAll(false))} onFinish={finish} refresh={reload} />
    </>
  );
}

// Tải danh mục dùng chung (hệ cơ quan, mẫu bệnh án, lời dặn, đơn mẫu) rồi tải lượt khám
export default function ExamWorkspace({ id, onChanged }) {
  const sys = useApi(`${A}/exam-systems`), tpls = useApi(`${A}/enc-templates`), advice = useApi(`${A}/advice`), rxTpls = useApi(`${A}/templates`);
  const [ver, setVer] = useState(0);
  const [cur, setCur] = useState(null);   // { d, n }
  const [error, setError] = useState(null);
  useEffect(() => {
    let live = true;
    setError(null);
    api(`${A}/encounters/${id}`).then((d) => { if (live) setCur((c) => ({ d, n: (c?.n || 0) + 1, id })); }, (er) => { if (live) setError(er); });
    return () => { live = false; };
  }, [id, ver]);
  const lists = sys.data && tpls.data && advice.data && rxTpls.data ? { sys: sys.data, tpls: tpls.data, advice: advice.data, rxTpls: rxTpls.data } : null;
  if (error) return <ErrorBox error={error} retry={() => setVer((v) => v + 1)} />;
  const first = sys.error || tpls.error || advice.error || rxTpls.error;
  if (first) return <ErrorBox error={first} retry={() => { sys.reload(); tpls.reload(); advice.reload(); rxTpls.reload(); }} />;
  if (!lists || !cur || cur.id !== id) return <Loading />;
  return <Exam key={`${id}:${cur.n}`} d={cur.d} lists={lists} reload={() => setVer((v) => v + 1)} onChanged={onChanged} />;
}
