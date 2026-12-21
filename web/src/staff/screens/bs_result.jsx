// Bác sĩ: chi tiết một kết quả (xét nghiệm: giá trị, khoảng tham chiếu, cờ cao/thấp; CĐHA: báo cáo + xem ảnh).
// Nhận diện người bệnh 2 yếu tố ở đầu trang. Phát hành lên app bệnh nhân khi chính sách cần bác sĩ làm.
import { useState } from 'react';
import { api, useApi, href, ApiError, toast } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Badge, Card, ask } from '../ui.js';
import AckSheet from '../bs/AckSheet.jsx';
import { PatientHead, useLive, dmyHm } from '../bs/common.jsx';

export const roles = ['doctor'];
export const tab = 'bs_results';

const FLAG = { L: ['Thấp', 'lo'], H: ['Cao', 'hi'], LL: ['Rất thấp', 'crit'], HH: ['Rất cao', 'crit'], A: ['Bất thường', 'hi'] };
const STAGE = { ordered: 'Chờ lấy mẫu', collected: 'Đã lấy mẫu', in_progress: 'Đang làm', resulted: 'Chờ duyệt', approved: 'Đã duyệt', cancelled: 'Đã hủy' };
const range = (v) => (v.ref_low != null || v.ref_high != null ? `${v.ref_low ?? ''}–${v.ref_high ?? ''}` : '');

function Publish({ visitCode, kind, id, name }) {
  const pr = useApi(visitCode ? `/api/pa-records/results?days=90&q=${encodeURIComponent(visitCode)}` : null);
  const [busy, setBusy] = useState(false);
  if (pr.error || !pr.data) return null;                       // module chưa bật hoặc không có quyền: ẩn
  const it = pr.data.items.find((x) => x.kind === kind && x.id === id);
  if (!it) return null;
  const act = async () => {
    const crit = it.critical && pr.data.policy?.hold;
    const text = crit
      ? `Xác nhận bạn đã báo cho ${name} về kết quả nguy kịch này, rồi cho hiện trên app bệnh nhân?`
      : `Cho ${name} xem kết quả này trên app bệnh nhân?`;
    if (!(await ask(text, { title: 'Phát hành kết quả', ok: crit ? 'Đã báo, cho hiện' : 'Cho hiện', cancel: 'Chưa' }))) return;
    setBusy(true);
    try {
      await api(`/api/pa-records/results/${kind}/${id}/${crit ? 'release' : 'publish'}`, 'POST', {});
      toast('Đã phát hành lên app bệnh nhân');
      pr.reload();
    } catch (e) { if (!(e instanceof ApiError)) toast('Cần có mạng: ' + (e?.message || ''), true); } finally { setBusy(false); }
  };
  const canAct = it.state !== 'visible' && it.state !== 'pending' && it.has_app;
  return (
    <Section title="App bệnh nhân">
      <Card data-role="bs-publish">
        <div className="pa-row-between"><span>{it.state_label}</span>{it.state === 'visible' ? <Badge tone="ok">Đã hiện</Badge> : null}</div>
        {!it.has_app ? <p className="pa-muted">Bệnh nhân chưa liên kết app.</p> : null}
        {canAct ? <div className="bs-acts"><Btn busy={busy} icon="check" onClick={act}>{it.critical && pr.data.policy?.hold ? 'Đã báo bệnh nhân, cho hiện' : 'Cho bệnh nhân xem trên app'}</Btn></div> : null}
      </Card>
    </Section>
  );
}

export default function BsResult({ params }) {
  const id = Number(params.id);
  const d = useApi(id ? `/api/clinical/lab/${id}` : null);
  const al = useApi('/api/clinical/lab/alerts?open=1');
  const imgCat = d.data?.category === 'imaging';
  const img = useApi(imgCat ? `/api/clinical/imaging/${id}/report` : null);
  const [ackFor, setAckFor] = useState(null);
  const [queued, setQueued] = useState(false);
  useLive(() => { d.reload(); al.reload(); }, 30000);
  const alert = (al.data || []).find((a) => a.visit_service_id === id && !a.ack_at);

  return (
    <Screen title={imgCat ? 'Kết quả CĐHA' : 'Kết quả xét nghiệm'} back="bs_results">
      <Load s={d}>
        {(x) => (
          <div className="pa-stack" data-role="bs-result">
            <PatientHead name={x.full_name} birthYear={x.birth_year} gender={x.gender} code={x.patient_code}>
              <span className="pa-muted">Lượt khám {x.visit_code}</span>
            </PatientHead>
            <Card>
              <b>{x.service_name}</b>
              <div className="pa-row"><Badge tone={x.stage === 'approved' ? 'ok' : 'muted'}>{STAGE[x.stage] || x.stage}</Badge>{x.critical ? <Badge tone="bad">Nguy kịch</Badge> : null}
                {x.approved_at ? <span className="pa-muted">duyệt {dmyHm(x.approved_at)}</span> : null}</div>
            </Card>
            {alert ? (
              <Card tone="bad" data-role="bs-alert">
                <p className="bs-msg">Kết quả nguy kịch chưa được bạn xác nhận.</p>
                {queued ? <Badge tone="warn">Chờ gửi khi có mạng</Badge> : <Btn icon="check" onClick={() => setAckFor(alert)}>Đã biết</Btn>}
              </Card>
            ) : null}
            {x.values?.length ? (
              <Section title="Chỉ số">
                <table className="bs-vals" data-role="bs-values">
                  <thead><tr><th>Chỉ số</th><th>Kết quả</th><th>Tham chiếu</th></tr></thead>
                  <tbody>
                    {x.values.map((v, i) => {
                      const f = FLAG[v.flag];
                      return (
                        <tr key={i} className={f ? f[1] : undefined}>
                          <td>{v.name}</td>
                          <td className="v">{v.value} {v.unit || ''}{f ? <> <Badge tone={f[1] === 'crit' ? 'bad' : 'warn'}>{f[0]}</Badge></> : null}</td>
                          <td>{range(v)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Section>
            ) : null}
            {x.result_text ? <Section title="Kết quả"><p className="bs-text">{x.result_text}</p></Section> : null}
            {x.stage !== 'approved' ? <p className="pa-muted">Kết quả chưa được duyệt nên chưa xem được giá trị.</p> : null}
            {x.description ? <Section title="Mô tả"><p className="bs-text">{x.description}</p></Section> : null}
            {x.conclusion ? <Section title="Kết luận"><p className="bs-text">{x.conclusion}</p></Section> : null}
            {x.corrections?.length ? <Section title="Đã đính chính">{x.corrections.map((c, i) => <p key={i} className="pa-muted">{dmyHm(c.at)} · {c.by_name}: {c.reason}</p>)}</Section> : null}
            {imgCat ? (
              <Section title="Báo cáo hình ảnh">
                <Load s={img}>
                  {(r) => (
                    <div className="pa-stack">
                      {r.report ? (
                        <>
                          {r.report.description ? <p className="bs-text">{r.report.description}</p> : null}
                          {r.report.conclusion ? <p className="bs-text"><b>Kết luận:</b> {r.report.conclusion}</p> : null}
                        </>
                      ) : <p className="pa-muted">Báo cáo chưa được duyệt.</p>}
                      {r.studies?.some((s) => s.viewer_url) ? <Item icon="scan" title="Xem ảnh" sub={`${r.studies.filter((s) => s.viewer_url).length} bộ ảnh`} href={href('bs_image', { id })} />
                        : r.studies?.some((s) => s.open_url) ? <Item icon="external" title="Mở ảnh trên PACS" href={r.studies.find((s) => s.open_url).open_url} />
                          : <p className="pa-muted">Chưa có ảnh liên kết.</p>}
                    </div>
                  )}
                </Load>
              </Section>
            ) : null}
            <Publish visitCode={x.visit_code} kind={imgCat ? 'imaging' : 'lab'} id={id} name={x.full_name} />
          </div>
        )}
      </Load>
      <AckSheet alert={ackFor} onClose={() => setAckFor(null)} onDone={(a, wasQueued) => { if (wasQueued) setQueued(true); else { al.reload(); d.reload(); } }} />
    </Screen>
  );
}
