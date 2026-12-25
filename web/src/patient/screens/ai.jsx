// Trợ lý AI cho bệnh nhân: toàn màn hình kiểu Gemini, chế độ song song với bác sĩ, đa ngôn ngữ và voice.
import { useEffect, useState } from 'react';
import { papi, useStored } from '../lib.js';
import { Screen } from '../ui.jsx';
import { useAiChat } from '../../ai/useAiChat.js';
import { AiChatSurface } from '../../ai/AiChatSurface.jsx';
import DoctorChatPanel from '../../ai/DoctorChatPanel.jsx';
import { suggestions } from '../../ai/suggestions.js';
import { t } from '../../ai/i18n.js';

export default function AiChat({ profile }) {
  const [lang, setLang] = useStored('pa.ai.lang', 'vi');
  const [mode, setMode] = useStored('pa.ai.mode', 'gemini');
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState(undefined);
  const chat = useAiChat({
    request: papi,
    base: '/api/patient/ai',
    lang,
    extraBody: { profile_id: profile?.id },
    onAction: (a) => { if (a?.type === 'navigate' && a.page) location.hash = '#' + a.page; },
  });

  useEffect(() => {
    let live = true;
    papi('/ai/status', 'GET').then((s) => { if (live) setStatus(s); }).catch(() => { if (live) setStatus({ live: false }); });
    return () => { live = false; };
  }, []);

  const share = () => {
    const last = [...chat.messages].reverse().find((m) => m.role === 'assistant');
    const quote = String(last?.content || '').trim().slice(0, 1200);
    setDraft(quote ? `${t(lang, 'shareDoctor')}:\n${quote}` : '');
    setMode('split');
  };
  const common = {
    patient: true,
    lang,
    onLangChange: setLang,
    chat,
    status,
    suggestions: suggestions(lang, true),
    onShareDoctor: share,
  };

  return (
    <Screen title={t(lang, 'title')}>
      <div className="ai2-modebar">
        <span className="ai2-modebar-title">{profile?.full_name ? `${t(lang, 'patient')}: ${profile.full_name}` : t(lang, 'title')}</span>
        <div className="ai2-mode-switch" role="group" aria-label={t(lang, 'title')}>
          <button type="button" className={mode === 'gemini' ? 'on' : ''} aria-pressed={mode === 'gemini'} onClick={() => setMode('gemini')}>{t(lang, 'modeGemini')}</button>
          <button type="button" className={mode === 'split' ? 'on' : ''} aria-pressed={mode === 'split'} onClick={() => setMode('split')}>{t(lang, 'modeSplit')}</button>
        </div>
      </div>
      <div className="ai2-screen">
        {mode === 'split' ? (
          <div className="ai2-split-layout">
            <AiChatSurface {...common} variant="split" />
            <DoctorChatPanel mode="patient" request={papi} base="/api/patient/doctor-chat" profileId={profile?.id} lang={lang} draft={draft} onDraftConsumed={() => setDraft('')} />
          </div>
        ) : (
          <AiChatSurface {...common} variant="gemini" onDoctor={() => setMode('split')} />
        )}
      </div>
    </Screen>
  );
}