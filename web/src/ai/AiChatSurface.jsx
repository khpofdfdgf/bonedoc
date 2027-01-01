import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../ui/Icon.jsx';
import { speak, speakSupported, startListening, stopSpeaking, voiceSupported } from '../lib/voice.js';
import { AiMarkdown } from './AiMarkdown.jsx';
import { LANGS, t } from './i18n.js';
import './ai.css';
import './ai-extra.css';

const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
const errText = (e) => (typeof e === 'string' ? e : e?.message || String(e || ''));

function Sources({ list, lang }) {
  if (!Array.isArray(list) || !list.length) return null;
  return (
    <div className="ai2-sources">
      <b>{t(lang, 'sources')}</b>
      <ul>
        {list.map((s, i) => (
          <li key={i}>
            {isHttp(s?.url)
              ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a>
              : <span>{s?.title || s?.kind || ''}</span>}
            {s?.kind && <span className="ai2-source-kind"> · {s.kind}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Bề mặt chat dùng chung: popup (ngăn kéo), gemini (toàn trang) và split (cạnh bác sĩ).
export function AiChatSurface({
  variant = 'popup',
  patient = false,
  lang = 'vi',
  onLangChange,
  chat,
  title,
  status,
  suggestions = [],
  emptyTitle,
  emptyHint,
  onDoctor,
  onShareDoctor,
  onClose,
}) {
  const c = chat || {};
  const messages = useMemo(() => (Array.isArray(c.messages) ? c.messages : []), [c.messages]);
  const convs = useMemo(() => (Array.isArray(c.convs) ? c.convs : []), [c.convs]);
  const pending = useMemo(() => (Array.isArray(c.pending) ? c.pending : []), [c.pending]);
  const sending = !!c.sending;
  const langCode = String(lang || 'vi').toLowerCase().split(/[-_]/)[0];
  const speech = LANGS.find((l) => l.code === langCode)?.speech || LANGS[0].speech;

  const [text, setText] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [confirming, setConfirming] = useState(null);

  const listRef = useRef(null);
  const recRef = useRef(null);
  const chatRef = useRef(c);
  const spokenRef = useRef(null);
  const wasSending = useRef(false);
  chatRef.current = c;

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, pending.length, sending, variant]);

  useEffect(() => () => { recRef.current?.(); stopSpeaking(); }, []);

  const sendText = useCallback((value) => {
    const v = String(value ?? '').trim();
    if (!v) return;
    setText('');
    chatRef.current.send?.(v);
  }, []);

  const stopVoice = useCallback((off = true) => {
    recRef.current?.();
    recRef.current = null;
    setListening(false);
    stopSpeaking();
    setSpeaking(false);
    if (off) setVoiceMode(false);
  }, []);

  const toggleMic = useCallback(() => {
    if (listening) {
      recRef.current?.();
      recRef.current = null;
      setListening(false);
      return;
    }
    if (!voiceSupported()) return;
    stopSpeaking();
    setSpeaking(false);
    setVoiceOpen(true);
    setVoiceMode(true);
    setListening(true);
    recRef.current = startListening({
      lang: speech,
      onResult: (txt) => {
        setListening(false);
        const v = String(txt || '').trim();
        if (v) sendText(v);
      },
      onError: () => setListening(false),
      onEnd: () => setListening(false),
    });
  }, [listening, speech, sendText]);

  // Chỉ tự đọc câu trả lời mới đến sau một lượt gửi khi đang bật chế độ giọng nói.
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (sending) { wasSending.current = true; return; }
    if (!wasSending.current) { spokenRef.current = last || null; return; }
    wasSending.current = false;
    if (!voiceMode || !speakSupported()) { spokenRef.current = last || null; return; }
    if (last && last.role === 'assistant' && last !== spokenRef.current) {
      spokenRef.current = last;
      const content = String(last.content || '').trim();
      if (content) {
        setSpeaking(true);
        const ok = speak(content, {
          lang: speech,
          onStart: () => setSpeaking(true),
          onEnd: () => setSpeaking(false),
          onError: () => setSpeaking(false),
        });
        if (!ok) setSpeaking(false);
      }
    }
  }, [messages, sending, voiceMode, speech]);

  const submit = (e) => {
    e.preventDefault();
    const v = text.trim();
    if (!v || chatRef.current.sending) return;
    sendText(v);
  };

  const chooseConv = (id) => {
    chatRef.current.open?.(id);
    setSidebarOpen(false);
  };

  const doConfirm = async (p) => {
    setConfirming(p.id);
    try { await chatRef.current.confirm?.(p); } catch { /* hook đã giữ lỗi */ } finally { setConfirming(null); }
  };

  const live = typeof status === 'object' && status !== null ? status.live : status;
  const empty = messages.length === 0 && pending.length === 0;
  const voiceLabel = listening ? t(lang, 'listening')
    : sending ? t(lang, 'thinking')
      : speaking ? t(lang, 'speaking')
        : t(lang, 'tapToSpeak');
  const msgClass = (role) => 'ai-msg ' + role + (patient ? ' pa-card' : '') + ' ai2-msg';

  return (
    <div className={`ai2 ai2-${variant}${patient ? ' is-patient' : ''}`} data-variant={variant}>
      {variant === 'gemini' && (
        <>
          <aside id="ai2-sidebar" className={`ai2-side${sidebarOpen ? ' open' : ''}`} aria-label={t(lang, 'history')}>
            <div className="ai2-side-head">
              <button type="button" className="ai2-new" onClick={() => { chatRef.current.newChat?.(); setSidebarOpen(false); }}>
                <Icon name="plus" size={17} />{t(lang, 'newChat')}
              </button>
            </div>
            <div className="ai2-side-title">{t(lang, 'history')}</div>
            <div className="ai2-side-list">
              {convs.length ? convs.map((cv) => (
                <button
                  type="button"
                  key={cv.id}
                  className={`ai2-conv${c.conv?.id === cv.id ? ' on' : ''}`}
                  onClick={() => chooseConv(cv.id)}
                >
                  <Icon name="message" size={15} />
                  <span>{cv.title || t(lang, 'newChat')}</span>
                </button>
              )) : <p className="ai2-empty-note">{t(lang, 'noConversations')}</p>}
            </div>
          </aside>
          {sidebarOpen && <button type="button" className="ai2-scrim" aria-label={t(lang, 'close')} onClick={() => setSidebarOpen(false)} />}
        </>
      )}

      <div className="ai2-main">
        <header className="ai2-head">
          {variant === 'gemini' && (
            <button
              type="button"
              className="ai2-icon-btn ai2-side-toggle"
              aria-label={t(lang, 'history')}
              aria-controls="ai2-sidebar"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <Icon name="panel-left" size={18} />
            </button>
          )}
          <div className="ai2-title">
            <span className="ai2-title-icon"><Icon name="message" size={19} /></span>
            <div className="ai2-title-text">
              <strong>{title || t(lang, 'title')}</strong>
              {status !== undefined && (
                <span className="ai2-status">
                  <i className={live ? 'on' : ''} aria-hidden="true" />
                  {live ? t(lang, 'online') : t(lang, 'offline')}
                </span>
              )}
            </div>
          </div>
          <div className="ai2-head-actions">
            {onDoctor && (
              <div className="ai2-switch" role="group" aria-label={t(lang, 'chooseDoctor')}>
                <button type="button" className="on" aria-pressed="true">{t(lang, 'ai')}</button>
                <button type="button" aria-pressed="false" onClick={onDoctor}>
                  <Icon name="stethoscope" size={15} />{t(lang, 'doctor')}
                </button>
              </div>
            )}
            <label className="ai2-lang">
              <Icon name="globe" size={16} />
              <select aria-label={t(lang, 'language')} value={langCode} onChange={(e) => onLangChange?.(e.target.value)}>
                {LANGS.map((l) => <option key={l.code} value={l.code}>{l.native}</option>)}
              </select>
            </label>
            {onShareDoctor && (
              <button type="button" className="ai2-icon-btn ai2-share" aria-label={t(lang, 'shareDoctor')} title={t(lang, 'shareDoctor')} onClick={onShareDoctor}>
                <Icon name="stethoscope" size={17} />
              </button>
            )}
            {onClose && (
              <button type="button" className="ai2-icon-btn" aria-label={t(lang, 'close')} title={t(lang, 'close')} onClick={onClose}>
                <Icon name="x" size={18} />
              </button>
            )}
          </div>
        </header>

        <div className="ai2-messages" ref={listRef} data-ai="messages" role="log" aria-live="polite" aria-relevant="additions">
          {empty ? (
            <div className="ai2-welcome">
              <div className="ai2-welcome-mark"><Icon name="message" size={28} /></div>
              <h2>{emptyTitle || t(lang, 'emptyTitle')}</h2>
              <p>{emptyHint || t(lang, 'emptyHint')}</p>
              {suggestions.length > 0 && (
                <>
                  {variant === 'gemini' && <div className="ai2-suggest-title">{t(lang, 'suggestions')}</div>}
                  <div className="ai2-suggestions">
                    {suggestions.map((s, i) => (
                      <button type="button" key={i} className="ai2-suggestion" onClick={() => sendText(s.prompt ?? s.label)}>
                        <Icon name={s.icon || 'message'} size={18} />
                        <span>{s.label}</span>
                        <Icon name="chevron-right" size={16} className="ai2-sug-go" />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="ai2-thread">
              {messages.map((m, i) => (
                <div key={m.id ?? i} className={msgClass(m.role)}>
                  <div className="ai2-msg-head">
                    <span className="ai2-avatar"><Icon name={m.role === 'user' ? 'user' : 'message'} size={13} /></span>
                    <b>{m.role === 'user' ? t(lang, 'you') : t(lang, 'ai')}</b>
                  </div>
                  <div className={`ai2-msg-content${m.role === 'assistant' ? ' ai2-md-content' : ''}`}>
                    {m.role === 'assistant' ? <AiMarkdown text={m.content} /> : m.content}
                  </div>
                  {m.role !== 'user' && <Sources list={m.meta?.sources} lang={lang} />}
                  {m.role === 'assistant' && m.meta?.provider && (
                    <div className="ai2-meta">{m.meta.provider}{m.meta.model ? ` · ${m.meta.model}` : ''}</div>
                  )}
                </div>
              ))}
              {pending.map((p) => (
                <div key={p.id} className={msgClass('assistant') + ' ai2-pending'}>
                  <div className="ai2-msg-head">
                    <span className="ai2-avatar"><Icon name="message" size={13} /></span>
                    <b>{t(lang, 'ai')}</b>
                  </div>
                  <p>{p.summary}</p>
                  <div className="ai2-pending-actions">
                    <button type="button" className="ai2-btn primary" disabled={confirming === p.id} onClick={() => doConfirm(p)}>
                      <Icon name="check" size={16} />{t(lang, 'confirm')}
                    </button>
                    <button type="button" className="ai2-btn" onClick={() => chatRef.current.cancelPending?.(p.id)}>
                      <Icon name="x" size={16} />{t(lang, 'cancel')}
                    </button>
                  </div>
                </div>
              ))}
              {sending && (
                <div className="ai2-typing" aria-live="polite">
                  <span /><span /><span /><b>{t(lang, 'thinking')}</b>
                </div>
              )}
            </div>
          )}
        </div>

        {c.error && <div className="ai2-error" role="alert"><Icon name="info" size={17} /><span>{errText(c.error)}</span></div>}

        {voiceOpen && (
          <div className={`ai2-voice-dock${listening ? ' listening' : ''}${speaking ? ' speaking' : ''}`} role="group" aria-label={t(lang, 'voice')}>
            <div className="ai2-voice-state" aria-live="polite">
              <span className="ai2-voice-orb"><Icon name="message" size={18} /></span>
              <span>{voiceLabel}</span>
            </div>
            <div className="ai2-voice-actions">
              <button
                type="button"
                className="ai2-btn"
                aria-label={t(lang, 'voice')}
                aria-pressed={listening}
                disabled={!voiceSupported()}
                onClick={toggleMic}
              >
                <Icon name="message" size={16} />{listening ? t(lang, 'listening') : t(lang, 'voice')}
              </button>
              <button type="button" className="ai2-btn" aria-label={t(lang, 'stop')} onClick={() => stopVoice(true)}>
                <Icon name="x" size={16} />{t(lang, 'stop')}
              </button>
            </div>
          </div>
        )}

        <div className="ai2-composer-area">
          <form className="ai2-composer" data-form="ai-chat" onSubmit={submit}>
            <input
              name="message"
              aria-label={t(lang, 'typeMessage')}
              placeholder={t(lang, 'placeholder')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              autoComplete="off"
            />
            <button
              type="button"
              className="ai2-voice-btn"
              aria-label={t(lang, 'voice')}
              aria-expanded={voiceOpen}
              onClick={() => {
                if (voiceOpen) { stopVoice(true); setVoiceOpen(false); } else { setVoiceOpen(true); setVoiceMode(true); }
              }}
            >
              <Icon name={voiceOpen ? 'x' : 'message'} size={18} />
            </button>
            <button type="submit" className="ai2-send" aria-label={t(lang, 'send')} aria-busy={sending}>
              <Icon name="chevron-right" size={18} /><span className="ai2-send-label">{t(lang, 'send')}</span>
            </button>
          </form>
          <div className="ai2-foot">
            <span>{t(lang, 'aiDisclaimer')}</span>
            {patient && <span className="ai2-patient-tag">{t(lang, 'patient')}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AiChatSurface;