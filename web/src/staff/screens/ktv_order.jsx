// KTV: một chỉ định xét nghiệm/CĐHA. Nhận diện 2 yếu tố, lấy mẫu (cần mạng), bắt đầu, nhập kết quả, duyệt (cần mạng), sửa kết quả đã duyệt (cần lý do).
// API: /api/clinical/lab/:id và /collect /start /result /approve /correct.
// Hộp thư đi: CHỈ "nhập kết quả". Gửi lại an toàn vì máy chủ ghi đè cùng chỉ định khi còn ở bước collected/in_progress/resulted (storeContent xóa rồi ghi lại),
// và trả 409 khi đã duyệt (hộp thư đi coi như đã có). Lấy mẫu (sinh mã mẫu), duyệt, sửa đã duyệt KHÔNG xếp hàng: báo "Cần có mạng".
import { useState } from 'react';
import { api, useApi, useAction, toast, go, useStaff } from '../lib.js';
import { Badge, Btn, Card, Empty, Load, Screen, Section, ask } from '../ui.js';
import { send } from '../../lib/outbox.js';
import { FLAG_TEXT, flagTone, hhmm, stageLabel } from '../ktv/lab.js';
import { SampleBarcode, StageBadge, Who } from '../ktv/parts.jsx';
import ResultForm from '../ktv/ResultForm.jsx';

export const roles = ['technician'];
export const tab = 'ktv_work';

const needNet = () => { if (typeof navigator !== 'undefined' && navigator.onLine === false) { toast('Cần có mạng để làm bước này', true); return false; } return true; };

function Values({ x }) {
  if (!x.values?.length && !x.conclusion && !x.description) return null;
  return (
    <Section title="Kết quả">
      <Card className={x.critical ? 'ktv-crit' : ''}>
        {x.values?.length ? (
          <div className="ktv-vals" data-ktv="values">
            {x.values.map((v, i) => (
              <div className="ktv-v" key={i}>
                <span>{v.name}<br /><small className="ktv-ref">{v.ref_low != null || v.ref_high != null ? `${v.ref_low ?? '…'} – ${v.ref_high ?? '…'} ${v.unit || ''}` : v.unit || ''}</small></span>
                <span><b>{v.value}</b> <Badge tone={flagTone(v.flag)}>{FLAG_TEXT[v.flag] || v.flag}</Badge></span>
              </div>
            ))}
          </div>
        ) : null}
        {x.description ? <p>{x.description}</p> : null}
        {x.conclusion ? <p><b>Kết luận:</b> {x.conclusion}</p> : null}
      </Card>
    </Section>
  );
}

function Timeline({ x }) {
  const steps = [
    ['Chỉ định', x.created_at, true], ['Lấy mẫu', x.collected_at, !!x.collected_at], ['Nhập kết quả', x.entered_at, !!x.entered_at], ['Duyệt trả', x.approved_at, !!x.approved_at],
  ];
  return (
    <ul className="ktv-tl" data-ktv="timeline">
      {steps.map(([t, at, on]) => <li key={t} className={on ? 'on' : ''}><span>{t}</span><span>{on ? hhmm(at) : ''}</span></li>)}
    </ul>
  );
}

function Detail({ x, reload }) {
  const { me } = useStaff();
  const [form, setForm] = useState(null);   // null | 'result' | 'correct'
  const id = x.id, base = `/api/clinical/lab/${id}`;
  const [collect, collecting] = useAction(async () => {
    if (!needNet()) return null;
    if (!(await ask(`Lấy mẫu cho ${x.full_name} (sinh ${x.birth_year || '—'}, mã ${x.patient_code})? Đã đối chiếu đúng người bệnh? Mã mẫu sẽ được cấp ngay.`, { title: 'Lấy mẫu', ok: 'Đúng người, lấy mẫu' }))) return null;
    const r = await api(`${base}/collect`, 'POST', {});
    toast('Đã lấy mẫu: ' + r.sample_code);
    return r;
  }, { after: (r) => { if (r) reload(); } });
  const [start, starting] = useAction(async () => {
    if (!needNet()) return null;
    const r = await api(`${base}/start`, 'POST', {});
    toast('Đã bắt đầu làm');
    return r;
  }, { after: (r) => { if (r) reload(); } });
  const [approve, approving] = useAction(async () => {
    if (!needNet()) return null;
    if (!(await ask('Duyệt và trả kết quả này cho bác sĩ chỉ định? Người nhập kết quả không được tự duyệt.', { title: 'Duyệt kết quả', ok: 'Duyệt trả' }))) return null;
    const r = await api(`${base}/approve`, 'POST', {});
    toast('Đã duyệt trả kết quả');
    return r;
  }, { after: (r) => { if (r) reload(); } });

  const submit = async (body) => {
    if (form === 'correct') {
      if (!needNet()) return;
      await api(`${base}/correct`, 'POST', body);
      toast('Đã sửa kết quả'); setForm(null); reload(); return;
    }
    const r = await send({ method: 'POST', url: `${base}/result`, body, key: `lab:${id}`, label: `Kết quả mẫu ${x.sample_code || ''}`.trim() });
    if (r.queued) { toast('Đã lưu trên máy, sẽ gửi khi có mạng'); go('ktv_work'); return; }
    toast(r.data?.stage === 'approved' ? 'Đã lưu và trả kết quả' : 'Đã lưu, chờ duyệt'); setForm(null); reload();
  };

  const canEnter = ['collected', 'in_progress', 'resulted'].includes(x.stage);
  return (
    <div className="pa-stack">
      <Who x={x} />
      <Card>
        <div className="pa-row-between"><b>{x.service_name}</b><StageBadge stage={x.stage} /></div>
        {x.order_note ? <p className="pa-muted">Ghi chú: {x.order_note}</p> : null}
        {x.dx_hint ? <p className="pa-muted">Chẩn đoán sơ bộ: {x.dx_hint}</p> : null}
        <p className="pa-muted">{x.category === 'imaging' ? 'Chẩn đoán hình ảnh' : 'Xét nghiệm'}{x.ordered_by_name ? ` · BS ${x.ordered_by_name}` : ''}{x.order_barcode ? ` · Phiếu ${x.order_barcode}` : ''}</p>
      </Card>
      {x.sample_code ? <Card><SampleBarcode code={x.sample_code} /></Card> : null}
      <Section title="Các bước"><Card><Timeline x={x} /></Card></Section>
      <Values x={x} />
      {x.corrections?.length ? (
        <Section title="Đã sửa sau khi duyệt">
          <Card>{x.corrections.map((c, i) => <p key={i} className="pa-muted">{hhmm(c.at)} · {c.by_name || ''}: {c.reason}</p>)}</Card>
        </Section>
      ) : null}

      {form ? (
        <Section title={form === 'correct' ? 'Sửa kết quả đã duyệt' : 'Nhập kết quả'}>
          <ResultForm order={x} correct={form === 'correct'} onSubmit={submit} onCancel={() => setForm(null)} />
        </Section>
      ) : (
        <div className="pa-stack" data-ktv="actions">
          {x.stage === 'ordered' ? <Btn block busy={collecting} icon="flask" onClick={() => collect()} data-act="collect">Lấy mẫu</Btn> : null}
          {x.stage === 'collected' ? <Btn block kind="secondary" busy={starting} icon="timer" onClick={() => start()} data-act="start">Bắt đầu làm</Btn> : null}
          {canEnter ? <Btn block icon="edit" onClick={() => setForm('result')} data-act="enter">{x.stage === 'resulted' ? 'Nhập lại kết quả' : 'Nhập kết quả'}</Btn> : null}
          {x.stage === 'resulted' && x.entered_by !== me?.user?.id ? <Btn block busy={approving} icon="circle-check" onClick={() => approve()} data-act="approve">Duyệt trả kết quả</Btn> : null}
        {x.stage === 'resulted' && x.entered_by === me?.user?.id ? <p className="pa-muted">Bạn đã nhập kết quả này: kỹ thuật viên khác duyệt trả.</p> : null}
          {x.stage === 'approved' ? <Btn block kind="secondary" icon="edit" onClick={() => setForm('correct')} data-act="correct">Sửa kết quả đã duyệt</Btn> : null}
          {x.stage === 'cancelled' ? <p className="pa-muted">Chỉ định đã hủy ({stageLabel(x.stage)}).</p> : null}
        </div>
      )}
      <a className="pa-muted" href="/quan-ly#clin_lab">Mở bản đầy đủ</a>
    </div>
  );
}

export default function KtvOrder({ params }) {
  const id = Number(params.id);
  const st = useApi(id ? `/api/clinical/lab/${id}` : null);
  if (!id) return <Screen title="Phiếu xét nghiệm" back="ktv_work"><Empty icon="info" title="Thiếu mã chỉ định" /></Screen>;
  return (
    <Screen title="Phiếu xét nghiệm" back="ktv_work">
      <Load s={st}>{(x) => <Detail x={x} reload={st.reload} />}</Load>
    </Screen>
  );
}

