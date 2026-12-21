// Khung chat dùng chung: danh sách tin + ô nhập. Tin vào (người dùng Zalo) nằm bên phải, tin ra (bot/nhân viên) bên trái.
import { useEffect, useRef } from 'react';
import { cx } from '../../lib/format.js';
import s from './zalobot.module.css';

export const hhmm = (iso) => { try { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; } catch { return ''; } };

export function Messages({ messages, testid }) {
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [messages]);
  return (
    <div className={s.chat} ref={box} data-testid={testid} role="log" aria-live="polite">
      {messages.length === 0 && <p className="muted" style={{ margin: 'auto' }}>Chưa có tin nhắn.</p>}
      {messages.map((m) => (
        <div key={m.id} className={cx(s.msg, m.dir === 'in' ? s.in : s.out, m.payload?.staff && s.staff)} data-dir={m.dir}>
          {m.text}
          <small>{m.payload?.staff ? `${m.payload.staff} · ` : ''}{hhmm(m.at)}{m.mode === 'sim' ? ' · thử' : ''}</small>
        </div>
      ))}
    </div>
  );
}
