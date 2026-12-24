// "Quét mã đăng nhập máy tính" trong Tôi: quét QR trên trang đăng nhập của máy tính, xem máy nào đang xin vào, rồi xác nhận hoặc từ chối.
// API: POST /api/auth/qr/inspect | approve | deny { token } (core/sessions.js). Mã sống 60 giây, dùng một lần; phòng khám có thể tắt tính năng.
import { useRef, useState } from 'react';
import Scanner from '../../ui/scan/Scanner.jsx';
import { api } from '../lib.js';
import { Badge, Btn, Card, Item, Screen, Section } from '../ui.js';

export const tab = 'me';

const PREFIX = 'bonedoc-login:';
export default function MeQrLogin({ me }) {
  const [phase, setPhase] = useState('scan');   // scan | confirm | done | denied
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const token = useRef('');
  const [round, setRound] = useState(0);

  const reset = () => { setPhase('scan'); setInfo(null); setErr(''); token.current = ''; setRound((n) => n + 1); };
  const onResult = async (text) => {
    const s = String(text || '').trim();
    setErr('');
    if (!s.startsWith(PREFIX)) { setErr('Đây không phải mã đăng nhập máy tính. Mở trang đăng nhập trên máy tính và chọn "Đăng nhập bằng mã QR từ điện thoại".'); return; }
    const [clinic, ...rest] = s.slice(PREFIX.length).split(':');
    const mine = me.tenant?.code;
    if (clinic !== '-' && mine && clinic !== mine) { setErr(`Mã này của phòng khám ${clinic}, còn bạn đang đăng nhập phòng khám ${mine}.`); return; }
    setBusy(true);
    try {
      const d = await api('/api/auth/qr/inspect', 'POST', { token: rest.join(':') }, { quiet: true });
      token.current = rest.join(':');
      setInfo(d); setPhase('confirm');
    } catch (e) { setErr(e.message || 'Mã không dùng được. Làm mới mã trên máy tính rồi quét lại.'); }
    finally { setBusy(false); }
  };
  const decide = async (yes) => {
    setBusy(true); setErr('');
    try {
      await api('/api/auth/qr/' + (yes ? 'approve' : 'deny'), 'POST', { token: token.current }, { quiet: true });
      setPhase(yes ? 'done' : 'denied');
    } catch (e) { setErr(e.message || 'Không gửi được. Quét lại mã.'); setPhase('scan'); setRound((n) => n + 1); }
    finally { setBusy(false); }
  };

  return (
    <Screen title="Quét mã đăng nhập máy tính" back="me">
      {phase === 'scan' && (
        <Section title="Quét mã trên máy tính">
          <p className="pa-muted">Trên máy tính, mở trang đăng nhập phần mềm và bấm "Đăng nhập bằng mã QR từ điện thoại". Rồi quét mã đang hiện.</p>
          <Scanner key={round} onResult={onResult} formats={['qr_code']} label="Bật camera quét" placeholder="Hoặc dán mã" once />
          {err ? <Card tone="bad" data-qr-error><p style={{ margin: 0 }}>{err}</p></Card> : null}
        </Section>
      )}
      {phase === 'confirm' && info && (
        <Section title="Cho máy tính này đăng nhập?">
          <Card data-qr-confirm>
            <div className="pa-list">
              <Item icon="panel-left" title={info.device} sub="Máy xin đăng nhập" />
              <Item icon="globe" title={`Mạng ${info.network}`} sub={info.same_network ? 'Cùng mạng với điện thoại này' : 'Khác mạng với điện thoại này'} right={<Badge tone={info.same_network ? 'ok' : 'warn'}>{info.same_network ? 'Cùng mạng' : 'Khác mạng'}</Badge>} />
              <Item icon="user" title={me.user.full_name} sub={`Đăng nhập vào ${me.tenant?.code || 'phòng khám'} bằng tài khoản này`} />
            </div>
          </Card>
          <Card tone="warn"><p style={{ margin: 0 }}>Chỉ xác nhận nếu chính bạn đang mở trang đăng nhập trên máy tính đó. Mã hết hạn sau {info.expires_in} giây.</p></Card>
          {err ? <Card tone="bad"><p style={{ margin: 0 }}>{err}</p></Card> : null}
          <Btn block icon="check" busy={busy} data-a="approve" onClick={() => decide(true)}>Xác nhận đăng nhập</Btn>
          <Btn kind="secondary" block icon="x" disabled={busy} data-a="deny" onClick={() => decide(false)}>Không phải tôi</Btn>
        </Section>
      )}
      {phase === 'done' && (
        <Section title="Đã xác nhận">
          <Card tone="ok" data-qr-done><p style={{ margin: 0 }}>Máy tính sẽ vào phần mềm trong vài giây. Xem hoặc đăng xuất thiết bị ở mục Phiên đăng nhập.</p></Card>
          <Btn kind="secondary" block icon="scan" onClick={reset}>Quét mã khác</Btn>
          <Btn kind="ghost" block icon="shield" onClick={() => { location.hash = '#me_sessions'; }}>Phiên đăng nhập</Btn>
        </Section>
      )}
      {phase === 'denied' && (
        <Section title="Đã từ chối">
          <Card><p style={{ margin: 0 }}>Máy tính kia không được đăng nhập. Nếu bạn không biết máy đó, hãy đổi mật khẩu.</p></Card>
          <Btn kind="secondary" block icon="scan" onClick={reset}>Quét mã khác</Btn>
        </Section>
      )}
    </Screen>
  );
}