// Tin nhắn bệnh nhân <-> bác sĩ. Dùng chung cho app bệnh nhân, popup và trang nhân viên.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon.jsx';
import { t } from './i18n.js';
import './ai.css';
import './ai-extra.css';

const shortTime = (s) => {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
};
const dayTime = (s) => {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

export default function DoctorChatPanel({
  mode = 'patient',
  request,
  base,
  profileId,
  userId,
  lang = 'vi',
  draft,
  onDraftConsumed,
  onBack,
}) {
  const patient = mode === 'patient';
  const [convs, setConvs] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const activeRef = useRef(null);
  const listRef = useRef(null);
  activeRef.current = active;

  const withProfile = useCallback((path) => {
    if (!patient || !profileId) return path;
    return path + (path.includes('?') ? '&' : '?') + 'profile_id=' + encodeURIComponent(profileId);
  }, [patient, profileId]);

  const loadConvs = useCallback(async () => {
    try {
      const d = await request(withProfile(base + '/conversations'));
      setConvs(Array.isArray(d?.items) ? d.items : []);
      setError('');
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }, [request, base, withProfile]);

  const loadDoctors = useCallback(async () => {
    if (!patient) return;
    try {
      const d = await request(withProfile(base + '/doctors'));
      setDoctors(Array.isArray(d?.items) ? d.items : []);
    } catch { /* danh sách bác sĩ chỉ là gợi ý; cuộc đã có vẫn mở được */ }
  }, [request, base, patient, withProfile]);

  useEffect(() => {
    setLoading(true);
    loadConvs();
    loadDoctors();
    const timer = setInterval(loadConvs, 8000);
    return () => clearInterval(timer);
  }, [loadConvs, loadDoctors]);

  const open = useCallback((c) => {
    setActive(c);
    setMessages([]);
    request(withProfile(base + '/conversations/' + encodeURIComponent(c.id) + '/read'), 'POST', patient ? { profile_id: profileId } : {}).catch(() => {});
  }, [request, base, withProfile, patient, profileId]);

  useEffect(() => {
    const id = active?.id;
    if (!id) return undefined;
    let live = true;
    const load = async () => {
      try {
        const d = await request(withProfile(base + '/conversations/' + encodeURIComponent(id)));
        if (!live) return;
        setMessages(Array.isArray(d?.messages) ? d.messages : []);
        if (d?.conversation) setActive((old) => (old?.id === id ? { ...old, ...d.conversation } : old));
        request(withProfile(base + '/conversations/' + encodeURIComponent(id) + '/read'), 'POST', patient ? { profile_id: profileId } : {}).catch(() => {});
      } catch (e) { if (live) setError(e?.message || String(e)); }
    };
    load();
    const timer = setInterval(load, 5000);
    return () => { live = false; clearInterval(timer); };
  }, [active?.id, request, base, withProfile, patient, profileId]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    if (draft) {
      setText(draft);
      onDraftConsumed?.();
    }
  }, [draft, onDraftConsumed]);

  const start = async (d) => {
    setError('');
    try {
      const r = await request(base + '/conversations', 'POST', {
        profile_id: profileId,
        tenant_code: d.tenant_code,
        doctor_id: d.doctor_id,
      });
      const c = r?.conversation || r;
      await loadConvs();
      if (c?.id) open(c);
    } catch (e) { setError(e?.message || String(e)); }
  };

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || !active || sending) return;
    setSending(true);
    setError('');
    try {
      const r = await request(base + '/conversations/' + encodeURIComponent(active.id) + '/messages', 'POST', {
        ...(patient ? { profile_id: profileId } : {}),
        body,
      });
      setText('');
      if (r?.message) setMessages((m) => [...m, r.message]);
      loadConvs();
    } catch (x) { setError(x?.message || String(x)); }
    setSending(false);
  };

  const toggleStatus = async () => {
    if (!active || patient) return;
    const status = active.status === 'closed' ? 'open' : 'closed';
    try {
      await request(base + '/conversations/' + encodeURIComponent(active.id) + '/status', 'POST', { status });
      setActive({ ...active, status });
      loadConvs();
    } catch (e) { setError(e?.message || String(e)); }
  };

  const title = patient ? t(lang, 'doctor') : t(lang, 'inbox');
  const activeName = patient ? active?.doctor_name : active?.patient_name;
  const activeSub = patient ? active?.tenant_name : (active?.doctor_name ? `${t(lang, 'doctor')}: ${active.doctor_name}` : '');
  const canReply = patient || !active || userId == null || Number(active.doctor_id) === Number(userId);

  return (
    <div className={`ai2 ai2-doctor${active ? ' has-active' : ''}`}>
      <aside className="ai2-doc-list">
        <header className="ai2-doc-head">
          {onBack && <button type="button" className="ai2-icon-btn" onClick={onBack} aria-label={t(lang, 'back')}><Icon name="arrow-left" size={18} /></button>}
          <div className="ai2-title-text"><strong>{title}</strong><span className="ai2-status">{convs.length} {t(lang, 'conversations')}</span></div>
        </header>
        {error && !active && <div className="ai2-error" role="alert"><Icon name="info" size={16} /><span>{error}</span></div>}
        <div className="ai2-doc-scroll">
          {patient && doctors.length > 0 && (
            <section className="ai2-doc-section">
              <h3>{t(lang, 'startChat')}</h3>
              {doctors.map((d) => (
                <button type="button" className="ai2-doc-row" key={`${d.tenant_code}:${d.doctor_id}`} onClick={() => start(d)}>
                  <span className="ai2-doc-avatar"><Icon name="stethoscope" size={19} /></span>
                  <span className="ai2-doc-row-main"><b>{d.doctor_name}</b><small>{d.tenant_name}</small></span>
                  <Icon name="chevron-right" size={17} />
                </button>
              ))}
            </section>
          )}
          <section className="ai2-doc-section">
            <h3>{t(lang, 'history')}</h3>
            {loading ? <p className="ai2-empty-note">…</p> : convs.length ? convs.map((c) => (
              <button type="button" className={`ai2-doc-row${active?.id === c.id ? ' on' : ''}`} key={c.id} onClick={() => open(c)}>
                <span className="ai2-doc-avatar"><Icon name={patient ? 'stethoscope' : 'user'} size={19} /></span>
                <span className="ai2-doc-row-main">
                  <b>{patient ? c.doctor_name : c.patient_name}</b>
                  <small>{c.last_message || c.tenant_name}</small>
                </span>
                <span className="ai2-doc-row-side">
                  <time>{shortTime(c.last_message_at || c.updated_at)}</time>
                  {c.unread > 0 && <i>{c.unread}</i>}
                </span>
              </button>
            )) : <p className="ai2-empty-note">{patient ? t(lang, 'noDoctors') : t(lang, 'noMessages')}</p>}
          </section>
        </div>
      </aside>

      <section className="ai2-doc-chat">
        {!active ? (
          <div className="ai2-doc-empty">
            <Icon name="message" size={34} />
            <b>{t(lang, 'chooseDoctor')}</b>
            <p>{t(lang, 'doctorHint')}</p>
          </div>
        ) : (
          <>
            <header className="ai2-doc-head">
              <button type="button" className="ai2-icon-btn ai2-doc-back" onClick={() => setActive(null)} aria-label={t(lang, 'back')}><Icon name="arrow-left" size={18} /></button>
              <span className="ai2-doc-avatar"><Icon name={patient ? 'stethoscope' : 'user'} size={19} /></span>
              <div className="ai2-title-text"><strong>{activeName}</strong><span className="ai2-status">{active.status === 'closed' ? t(lang, 'closed') : activeSub}</span></div>
              {!patient && <button type="button" className="ai2-btn" onClick={toggleStatus}>{active.status === 'closed' ? t(lang, 'reopen') : t(lang, 'close')}</button>}
            </header>
            <div className="ai2-doc-messages" ref={listRef} data-ai="doctor-messages">
              {messages.length ? messages.map((m) => (
                <div key={m.id} className={`ai2-dmsg${m.mine ? ' mine' : ''}`}>
                  <div>{m.body}</div>
                  <time>{dayTime(m.created_at)}</time>
                </div>
              )) : <p className="ai2-empty-note">{t(lang, 'noMessages')}</p>}
            </div>
            {error && <div className="ai2-error" role="alert"><Icon name="info" size={16} /><span>{error}</span></div>}
            {canReply ? (
              <form className="ai2-composer ai2-doc-composer" onSubmit={send} data-form="doctor-chat">
                <input name="message" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder={t(lang, 'typeMessage')} aria-label={t(lang, 'typeMessage')} disabled={active.status === 'closed'} />
                <button type="submit" className="ai2-send" disabled={!text.trim() || sending || active.status === 'closed'} aria-busy={sending}><Icon name="chevron-right" size={18} /><span className="ai2-send-label">{t(lang, 'send')}</span></button>
              </form>
            ) : <p className="ai2-empty-note">{t(lang, 'onlyDoctorReply')}</p>}
          </>
        )}
      </section>
    </div>
  );
}