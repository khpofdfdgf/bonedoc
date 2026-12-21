// CRM - Phản hồi và khiếu nại: NPS/CSAT, khảo sát, nhiệm vụ chăm sóc, tiếp nhận + xử lý khiếu nại (SLA, leo thang).
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Select, Stat, Stats, Table, Tag, promptBox, toast } from '../ui/index.js';
import { CSAT } from './crm/common.jsx';

const ST = { new: 'Mới', processing: 'Đang xử lý', resolved: 'Đã giải quyết', closed: 'Đóng' };
const NEXT = { new: ['processing'], processing: ['resolved'], resolved: ['closed'], closed: [] };

export default function CrmFeedback() {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const cs = useApi('/api/crm/complaints');
  const sum = useApi('/api/crm/feedback/summary');
  const tasks = useApi('/api/crm/tasks');
  const rep = useApi('/api/crm/surveys/report');
  const form = useApi('/api/crm/survey-forms');
  const reloadAll = () => { cs.reload(); sum.reload(); tasks.reload(); rep.reload(); };

  return (
    <div data-page="crm_feedback">
      <Async state={sum}>
        {(s) => (
          <Stats>
            <Stat label={`NPS (${s.overall.n} khảo sát)`} value={s.overall.nps ?? '—'} icon="heart" />
            {Object.entries(s.csat_avg).map(([k, v]) => <Stat key={k} label={`CSAT ${CSAT[k] || k}`} value={v} />)}
            <Stat label="Nhiệm vụ quá hạn" value={tasks.data ? tasks.data.filter((t) => t.overdue).length : '…'} icon="clipboard-list" />
          </Stats>
        )}
      </Async>
      <NewSurvey onDone={reloadAll} />
      <Tasks state={tasks} />
      <NewComplaint onDone={reloadAll} />
      <Complaints state={cs} isMgr={isMgr} onDone={reloadAll} />
      <SurveyReport state={rep} onDone={reloadAll} />
      {isMgr && <SurveyForm state={form} />}
    </div>
  );
}

function NewSurvey({ onDone }) {
  const [save, saving] = useAction(async (o) => {
    const csat = {};
    for (const k of ['doctor', 'wait']) if (o[k] != null) csat[k] = o[k];
    const r = await api('/api/crm/feedback/survey', 'POST', { visit_id: o.visit_id, nps: o.nps, csat, comment: o.comment });
    toast(r.alert ? 'Điểm thấp: đã tạo nhiệm vụ gọi lại' : 'Đã lưu');
    return true;
  }, { after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await save(formData(f))) f.reset();
  };
  return (
    <Card title="Nhập khảo sát" icon="clipboard-list">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="ID lượt khám"><input name="visit_id" type="number" min="1" required /></Field>
          <Field label="NPS (0-10)"><input name="nps" type="number" min="0" max="10" required /></Field>
          <Field label="Bác sĩ (1-5)"><input name="doctor" type="number" min="1" max="5" /></Field>
          <Field label="Chờ (1-5)"><input name="wait" type="number" min="1" max="5" /></Field>
          <Field label="Ý kiến"><input name="comment" /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu khảo sát</Button></div>
        </FormGrid>
      </form>
      <p className="muted">Điểm ≤ 6 tự tạo nhiệm vụ gọi lại. Mỗi lượt khám một khảo sát.</p>
    </Card>
  );
}

function Tasks({ state }) {
  const [done] = useAction((id) => api(`/api/crm/tasks/${id}/done`, 'POST'), { after: state.reload });
  return (
    <Card title="Nhiệm vụ chăm sóc" icon="clipboard-list">
      <Async state={state}>
        {(rows) => (
          <Table
            rows={rows}
            empty="Không có nhiệm vụ đang mở"
            emptyIcon="clipboard-list"
            columns={[
              { key: 'patient_name', label: 'Khách' },
              { key: 'title', label: 'Nhiệm vụ' },
              { key: 'due_at', label: 'Hạn', render: (t) => <>{date(t.due_at)} {t.overdue && <Tag tone="bad">Quá hạn</Tag>}</> },
              { key: 'act', label: '', render: (t) => <Button variant="ghost" icon="check" onClick={() => done(t.id)}>Xong</Button> },
            ]}
          />
        )}
      </Async>
    </Card>
  );
}

function NewComplaint({ onDone }) {
  const [create, saving] = useAction((o) => api('/api/crm/complaints', 'POST', o), { ok: (r) => 'Mã khiếu nại ' + r.code, after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await create(formData(f))) f.reset();
  };
  return (
    <Card title="Tiếp nhận khiếu nại" icon="message">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="ID bệnh nhân"><input name="patient_id" type="number" min="1" required /></Field>
          <Field label="Loại"><Select name="category" options={['chuyên môn', 'thái độ', 'chi phí', 'chờ đợi', 'khác']} /></Field>
          <Field label="Nội dung"><input name="comment" required /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={saving}>Tiếp nhận</Button></div>
        </FormGrid>
      </form>
      <p className="muted">Phản hồi đầu trong 24 giờ, giải quyết trong 5 ngày; quá hạn sẽ được leo thang lên quản lý.</p>
    </Card>
  );
}

function Complaints({ state, isMgr, onDone }) {
  const [escalate, escalating] = useAction(() => api('/api/crm/complaints/escalate', 'POST'), { ok: (r) => `Đã leo thang ${r.escalated}`, after: onDone });
  const [move] = useAction((id, body) => api('/api/crm/complaints/' + id, 'PUT', body), { after: onDone });
  const step = async (c, status) => {
    const body = { status };
    if (status === 'resolved') {
      const res = await promptBox('Biện pháp khắc phục/kết quả:', { required: true, multiline: true, title: `Giải quyết khiếu nại ${c.code}` });
      if (!res) return;
      body.resolution = res;
      const s = await promptBox('Mức hài lòng sau xử lý (1-5, bỏ trống nếu chưa có):', { type: 'number' });
      if (s === null) return;
      if (s) body.satisfaction_after = Number(s);
    }
    move(c.id, body);
  };
  return (
    <Card
      title="Khiếu nại"
      icon="alert-triangle"
      actions={isMgr && <Button variant="ghost" icon="alert-triangle" onClick={escalate} busy={escalating}>Kiểm tra và leo thang quá hạn</Button>}
    >
      <Async state={state}>
        {(rows) => (
          <Table
            rows={rows}
            empty="Chưa có khiếu nại"
            emptyIcon="message"
            columns={[
              { key: 'code', label: 'Mã' },
              { key: 'patient_name', label: 'Khách' },
              { key: 'category', label: 'Loại' },
              { key: 'comment', label: 'Nội dung' },
              { key: 'due_first_response_at', label: 'Hạn phản hồi', render: (c) => <>{date(c.due_first_response_at)} {c.overdue_response && <Tag tone="bad">Quá hạn</Tag>}</> },
              { key: 'due_resolve_at', label: 'Hạn giải quyết', render: (c) => <>{date(c.due_resolve_at)} {c.overdue_resolve && <Tag tone="bad">Quá hạn</Tag>}</> },
              { key: 'status', label: 'Trạng thái', render: (c) => <>{ST[c.status]} {c.escalated_level ? <Tag tone="bad">Leo thang cấp {c.escalated_level}</Tag> : null}</> },
              {
                key: 'act', label: '',
                render: (c) => NEXT[c.status].map((s) => <Button key={s} variant="ghost" icon="chevron-right" onClick={() => step(c, s)}>{ST[s]}</Button>),
              },
            ]}
          />
        )}
      </Async>
    </Card>
  );
}

function SurveyReport({ state, onDone }) {
  const [auto, busy] = useAction(() => api('/api/crm/surveys/auto', 'POST', {}), {
    ok: (r) => `Đã xếp ${r.queued} tin khảo sát (${r.within_sla} trong 2 giờ)`, after: onDone,
  });
  const group = (title, rows) => (
    <>
      <h4>{title}</h4>
      <Table
        rows={rows}
        rowKey={(x, i) => `${x.name}-${i}`}
        empty={<p className="muted">Chưa có dữ liệu</p>}
        columns={[
          { key: 'name', label: 'Tên' },
          { key: 'n', label: 'Số khảo sát', num: true },
          { key: 'nps', label: 'NPS', num: true, render: (x) => x.nps ?? '—' },
          { key: 'csat', label: 'CSAT', render: (x) => Object.entries(x.csat).map(([k, v]) => `${CSAT[k] || k}: ${v}`).join(', ') },
        ]}
      />
    </>
  );
  return (
    <Card
      title="Báo cáo khảo sát hài lòng"
      icon="chart"
      actions={<Button variant="ghost" icon="megaphone" onClick={auto} busy={busy}>Gửi khảo sát cho lượt khám đã xong</Button>}
    >
      <Async state={state}>
        {(r) => (
          <>
            <p className="muted">{r.formula}. Lời mời gửi: {r.invitations_sent}, tỷ lệ trả lời: {r.response_rate ?? '—'}%.</p>
            {group('Theo chi nhánh', r.by_branch)}
            {group('Theo bác sĩ', r.by_doctor)}
            {group('Theo tháng', r.by_month)}
          </>
        )}
      </Async>
    </Card>
  );
}

function SurveyForm({ state }) {
  const [save, saving] = useAction((o) => {
    const questions = o.q.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [id, type, topic, ...t] = l.split('|');
      return { id: id.trim(), type: (type || '').trim(), topic: (topic || '').trim() || undefined, text: t.join('|').trim() };
    });
    return api('/api/crm/survey-forms', 'PUT', { title: o.title, questions });
  }, { ok: 'Đã lưu bộ câu hỏi', after: state.reload });
  return (
    <Card title="Bộ câu hỏi khảo sát" icon="edit">
      <Async state={state}>
        {(f) => (
          <form key={f.active.id ?? f.active.title} onSubmit={(e) => { e.preventDefault(); save(formData(e.currentTarget)); }}>
            <FormGrid>
              <Field label="Tiêu đề"><input name="title" defaultValue={f.active.title} required /></Field>
              <Field
                label="Mỗi dòng một câu: mã|loại|chủ đề|nội dung (loại: nps, csat, text; chủ đề csat: doctor, reception, wait, facility, other). Cần đúng 1 câu nps."
                style={{ gridColumn: '1/-1' }}
              >
                <textarea name="q" rows={7} defaultValue={f.active.questions.map((x) => [x.id, x.type, x.topic || '', x.text].join('|')).join('\n')} />
              </Field>
              <div><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu bộ câu hỏi</Button></div>
            </FormGrid>
          </form>
        )}
      </Async>
    </Card>
  );
}
