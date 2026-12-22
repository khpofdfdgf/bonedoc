// Phiếu khảo sát người bệnh: /khao-sat/<MÃ phòng khám>/<mã phiếu> (Đợt 9, nhóm QL, QL-08). Noindex, không gửi Referer (máy chủ đặt).
// Mã phiếu dùng một lần, hết hạn sau 14 ngày. Trang KHÔNG hiện tên / SĐT người bệnh: API chỉ trả tiêu đề và câu hỏi.
// Câu trả lời tự do được mã hóa khi lưu; nhắc người điền không ghi tên, SĐT hay chuyện bệnh.
import { useState } from 'react';
import { Page, SiteHeader, Section, PageLoading, ErrorBox, NotFound, useTitle } from '../common/Layout.jsx';
import { useJSON, postJSON } from '../common/api.js';
import { clinicPath } from '../common/route.js';
import './survey.css';

const NPS = Array.from({ length: 11 }, (_, i) => i);
const CSAT = [[1, 'Rất tệ'], [2, 'Tệ'], [3, 'Bình thường'], [4, 'Tốt'], [5, 'Rất tốt']];

function Scale({ q, values, value, onChange, labels }) {
  return (
    <fieldset className="sv-q">
      <legend>{q.text}</legend>
      <div className={'sv-scale' + (values.length > 5 ? ' sv-nps' : '')} role="radiogroup" aria-label={q.text}>
        {values.map((v) => (
          <label key={v} className={'sv-opt' + (value === v ? ' on' : '')}>
            <input type="radio" name={q.id} value={v} checked={value === v} onChange={() => onChange(v)} />
            <span>{v}</span>
            {labels && <small>{labels[v]}</small>}
          </label>
        ))}
      </div>
      {q.type === 'nps' && <p className="sv-ends"><span>0: Không bao giờ</span><span>10: Chắc chắn</span></p>}
    </fieldset>
  );
}

export default function SurveySite({ code, page: token }) {
  const url = `/api/public/survey/${encodeURIComponent(token)}?clinic=${encodeURIComponent(code)}`;
  const st = useJSON(url);
  const [ans, setAns] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  useTitle(st.data?.title ? st.data.title : 'Khảo sát mức độ hài lòng');

  if (st.loading) return <PageLoading />;
  if (st.error?.status === 404) return <NotFound title="Phiếu khảo sát không còn dùng được"><p>Phiếu này không đúng hoặc đã hết hạn (phiếu dùng được trong 14 ngày). Nếu cần, hãy liên hệ phòng khám.</p></NotFound>;
  if (st.error?.status === 409) return <Closed title="Phiếu này đã được trả lời" text="Mỗi phiếu chỉ trả lời một lần. Cảm ơn bạn đã dành thời gian." />;
  if (st.error) return <Page header={<SiteHeader brand="Khảo sát dịch vụ" href={clinicPath(code)} />}><ErrorBox error={st.error} onRetry={st.reload} /></Page>;

  const { title, questions } = st.data;
  if (done) return <Closed title="Cảm ơn bạn đã đánh giá" text="Ý kiến của bạn giúp phòng khám phục vụ tốt hơn. Bạn có thể đóng trang này." />;
  const nps = questions.find((x) => x.type === 'nps');
  const set = (id) => (v) => setAns((a) => ({ ...a, [id]: v }));
  const submit = async (e) => {
    e.preventDefault();
    if (ans[nps.id] == null) { setErr('Vui lòng chọn điểm ở câu đầu tiên (0 đến 10).'); return; }
    setBusy(true); setErr('');
    const body = {};
    for (const q of questions) { const v = ans[q.id]; if (v != null && v !== '') body[q.type === 'nps' ? 'nps' : q.id] = v; }
    try { await postJSON(url, { answers: body }); setDone(true); }
    catch (x) {
      if (x.status === 409) setErr('Phiếu này đã được trả lời.');
      else if (x.status === 404) setErr('Phiếu đã hết hạn.');
      else setErr(x.message || 'Chưa gửi được. Vui lòng thử lại.');
    } finally { setBusy(false); }
  };
  return (
    <Page header={<SiteHeader brand="Khảo sát dịch vụ" href={clinicPath(code)} />}>
      <Section title={title}>
        <form className="sv-form" onSubmit={submit} noValidate data-survey="form">
          <p className="sv-note">Trả lời mất khoảng một phút, không cần ghi tên. Mỗi phiếu chỉ gửi được một lần.</p>
          {questions.map((q) => {
            if (q.type === 'nps') return <Scale key={q.id} q={q} values={NPS} value={ans[q.id]} onChange={set(q.id)} />;
            if (q.type === 'csat') return <Scale key={q.id} q={q} values={CSAT.map((c) => c[0])} labels={Object.fromEntries(CSAT)} value={ans[q.id]} onChange={set(q.id)} />;
            return (
              <div key={q.id} className="sx-field sv-q">
                <label htmlFor={'sv-' + q.id}>{q.text}</label>
                <textarea id={'sv-' + q.id} name={q.id} maxLength={1000} value={ans[q.id] || ''} onChange={(e) => set(q.id)(e.target.value)} />
                <small className="sv-hint">Xin đừng ghi tên, số điện thoại hay thông tin bệnh của bạn.</small>
              </div>
            );
          })}
          {err && <p className="sx-alert" role="alert" data-survey="error">{err}</p>}
          <button type="submit" className="sx-btn sx-btn-pri sv-submit" disabled={busy} data-survey="submit">{busy ? 'Đang gửi…' : 'Gửi đánh giá'}</button>
        </form>
      </Section>
    </Page>
  );
}

function Closed({ title, text }) {
  useTitle(title);
  return (
    <Page header={<SiteHeader brand="Khảo sát dịch vụ" href="/phan-mem" />}>
      <Section title={title}><p data-survey="done">{text}</p></Section>
    </Page>
  );
}