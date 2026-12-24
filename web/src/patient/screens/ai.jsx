// Trợ lý AI cho bệnh nhân: hỏi đáp theo hồ sơ đang chọn, đặt/hủy lịch qua bước xác nhận.
import { useEffect, useRef, useState } from 'react';
import { papi } from '../lib.js';
import { Btn, Card, Icon, Screen, Section, Spinner } from '../ui.jsx';
import { speak, speakSupported, startListening, stopSpeaking, voiceSupported } from '../../lib/voice.js';

function Sources({ list }) {
  if (!list?.length) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <small>Nguồn: </small>
      {list.map((s, i) => <span key={i}>{i > 0 ? ' · ' : ''}{s.url && /^https?:\/\//i.test(s.url) ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a> : <span>{s.title || s.kind}</span>}</span>)}
    </div>
  );
}

export default function AiChat({ profile }) {
  const [convs, setConvs] = useState([]);
  const [conv, setConv] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [pending, setPending] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [voiceOn, setVoiceOn] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  const box = useRef(null);
  useEffect(() => { papi('/ai/conversations', 'GET').then((d) => setConvs(d.items || [])).catch(() => {}); }, []);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [msgs, pending]);
  useEffect(() => () => { recRef.current?.(); stopSpeaking(); }, []);
  const open = async (id) => {
    const r = await papi('/ai/conversations/' + id, 'GET');
    setConv(id); setMsgs(r.messages || []); setPending([]);
  };
  const sendText = async (message) => {
    if (!message || busy) return;
    setBusy(true); setErr(''); setText('');
    setMsgs((m) => [...m, { role: 'user', content: message }]);
    try {
      const r = await papi('/ai/chat', 'POST', { message, conversation_id: conv, profile_id: profile?.id });
      setConv(r.conversation_id);
      setMsgs((m) => [...m, { role: 'assistant', content: r.text, meta: { sources: r.sources, provider: r.provider, model: r.model } }]);
      setPending(r.pending || []);
      for (const a of r.actions || []) if (a.type === 'navigate') location.hash = '#' + a.page;
      if (voiceOn) speak(r.text);
      setConvs((await papi('/ai/conversations', 'GET')).items || []);
    } catch (x) { setErr(x.message || 'Không gửi được câu hỏi'); }
    setBusy(false);
  };
  const send = (e) => { e.preventDefault(); sendText(text.trim()); };
  const toggleMic = () => {
    if (listening) { recRef.current?.(); setListening(false); return; }
    if (!voiceSupported()) { setErr('Trình duyệt này không hỗ trợ nhận giọng nói.'); return; }
    setVoiceOn(true);
    setListening(true);
    recRef.current = startListening({
      onResult: (t) => { setListening(false); setText(t); sendText(t); },
      onError: (e) => { setListening(false); if (e === 'not-allowed') setErr('Bạn cần cho phép dùng micro.'); },
      onEnd: () => setListening(false),
    });
  };
  const confirm = async (p) => {
    setBusy(true); setErr('');
    try {
      await papi('/ai/confirm', 'POST', { id: p.id, profile_id: profile?.id });
      setPending((xs) => xs.filter((x) => x.id !== p.id));
      setMsgs((m) => [...m, { role: 'assistant', content: 'Đã thực hiện theo xác nhận của bạn.' }]);
    } catch (x) { setErr(x.message || 'Không thực hiện được'); }
    setBusy(false);
  };
  return (
    <Screen title="Trợ lý AI">
      <Card>
        <p className="pa-muted" style={{ marginTop: 0 }}>Đang hỏi cho hồ sơ: <b>{profile?.full_name || 'của bạn'}</b></p>
        <div className="pa-row-between">
          <Btn kind="secondary" icon="plus" onClick={() => { setConv(null); setMsgs([]); setPending([]); }}>Mới</Btn>
          <select aria-label="Cuộc trò chuyện trước" value={conv || ''} onChange={(e) => e.target.value && open(e.target.value)}>
            <option value="">Cuộc trước…</option>
            {convs.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
      </Card>
      <div ref={box} data-ai="messages" style={{ maxHeight: '55vh', overflow: 'auto' }}>
        {!msgs.length && <Card><p className="pa-muted">Hỏi về thuốc, triệu chứng, lịch khám hoặc kết quả của bạn.</p></Card>}
        {msgs.map((m, i) => (
          <Card key={i}>
            <b>{m.role === 'user' ? 'Bạn' : 'AI'}</b>
            <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{m.content}</div>
            {m.meta?.sources && <Sources list={m.meta.sources} />}
          </Card>
        ))}
        {pending.map((p) => (
          <Card key={p.id}>
            <b>AI đề nghị</b>
            <p>{p.summary}</p>
            <div className="pa-row-between">
              <Btn kind="primary" icon="check" onClick={() => confirm(p)} disabled={busy}>Xác nhận</Btn>
              <Btn kind="ghost" icon="x" onClick={() => setPending((xs) => xs.filter((x) => x.id !== p.id))}>Bỏ</Btn>
            </div>
          </Card>
        ))}
        {busy && <Spinner label="AI đang trả lời…" />}
      </div>
      {err && <Card><p className="warn">{err}</p></Card>}
      <form onSubmit={send} className="pa-card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Câu hỏi" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nhập câu hỏi…" maxLength={4000} style={{ flex: 1, minWidth: 160 }} />
        {voiceSupported() && <Btn kind={listening ? 'secondary' : 'ghost'} icon="message" type="button" onClick={toggleMic}>{listening ? 'Đang nghe…' : 'Nói'}</Btn>}
        {speakSupported() && <Btn kind={voiceOn ? 'primary' : 'ghost'} icon="message" type="button" onClick={() => { setVoiceOn((v) => !v); if (voiceOn) stopSpeaking(); }}>Đọc</Btn>}
        <Btn kind="primary" icon="send" type="submit" disabled={busy}>Gửi</Btn>
      </form>
      <p className="pa-fine">AI không thay bác sĩ. Không nhập SĐT, CCCD, địa chỉ hoặc mã bệnh nhân. Nhận giọng nói do trình duyệt xử lý.</p>
    </Screen>
  );
}