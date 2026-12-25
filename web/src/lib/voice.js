// Giọng nói bằng Web Speech API của trình duyệt: nhận giọng nói và đọc câu trả lời.
// Chrome/Edge cần mạng cho nhận dạng; trình duyệt có thể gửi âm thanh tới máy chủ của hãng.
export const voiceSupported = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
export const speakSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function startListening({ lang = 'vi-VN', onResult, onError, onEnd } = {}) {
  if (typeof window === 'undefined') { onError?.('unsupported'); return () => {}; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { onError?.('unsupported'); return () => {}; }
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    const text = e.results?.[0]?.[0]?.transcript || '';
    if (text) onResult?.(text);
  };
  rec.onerror = (e) => onError?.(e.error || 'error');
  rec.onend = () => onEnd?.();
  try { rec.start(); } catch { onError?.('start'); }
  return () => { try { rec.stop(); } catch { /* đã dừng */ } };
}

// Câu đang đọc: stopSpeaking() hủy và chốt callback đúng một lần.
let current = null;

export function stopSpeaking() {
  const st = current;
  current = null;
  try { window.speechSynthesis?.cancel(); } catch { /* không có */ }
  if (st && !st.done) {
    st.done = true;
    try { st.onEnd?.(); } catch { /* callback không làm hỏng luồng */ }
  }
}

export function speak(text, { lang = 'vi-VN', onStart, onEnd, onError } = {}) {
  if (!speakSupported()) return false;
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
    .replace(/[*_#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 2000);
  if (!clean) return false;
  stopSpeaking();
  let u;
  try { u = new SpeechSynthesisUtterance(clean); } catch (e) { try { onError?.(e); } catch { /* bỏ qua */ } return false; }
  u.lang = lang;
  const st = { u, done: false, onEnd };
  const settle = (fn, arg) => {
    if (st.done) return;
    st.done = true;
    if (current === st) current = null;
    try { fn?.(arg); } catch { /* callback không làm hỏng luồng */ }
  };
  u.onstart = () => { try { onStart?.(); } catch { /* bỏ qua */ } };
  u.onend = () => settle(onEnd);
  u.onerror = (e) => settle(onError, e?.error || e);
  current = st;
  try { window.speechSynthesis.speak(u); } catch (e) { settle(onError, e); return false; }
  return true;
}