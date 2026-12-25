// Hộp thư bác sĩ: trả lời tin nhắn bệnh nhân, chỉ thấy cuộc trong quyền.
import { api } from '../lib/api.js';
import { useStored } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import DoctorChatPanel from '../ai/DoctorChatPanel.jsx';
import { LANGS, t } from '../ai/i18n.js';

export default function DoctorChat() {
  const [lang, setLang] = useStored('clinic.ai.lang', 'vi');
  const { user } = useSession();
  return (
    <div data-page-ai="doctor-chat">
      <div className="ai2-modebar">
        <span className="ai2-modebar-title">{t(lang, 'doctorHint')}</span>
        <label className="ai2-lang">
          <select aria-label={t(lang, 'language')} value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.native}</option>)}
          </select>
        </label>
      </div>
      <div className="ai2-page">
        <DoctorChatPanel mode="staff" request={api} base="/api/ai/doctor" userId={user.id} lang={lang} />
      </div>
    </div>
  );
}