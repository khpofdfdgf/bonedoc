// Nút AI nổi và cửa sổ bên phải. Dùng được ở cả app nhân viên và app bệnh nhân.
import { useEffect, useState } from 'react';
import { Icon } from '../ui/Icon.jsx';
import { useStored } from '../lib/hooks.js';
import { useAiChat } from './useAiChat.js';
import { AiChatSurface } from './AiChatSurface.jsx';
import DoctorChatPanel from './DoctorChatPanel.jsx';
import { suggestions } from './suggestions.js';
import { t } from './i18n.js';

function PopupBody({ patient, profileId, userId, request, onClose, onAction }) {
  const [lang, setLang] = useStored(patient ? 'pa.ai.lang' : 'clinic.ai.lang', 'vi');
  const [tab, setTab] = useState('ai');
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState(undefined);
  const aiBase = patient ? '/api/patient/ai' : '/api/ai';
  const doctorBase = patient ? '/api/patient/doctor-chat' : '/api/ai/doctor';
  const chat = useAiChat({
    request,
    base: aiBase,
    lang,
    extraBody: patient ? { profile_id: profileId } : undefined,
    onAction,
  });

  useEffect(() => {
    let live = true;
    request(aiBase + '/status').then((s) => { if (live) setStatus(s); }).catch(() => { if (live) setStatus({ live: false }); });
    return () => { live = false; };
  }, [request, aiBase]);

  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  const share = () => {
    const last = [...chat.messages].reverse().find((m) => m.role === 'assistant');
    const quote = String(last?.content || '').trim().slice(0, 1200);
    setDraft(quote ? `${t(lang, 'shareDoctor')}:\n${quote}` : '');
    setTab('doctor');
  };

  return (
    <div className="ai2-popup-layer">
      <button type="button" className="ai2-popup-backdrop" aria-label={t(lang, 'close')} onClick={onClose} />
      <section className="ai2-popup-shell" role="dialog" aria-modal="true" aria-label={t(lang, 'title')}>
        {tab === 'ai' ? (
          <AiChatSurface
            variant="popup"
            patient={patient}
            lang={lang}
            onLangChange={setLang}
            chat={chat}
            status={status}
            suggestions={suggestions(lang, patient)}
            onDoctor={() => setTab('doctor')}
            onShareDoctor={share}
            onClose={onClose}
          />
        ) : (
          <DoctorChatPanel
            mode={patient ? 'patient' : 'staff'}
            request={request}
            base={doctorBase}
            profileId={profileId}
            userId={userId}
            lang={lang}
            draft={draft}
            onDraftConsumed={() => setDraft('')}
            onBack={() => setTab('ai')}
          />
        )}
      </section>
    </div>
  );
}

export function AiPopup({ patient = false, profileId, userId, request, onAction, hidden = false }) {
  const [open, setOpen] = useState(false);
  const [lang] = useStored(patient ? 'pa.ai.lang' : 'clinic.ai.lang', 'vi');
  useEffect(() => { if (hidden) setOpen(false); }, [hidden]);
  if (hidden) return null;
  return (
    <>
      {!open && (
        <button type="button" className={`ai2-fab${patient ? ' patient' : ''}`} onClick={() => setOpen(true)} aria-label={t(lang, 'title')} title={t(lang, 'title')}>
          <Icon name="message" size={24} /><span>{t(lang, 'title')}</span>
        </button>
      )}
      {open && <PopupBody patient={patient} profileId={profileId} userId={userId} request={request} onAction={onAction} onClose={() => setOpen(false)} />}
    </>
  );
}

export default AiPopup;