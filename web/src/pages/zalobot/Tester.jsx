// Thử chatbot: khung chat giả lập chạy đúng máy trạng thái như webhook Zalo. Không gửi gì ra ngoài.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useInterval } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { Button, Card } from '../../ui/index.js';
import { Messages } from './Chat.jsx';
import s from './zalobot.module.css';

const QUICK = [['1', 'Đặt lịch'], ['2', 'Xem/hủy lịch'], ['3', 'Số thứ tự'], ['4', 'Giờ & địa chỉ'], ['5', 'Gặp nhân viên'], ['0', 'Về menu']];

export default function Tester() {
  const { user } = useSession();
  const uid = 'sim-' + user.id;
  const [messages, setMessages] = useState([]);
  const [devCode, setDevCode] = useState(null);
  const [text, setText] = useState('');
  const [handoff, setHandoff] = useState(false);

  const refresh = async () => {
    try {   // chỉ mở chi tiết khi cuộc trò chuyện thử đã tồn tại (tránh 404)
      const all = await api('/api/zalobot/conversations', 'GET', undefined, { quiet: true });
      if (!all.some((c) => c.zalo_uid === uid)) return;
      const c = await api(`/api/zalobot/conversations/${uid}`, 'GET', undefined, { quiet: true }); setMessages(c.messages); setHandoff(!!c.handoff);
    } catch { /* chưa tải được: bỏ qua */ }
  };
  useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useInterval(() => { if (handoff) refresh(); }, 4000);   // nhân viên trả lời ở tab Hội thoại thì hiện ở đây

  const [send, sending] = useAction(async (t) => {
    const r = await api('/api/zalobot/simulate', 'POST', { text: t });
    setMessages((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
    setDevCode(r.dev_code); setHandoff(!!r.handoff);
    return r;
  });
  const [reset, resetting] = useAction(async () => { await api('/api/zalobot/simulate', 'POST', { reset: true }); setMessages([]); setDevCode(null); setHandoff(false); });
  const submit = async (e) => { e.preventDefault(); const t = text.trim(); if (!t) return; setText(''); await send(t); };

  return (
    <div data-testid="zb-tester">
      <Card title="Thử chatbot" icon="message" actions={<Button icon="refresh" busy={resetting} onClick={reset}>Bắt đầu lại</Button>}>
        <p className="muted" style={{ marginTop: 0 }}>Chạy đúng máy trạng thái của webhook Zalo. Đặt lịch ở đây tạo lịch hẹn thật (nguồn Zalo, chờ xác nhận); tin ra chỉ hiện tại đây, không gửi qua Zalo.</p>
        <Messages messages={messages} testid="zb-chat" />
        {devCode && <div className={s.hint} data-testid="zb-devcode">Mã xác minh mô phỏng (chế độ thử, không gửi SMS thật): <b>{devCode}</b></div>}
        {handoff && <div className={s.hint}>Đã chuyển nhân viên. Trả lời ở tab "Hội thoại"; tin trả lời sẽ hiện ở đây.</div>}
        <div className={s.quick}>
          {QUICK.map(([k, l]) => <Button key={k} disabled={sending} onClick={() => send(k)}>{k}. {l}</Button>)}
        </div>
        <form className={s.compose} onSubmit={submit}>
          <input name="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nhập tin nhắn như người dùng Zalo…" maxLength={1000} autoComplete="off" aria-label="Tin nhắn" />
          <Button variant="pri" type="submit" icon="message" busy={sending}>Gửi</Button>
        </form>
      </Card>
    </div>
  );
}
