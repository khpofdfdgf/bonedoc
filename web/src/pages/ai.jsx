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
import KnowledgeManager from '../ai/KnowledgeManager.jsx';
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
  return <KnowledgeManager />;
}

export default function AiPage() {
  const [tab, setTab] = useStored('clinic.ai.tab', 'chat');
  const status = useApi('/api/ai/status');
  return (
    <div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'chat' ? <Chat status={status.data} /> : <Knowledge />}
    </div>
  );
}
