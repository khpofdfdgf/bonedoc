import { useCallback, useEffect, useRef, useState } from 'react';

// Thông điệp lỗi gọn để hiển thị; không ném lỗi ra ngoài component.
const errorMessage = (e) => {
  if (!e) return 'Có lỗi xảy ra';
  if (typeof e === 'string') return e;
  return e.message || e.error || String(e);
};

// Hook hội thoại AI dùng chung cho staff api và patient papi.
// request(path, method, body) trả dữ liệu đã parse; base = '/api/ai' hoặc '/api/patient/ai'.
export function useAiChat({ request, base, lang = 'vi', extraBody, onAction } = {}) {
  const [convs, setConvs] = useState([]);
  const [conv, setConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [pending, setPending] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  // extraBody (ví dụ profile_id) và hàm callback có thể đổi mà không làm mới closure.
  const requestRef = useRef(request);
  const baseRef = useRef(base);
  const langRef = useRef(lang);
  const extraRef = useRef(extraBody);
  const actionRef = useRef(onAction);
  const convRef = useRef(conv);
  requestRef.current = request;
  baseRef.current = base;
  langRef.current = lang;
  extraRef.current = extraBody;
  actionRef.current = onAction;
  convRef.current = conv;

  const call = useCallback((path, method = 'GET', body) => {
    const req = requestRef.current;
    if (typeof req !== 'function') return Promise.reject(new Error('Thiếu hàm request'));
    return req(path, method, body);
  }, []);

  const reload = useCallback(async () => {
    try {
      const d = await call(baseRef.current + '/conversations');
      const items = Array.isArray(d) ? d : (d && Array.isArray(d.items) ? d.items : []);
      setConvs(items);
      return items;
    } catch (e) {
      setError(errorMessage(e));
      return [];
    }
  }, [call]);

  useEffect(() => { reload(); }, [reload, base]);

  const open = useCallback(async (id) => {
    if (!id) return undefined;
    setError(null);
    try {
      const d = await call(baseRef.current + '/conversations/' + encodeURIComponent(id));
      const c = (d && d.conversation) || { id, title: '' };
      convRef.current = c;
      setConv(c);
      setMessages(Array.isArray(d?.messages) ? d.messages : []);
      setPending([]);
      return d;
    } catch (e) {
      setError(errorMessage(e));
      return undefined;
    }
  }, [call]);

  const newChat = useCallback(() => {
    convRef.current = null;
    setConv(null);
    setMessages([]);
    setPending([]);
    setError(null);
  }, []);

  const send = useCallback(async (text) => {
    const message = String(text ?? '').trim();
    if (!message) return undefined;
    const conversationId = convRef.current?.id ?? null;
    setError(null);
    setSending(true);
    setMessages((m) => [...m, { role: 'user', content: message }]);
    try {
      const body = {
        message,
        conversation_id: conversationId,
        language: langRef.current,
        ...(extraRef.current || {}),
      };
      const r = await call(baseRef.current + '/chat', 'POST', body);
      if (!r) return undefined;
      if (r.conversation_id) {
        const next = { id: r.conversation_id, title: convRef.current?.title || message.slice(0, 120) };
        convRef.current = next;
        setConv(next);
      }
      setMessages((m) => [...m, {
        role: 'assistant',
        content: r.text ?? '',
        meta: { sources: r.sources, provider: r.provider, model: r.model },
      }]);
      setPending(Array.isArray(r.pending) ? r.pending : []);
      if (typeof actionRef.current === 'function') {
        if (r.client_action) {
          try { actionRef.current(r.client_action, r); } catch { /* callback của trang */ }
        }
        for (const a of Array.isArray(r.actions) ? r.actions : []) {
          try { actionRef.current(a, r); } catch { /* callback của trang */ }
        }
      }
      reload();
      return r;
    } catch (e) {
      setError(errorMessage(e));
      return undefined;
    } finally {
      setSending(false);
    }
  }, [call, reload]);

  const confirm = useCallback(async (p) => {
    const id = p && typeof p === 'object' ? p.id : p;
    if (!id) return undefined;
    setError(null);
    try {
      const r = await call(baseRef.current + '/confirm', 'POST', { id, ...(extraRef.current || {}) });
      setPending((xs) => xs.filter((x) => x.id !== id));
      return r;
    } catch (e) {
      setError(errorMessage(e));
      return undefined;
    }
  }, [call]);

  const cancelPending = useCallback((id) => {
    setPending((xs) => xs.filter((x) => x.id !== id));
  }, []);

  return {
    convs,
    conv,
    convId: conv?.id ?? null,
    messages,
    pending,
    sending,
    error,
    open,
    newChat,
    send,
    confirm,
    cancelPending,
    reload,
  };
}

export default useAiChat;