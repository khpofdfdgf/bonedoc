// Giọng nói bằng Web Speech API của trình duyệt: nhận giọng nói và đọc câu trả lời.
// Chrome/Edge cần mạng cho nhận dạng; trình duyệt có thể gửi âm thanh tới máy chủ của hãng.
export const voiceSupported = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
export const speakSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function startListening({ lang = 'vi-VN', onResult, onError, onEnd } = {}) {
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

export function stopSpeaking() {
  try { window.speechSynthesis?.cancel(); } catch { /* không có */ }
}

export function speak(text, { lang = 'vi-VN' } = {}) {
  if (!speakSupported()) return false;
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
    .replace(/[*_#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 2000);
  if (!clean) return false;
  stopSpeaking();
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = lang;
  window.speechSynthesis.speak(u);
  return true;
}