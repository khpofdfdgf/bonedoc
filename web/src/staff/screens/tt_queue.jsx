// Tiếp tân: hàng chờ theo phòng: gọi số tiếp, gọi lại, vào khám, bỏ về (có lý do), chuyển phòng, bệnh nhân vắng quay lại.
// API: GET /api/reception/queue?room=, POST /queue/call-next, /queue/:id/recall|restore|state|transfer. Tự làm mới 15 giây.
// Gọi số và đổi trạng thái cần có mạng: không xếp hàng gửi sau. Lý do khám không hiện trên màn hình này.
import { useState } from 'react';
import { api, qs, raw, toast, useApi, useInterval, useStored } from '../lib.js';
import { Badge, Btn, Card, Chips, Empty, Field, Item, Load, Screen, Select, Sheet, Textarea, Icon, ask } from '../ui.js';
import { Q_ST } from '../tt/util.js';
import '../tt/tt.css';

export const roles = ['receptionist'];

const say = (t) => {
  try { const u = new SpeechSynthesisUtterance(t); u.lang = 'vi-VN'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* trình duyệt không hỗ trợ đọc */ }
};

export default function TtQueue() {
  const [room, setRoom] = useStored('tt.room', '');
  const rooms = useApi('/api/reception/rooms');
  const st = useApi('/api/reception/queue' + qs({ room }));
  const [called, setCalled] = useState(null);
  const [busy, setBusy] = useState('');
  const [sel, setSel] = useState(null);
  const [mode, setMode] = useState('');   // '' | left | transfer
  const [text, setText] = useState('');
  const [toRoom, setToRoom] = useState('');
  const [err, setErr] = useState('');
  useInterval(() => { if (document.visibilityState === 'visible') st.reload(); }, 15000);

  const roomList = (rooms.data || []).filter((r) => r.active !== 0);
  const closeSheet = () => { setSel(null); setMode(''); setText(''); setToRoom(''); setErr(''); };

  const callNext = async () => {
    let r = room;
    if (!r) {
      const rs = [...new Set((st.data?.items || []).filter((x) => x.display_state === 'waiting').map((x) => x.room))];
      if (rs.length !== 1) { toast('Chọn phòng trước khi gọi số', true); return; }
      r = rs[0];
    }
    setBusy('next');
    try {
      const res = await api('/api/reception/queue/call-next', 'POST', { room: r });
      if (res.empty) { toast('Hết người chờ'); setCalled(null); } else { setCalled(res); say(res.speech); }
      st.reload();
    } catch { /* api đã hiện thông báo lỗi */ } finally { setBusy(''); }
  };

  const act = async (key, path, body, okMsg) => {
    setBusy(key); setErr('');
    try {
      const r = await raw(`/api/reception/queue/${sel.visit_id}/${path}`, 'POST', body);
      if (!r.ok) { setErr(r.data?.error || `Không thực hiện được (${r.status})`); return; }
      if (key === 'recall' && r.data.speech) { setCalled({ display_no: sel.display_no, room: sel.room, speech: r.data.speech }); say(r.data.speech); }
      toast(key === 'recall' && r.data.absent ? 'Đã gọi đủ lần: tạm vắng, đẩy lùi' : okMsg);
      closeSheet(); st.reload();
    } catch (e) { setErr(e.message || 'Không thực hiện được'); } finally { setBusy(''); }
  };
  const left = async () => {
    if (text.trim().length < 3) { setErr('Nêu lý do bệnh nhân bỏ về (ít nhất 3 ký tự)'); return; }
    if (await ask('Đánh dấu bệnh nhân này bỏ về?', { title: 'Bỏ về', ok: 'Bỏ về', danger: true })) act('left', 'state', { state: 'left', reason: text.trim() }, 'Đã ghi bỏ về');
  };
  const transfer = () => {
    if (!toRoom) { setErr('Chọn phòng mới'); return; }
    if (!text.trim()) { setErr('Nêu lý do chuyển phòng'); return; }
    act('transfer', 'transfer', { room: toRoom, reason: text.trim() }, 'Đã chuyển phòng');
  };

  return (
    <Screen title="Hàng chờ" actions={<button type="button" className="pa-back" aria-label="Làm mới" onClick={() => st.reload()}><Icon name="refresh" size={20} /></button>}>
      <Chips label="Phòng" value={room} onChange={setRoom} options={[{ value: '', label: 'Tất cả' }, ...roomList.map((r) => ({ value: r.code, label: r.code }))]} />
      <Btn block icon="bell" busy={busy === 'next'} onClick={callNext}>Gọi số tiếp</Btn>
      {called ? (
        <Card tone="ok" className="tt-call" data-called={called.display_no} role="status">
          <div className="pa-muted">Vừa gọi</div>
          <div className="tt-no">{called.display_no}</div>
          <div>Phòng {called.room}</div>
          <p className="pa-muted">{called.speech}</p>
        </Card>
      ) : null}
      <Load s={st}>{(d) => {
        const items = d.items || [];
        if (!items.length) return <Empty icon="queue" title="Hàng chờ trống" text="Chưa có bệnh nhân nào đăng ký khám hôm nay." />;
        const active = items.filter((x) => !['done', 'left'].includes(x.display_state));
        const ended = items.filter((x) => ['done', 'left'].includes(x.display_state));
        const row = (x) => {
          const [tone, label] = Q_ST[x.display_state] || ['muted', x.display_state];
          return (
            <Item key={x.visit_id} className="tt-qrow" icon={x.cls ? 'alert-triangle' : 'user'}
              title={<><span className="tt-no-sm">{x.display_no}</span> · {x.full_name}</>}
              sub={<><Badge tone={tone}>{label}</Badge> Phòng {x.room} · <span className={x.wait_alert ? 'tt-wait-alert' : ''}>chờ {x.wait_minutes} phút</span>{x.cls ? (x.cls === 2 ? ' · cấp cứu' : ' · ưu tiên') : ''}{x.absent_count ? ` · vắng ${x.absent_count}` : ''}</>}
              onClick={() => { setSel(x); setMode(''); setErr(''); }} />
          );
        };
        return (
          <>
            <div className="pa-list" data-queue={active.length}>{active.length ? active.map(row) : <Item title="Không còn ai đang chờ" />}</div>
            {ended.length ? <><h2 className="pa-muted" style={{ margin: '14px 0 6px', fontSize: 14 }}>Đã xong / bỏ về ({ended.length})</h2><div className="pa-list">{ended.map(row)}</div></> : null}
          </>
        );
      }}</Load>
      <Sheet open={!!sel} onClose={closeSheet} title={sel ? `Số ${sel.display_no} · ${sel.full_name}` : ''}>
        {sel ? (
          <div className="tt-actions" data-queue-actions>
            {mode === '' ? (
              <>
                {sel.display_state === 'called' ? <Btn icon="bell" busy={busy === 'recall'} onClick={() => act('recall', 'recall', {}, 'Đã gọi lại')}>Gọi lại ({sel.calls}/3)</Btn> : null}
                {sel.display_state === 'called' ? <Btn kind="secondary" icon="check" busy={busy === 'examining'} onClick={() => act('examining', 'state', { state: 'examining' }, 'Đã chuyển vào khám')}>Vào khám</Btn> : null}
                {sel.display_state === 'waiting' && sel.absent_count > 0 ? <Btn kind="secondary" icon="user-check" busy={busy === 'restore'} onClick={() => act('restore', 'restore', {}, 'Đã đưa lại lên đầu hàng')}>Có mặt trở lại</Btn> : null}
                {sel.display_state === 'waiting' ? <Btn kind="secondary" icon="route" onClick={() => { setMode('transfer'); setErr(''); }}>Chuyển phòng</Btn> : null}
                {['waiting', 'called', 'lab_wait'].includes(sel.display_state) ? <Btn kind="danger" icon="x" onClick={() => { setMode('left'); setErr(''); }}>Bỏ về</Btn> : null}
                {['examining', 'done', 'left'].includes(sel.display_state) ? <p className="pa-muted">Không có thao tác nào cho trạng thái này.</p> : null}
              </>
            ) : mode === 'left' ? (
              <>
                <Field label="Lý do bỏ về *"><Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="Lý do bỏ về" /></Field>
                {err ? <p className="tt-err" role="alert">{err}</p> : null}
                <Btn kind="danger" busy={busy === 'left'} onClick={left}>Xác nhận bỏ về</Btn>
                <Btn kind="ghost" onClick={() => setMode('')}>Quay lại</Btn>
              </>
            ) : (
              <>
                <Field label="Chuyển sang phòng *"><Select value={toRoom} onChange={(e) => setToRoom(e.target.value)} placeholder="Chọn phòng" options={roomList.filter((r) => r.code !== sel.room).map((r) => [r.code, r.code])} /></Field>
                <Field label="Lý do chuyển *"><Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="Lý do chuyển phòng" /></Field>
                {err ? <p className="tt-err" role="alert">{err}</p> : null}
                <Btn busy={busy === 'transfer'} onClick={transfer}>Chuyển phòng</Btn>
                <Btn kind="ghost" onClick={() => setMode('')}>Quay lại</Btn>
              </>
            )}
            {mode === '' && err ? <p className="tt-err" role="alert">{err}</p> : null}
          </div>
        ) : null}
      </Sheet>
    </Screen>
  );
}
