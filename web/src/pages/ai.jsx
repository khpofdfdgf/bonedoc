// Trợ lý AI cho nhân viên: hỏi đáp theo vai trò, RAG, internet, công cụ thao tác và thêm tri thức.
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { go } from '../lib/router.js';
import { useSession } from '../lib/session.js';
import { speak, speakSupported, startListening, stopSpeaking, voiceSupported } from '../lib/voice.js';
import { Async, Button, Card, Field, FormGrid, Muted, Select, Table, Tabs, Tag, toast } from '../ui/index.js';

const TABS = [{ key: 'chat', label: 'Trò chuyện', icon: 'message' }, { key: 'knowledge', label: 'Tri thức', icon: 'database' }];
const SCOPE = { global: 'Dùng chung toàn nền tảng (y khoa)', clinic: 'Riêng phòng khám' };
const CATEGORY = { medical: 'Y khoa', admin: 'Hành chính', revenue: 'Doanh thu', hr: 'Nhân sự', other: 'Khác' };
const AUDIENCE = { staff: 'Nhân viên', patient: 'Bệnh nhân', all: 'Tất cả' };
const CONTRIBUTOR = ['owner', 'admin', 'manager', 'doctor', 'pharmacist', 'accountant', 'hr'];

function Sources({ list }) {
  if (!list?.length) return null;
  return (
    <div className="ai-sources">
      <Muted>Nguồn:</Muted>
      <ul>
        {list.map((s, i) => <li key={i}>{s.url && /^https?:\/\//i.test(s.url) ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a> : <span>{s.title || s.kind}</span>}{s.kind && <Tag>{s.kind}</Tag>}</li>)}
      </ul>
    </div>
  );
}

function Chat({ status }) {
  const list = useApi('/api/ai/conversations');
  const [conv, setConv] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [pending, setPending] = useState([]);
  const [voiceOn, setVoiceOn] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [msgs, pending]);
  useEffect(() => () => { recRef.current?.(); stopSpeaking(); }, []);
  const open = async (id) => {
    const r = await api('/api/ai/conversations/' + id);
    setConv(id); setMsgs(r.messages || []); setPending([]);
  };
  const [runSend, sending] = useAction(async (message) => {
    if (!message) return undefined;
    setText('');
    setMsgs((m) => [...m, { role: 'user', content: message }]);
    const r = await api('/api/ai/chat', 'POST', { message, conversation_id: conv });
    setConv(r.conversation_id);
    setMsgs((m) => [...m, { role: 'assistant', content: r.text, meta: { sources: r.sources, provider: r.provider, model: r.model } }]);
    setPending(r.pending || []);
    for (const a of r.actions || []) if (a.type === 'navigate') go(a.page);
    if (voiceOn) speak(r.text);
    list.reload();
    return r;
  });
  const send = (e) => { e.preventDefault(); runSend(text.trim()); };
  const toggleMic = () => {
    if (listening) { recRef.current?.(); setListening(false); return; }
    if (!voiceSupported()) { toast('Trình duyệt này không hỗ trợ nhận giọng nói'); return; }
    setVoiceOn(true);
    setListening(true);
    recRef.current = startListening({
      onResult: (t) => { setListening(false); setText(t); runSend(t); },
      onError: (e) => { setListening(false); if (e === 'not-allowed') toast('Bạn cần cho phép dùng micro', true); },
      onEnd: () => setListening(false),
    });
  };
  const [confirm, confirming] = useAction(async (p) => {
    const r = await api('/api/ai/confirm', 'POST', { id: p.id });
    setPending((xs) => xs.filter((x) => x.id !== p.id));
    toast(r.document ? 'Đã lưu tri thức' : 'Đã thực hiện');
    return r;
  });
  return (
    <div className="ai-chat">
      <Card title="Cuộc trò chuyện" icon="message">
        <div className="toolbar">
          <Button variant="pri" icon="plus" onClick={() => { setConv(null); setMsgs([]); setPending([]); }}>Mới</Button>
          <Async state={list}>{(d) => (
            <Select aria-label="Cuộc trò chuyện trước" value={conv || ''} onChange={(e) => e.target.value && open(e.target.value)} options={[{ value: '', label: 'Mở cuộc trước…' }, ...d.items.map((c) => ({ value: c.id, label: c.title }))]} />
          )}</Async>
        </div>
        {status && !status.live && <p className="warn">Chưa có nhà cung cấp AI thật. Quản trị hệ thống cần thêm khóa ở /platform &gt; AI &amp; RAG.</p>}
        <div className="ai-messages" ref={box} data-ai="messages">
          {!msgs.length && <Muted>Hỏi về thuốc, triệu chứng, lịch khám hoặc dữ liệu trong quyền của bạn.</Muted>}
          {msgs.map((m, i) => (
            <div key={i} className={'ai-msg ' + m.role}>
              <b>{m.role === 'user' ? 'Bạn' : 'AI'}</b>
              <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
              {m.meta?.sources && <Sources list={m.meta.sources} />}
              {m.meta?.provider && <small className="muted">{m.meta.provider} · {m.meta.model}</small>}
            </div>
          ))}
          {pending.map((p) => (
            <div key={p.id} className="ai-msg assistant">
              <b>AI đề nghị</b>
              <p>{p.summary}</p>
              <Button variant="pri" icon="check" busy={confirming} onClick={() => confirm(p)}>Xác nhận</Button>
              <Button variant="ghost" icon="x" onClick={() => setPending((xs) => xs.filter((x) => x.id !== p.id))}>Bỏ</Button>
            </div>
          ))}
        </div>
        <form onSubmit={send} className="toolbar" data-form="ai-chat">
          <input name="message" aria-label="Câu hỏi" placeholder="Nhập câu hỏi…" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} autoComplete="off" />
          {voiceSupported() && <Button type="button" variant={listening ? 'danger' : undefined} icon="message" onClick={toggleMic} aria-pressed={listening}>{listening ? 'Đang nghe…' : 'Nói'}</Button>}
          {speakSupported() && <Button type="button" variant={voiceOn ? 'pri' : 'ghost'} icon="message" onClick={() => { setVoiceOn((v) => !v); if (voiceOn) stopSpeaking(); }} aria-pressed={voiceOn}>Đọc</Button>}
          <Button variant="pri" type="submit" icon="send" busy={sending}>Gửi</Button>
        </form>
        <Muted>AI chỉ hỗ trợ, không thay bác sĩ. Không nhập họ tên, SĐT, CCCD hoặc địa chỉ bệnh nhân. Nhận giọng nói do trình duyệt xử lý; Chrome/Edge có thể cần mạng.</Muted>
      </Card>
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