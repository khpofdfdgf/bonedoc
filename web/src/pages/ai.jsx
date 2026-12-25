// Trợ lý AI cho nhân viên: ba kiểu trình bày, đa ngôn ngữ, voice AI, nhắn bác sĩ và tri thức RAG.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi, useStored } from '../lib/hooks.js';
import { go } from '../lib/router.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Muted, Select, Table, Tabs, Tag, toast } from '../ui/index.js';
import { useAiChat } from '../ai/useAiChat.js';
import { AiChatSurface } from '../ai/AiChatSurface.jsx';
import DoctorChatPanel from '../ai/DoctorChatPanel.jsx';
import { suggestions } from '../ai/suggestions.js';
import { t } from '../ai/i18n.js';

const TABS = [{ key: 'chat', label: 'Trò chuyện', icon: 'message' }, { key: 'knowledge', label: 'Tri thức', icon: 'database' }];
const SCOPE = { global: 'Dùng chung toàn nền tảng (y khoa)', clinic: 'Riêng phòng khám' };
const CATEGORY = { medical: 'Y khoa', admin: 'Hành chính', revenue: 'Doanh thu', hr: 'Nhân sự', other: 'Khác' };
const AUDIENCE = { staff: 'Nhân viên', patient: 'Bệnh nhân', all: 'Tất cả' };
const CONTRIBUTOR = ['owner', 'admin', 'manager', 'doctor', 'pharmacist', 'accountant', 'hr'];

function Chat({ status }) {
  const [lang, setLang] = useStored('clinic.ai.lang', 'vi');
  const [mode, setMode] = useStored('clinic.ai.mode', 'gemini');
  const [draft, setDraft] = useState('');
  const { user } = useSession();
  const chat = useAiChat({
    request: api,
    base: '/api/ai',
    lang,
    onAction: (a) => { if (a?.type === 'navigate' && a.page) go(a.page); },
  });
  const share = () => {
    const last = [...chat.messages].reverse().find((m) => m.role === 'assistant');
    const quote = String(last?.content || '').trim().slice(0, 1200);
    setDraft(quote ? `${t(lang, 'shareDoctor')}:\n${quote}` : '');
    setMode('split');
  };
  const common = {
    patient: false,
    lang,
    onLangChange: setLang,
    chat,
    status,
    suggestions: suggestions(lang, false),
    onShareDoctor: share,
  };
  return (
    <div className="ai2-page" data-page-ai="chat">
      <div className="ai2-modebar">
        <span className="ai2-modebar-title">{t(lang, 'title')} · {t(lang, 'chooseDoctor')}</span>
        <div className="ai2-mode-switch" role="group" aria-label={t(lang, 'title')}>
          <button type="button" className={mode === 'gemini' ? 'on' : ''} aria-pressed={mode === 'gemini'} onClick={() => setMode('gemini')}>{t(lang, 'modeGemini')}</button>
          <button type="button" className={mode === 'split' ? 'on' : ''} aria-pressed={mode === 'split'} onClick={() => setMode('split')}>{t(lang, 'modeSplit')}</button>
        </div>
      </div>
      {mode === 'split' ? (
        <div className="ai2-split-layout">
          <AiChatSurface {...common} variant="split" />
          <DoctorChatPanel mode="staff" request={api} base="/api/ai/doctor" userId={user.id} lang={lang} draft={draft} onDraftConsumed={() => setDraft('')} />
        </div>
      ) : (
        <AiChatSurface {...common} variant="gemini" onDoctor={() => setMode('split')} />
      )}
    </div>
  );
}

function Knowledge() {
  const { user } = useSession();
  const can = CONTRIBUTOR.some((r) => (user.roles || []).includes(r));
  const list = useApi('/api/ai/knowledge');
  const [add, adding] = useAction(async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    await api('/api/ai/knowledge', 'POST', formData(form));
    form.reset();
    toast('Đã thêm tri thức');
    list.reload();
  });
  return (
    <Card title="Tri thức RAG" icon="database">
      <div data-card="ai-knowledge">
        <Async state={list}>{(d) => (
          <Table rows={d.items} rowKey="id" empty={<span className="muted">Chưa có tri thức</span>} columns={[
            { key: 'title', label: 'Tiêu đề' },
            { key: 'scope', label: 'Phạm vi', render: (x) => (x.scope === 'global' ? 'Toàn nền tảng' : 'Phòng khám') },
            { key: 'category', label: 'Nhóm', render: (x) => CATEGORY[x.category] || x.category },
            { key: 'created_by', label: 'Người thêm' },
            { key: 'preview', label: 'Nội dung', render: (x) => <span className="muted">{x.preview}</span> },
          ]} />
        )}</Async>
        {can && (
          <form onSubmit={add} data-form="ai-knowledge-add">
            <FormGrid>
              <Field label="Phạm vi"><Select name="scope" options={SCOPE} defaultValue="clinic" /></Field>
              <Field label="Nhóm"><Select name="category" options={CATEGORY} defaultValue="medical" /></Field>
              <Field label="Ai được xem"><Select name="audience" options={AUDIENCE} defaultValue="staff" /></Field>
              <Field label="Tiêu đề"><input name="title" required maxLength={200} /></Field>
              <Field label="Nguồn"><input name="source_name" maxLength={120} /></Field>
              <Field label="Đường dẫn nguồn"><input name="source_url" maxLength={500} placeholder="https://..." /></Field>
            </FormGrid>
            <Field label="Nội dung"><textarea name="body" required rows={6} maxLength={200000} /></Field>
            <Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm tri thức</Button>
            <Muted>Tri thức y khoa chọn “Dùng chung” sẽ hiện cho mọi phòng khám. Doanh thu và nhân sự chỉ nên để “Riêng phòng khám”.</Muted>
          </form>
        )}
      </div>
    </Card>
  );
}

export default function Ai() {
  const [tab, setTab] = useState('chat');
  const st = useApi('/api/ai/status');
  return (
    <div data-page="ai">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'chat' && <Async state={st}>{(s) => <Chat status={s} />}</Async>}
      {tab === 'knowledge' && <Knowledge />}
    </div>
  );
}