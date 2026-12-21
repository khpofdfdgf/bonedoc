// Hội thoại: danh sách người dùng Zalo (hàng chờ nhân viên lên đầu), xem tin, trả lời, đóng.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useAction, useApi, useInterval } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Tag, confirmBox } from '../../ui/index.js';
import { Messages } from './Chat.jsx';
import s from './zalobot.module.css';

export default function Conversations() {
  const [filter, setFilter] = useState('all');
  const [sel, setSel] = useState(null);
  const list = useApi('/api/zalobot/conversations' + (filter === 'handoff' ? '?filter=handoff' : ''));
  useInterval(list.reload, 10000);
  return (
    <div className={s.split} data-testid="zb-conversations">
      <Card title="Người dùng Zalo" icon="users" actions={
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Lọc"><option value="all">Tất cả</option><option value="handoff">Chờ nhân viên</option></select>}>
        <Async state={list}>
          {(rows) => rows.length === 0 ? <Empty text={filter === 'handoff' ? 'Không có ai đang chờ nhân viên' : 'Chưa có hội thoại'} icon="message" /> : (
            <div className={s.list}>
              {rows.map((c) => (
                <button key={c.zalo_uid} type="button" className={`${s.row} ${sel === c.zalo_uid ? s.on : ''}`} onClick={() => setSel(c.zalo_uid)} data-uid={c.zalo_uid}>
                  <strong>{c.display_name || c.zalo_uid}
                    {c.handoff && <Tag tone={c.needs_reply ? 'bad' : 'warn'}>{c.needs_reply ? 'Cần trả lời' : 'Chờ nhân viên'}</Tag>}
                    {c.simulated && <Tag>Thử</Tag>}{c.verified && <Tag tone="ok">Đã xác minh SĐT</Tag>}
                  </strong>
                  <span className={s.last}>{c.last ? `${c.last.dir === 'in' ? 'Khách' : 'Bot'}: ${c.last.text}` : ''}</span>
                  <span className={s.last}>{c.last_at ? date(c.last_at) : ''}</span>
                </button>
              ))}
            </div>
          )}
        </Async>
      </Card>
      {sel ? <Detail key={sel} uid={sel} onChanged={list.reload} /> : <Card><Empty text="Chọn một người dùng ở danh sách" icon="message" /></Card>}
    </div>
  );
}

function Detail({ uid, onChanged }) {
  const st = useApi(`/api/zalobot/conversations/${encodeURIComponent(uid)}`);
  useInterval(st.reload, 8000);
  const [text, setText] = useState('');
  const [reply, replying] = useAction((t) => api(`/api/zalobot/conversations/${encodeURIComponent(uid)}/reply`, 'POST', { text: t }), { after: () => { st.reload(); onChanged(); } });
  const [close, closing] = useAction(() => api(`/api/zalobot/conversations/${encodeURIComponent(uid)}/close`, 'POST'), { ok: 'Đã đóng yêu cầu', after: () => { st.reload(); onChanged(); } });
  const submit = async (e) => { e.preventDefault(); const t = text.trim(); if (!t) return; if ((await reply(t)) !== undefined) setText(''); };
  return (
    <Async state={st}>
      {(c) => (
        <Card title={c.display_name || uid} icon="message" actions={c.handoff && (
          <Button busy={closing} icon="check" onClick={async () => { if (await confirmBox('Đóng yêu cầu gặp nhân viên? Chatbot sẽ trả lời lại người dùng này.', { okText: 'Đóng yêu cầu' })) close(); }}>Đóng yêu cầu</Button>)}>
          {c.handoff && <p className="muted" style={{ marginTop: 0 }}>Đang chờ nhân viên từ {date(c.handoff.opened_at)}. Chatbot không trả lời cho đến khi đóng yêu cầu.</p>}
          <Messages messages={c.messages} testid="zb-thread" />
          <form className={s.compose} onSubmit={submit} style={{ marginTop: 8 }}>
            <input name="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Trả lời (không ghi chẩn đoán, kết quả, tên thuốc)" maxLength={500} aria-label="Nội dung trả lời" autoComplete="off" />
            <Button variant="pri" type="submit" busy={replying} icon="message">Trả lời</Button>
          </form>
          <p className="muted">Tin Zalo không chứa thông tin sức khỏe: mời bệnh nhân mở app hoặc gọi phòng khám.</p>
        </Card>
      )}
    </Async>
  );
}
