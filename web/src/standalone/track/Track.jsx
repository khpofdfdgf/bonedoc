import { useEffect, useRef, useState } from 'react';
import { pubCall, query, clinicCode } from '../common/pub.js';

const ST = { waiting: 'Đang chờ', called: 'Đến lượt bạn: mời vào phòng', examining: 'Đang khám', lab_wait: 'Đang chờ kết quả cận lâm sàng', done: 'Đã hoàn tất', left: 'Đã rời hàng chờ' };
const token = query.get('t') || '';
const clinic = clinicCode();
const call = pubCall(clinic);

// Tự cập nhật mỗi 5 giây; mất kết nối thì giữ dữ liệu gần nhất và thử lại thưa dần (tối đa 30 giây).
export default function Track() {
  const [d, setD] = useState(null);
  const [stale, setStale] = useState(false);
  const [err, setErr] = useState('');
  const [lost, setLost] = useState(false);
  const last = useRef(null);

  useEffect(() => {
    if (!token) return undefined;
    let stop = false, timer = 0, fails = 0;
    const tick = async () => {
      let again = true;
      try {
        const r = await call(`/api/public/track/${encodeURIComponent(token)}` + (clinic ? '?clinic=' + encodeURIComponent(clinic) : ''));
        if (!r.ok) {
          setErr(r.data.error || 'Không tải được'); setD(null); last.current = null;
          if (r.status === 404 || r.status === 410) again = false; else throw new Error('http');
        } else { fails = 0; last.current = r.data; setErr(''); setLost(false); setStale(false); setD(r.data); }
      } catch {
        fails++;
        if (last.current) { setStale(true); setD(last.current); } else if (fails > 1) setLost(true);
      }
      if (again && !stop) timer = setTimeout(tick, fails ? Math.min(30000, 5000 * fails) : 5000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  let body;
  if (!token) body = <p className="msg err">Thiếu mã theo dõi. Hãy quét lại mã QR trên phiếu.</p>;
  else if (err) body = <><h1>Theo dõi số thứ tự</h1><p className="msg err">{err}</p></>;
  else if (!d) body = lost ? <p className="msg err">Mất kết nối. Đang thử lại…</p> : <p className="msg">Đang tải…</p>;
  else {
    const done = ['done', 'left'].includes(d.status);
    body = (
      <>
        <h1>{d.clinic}</h1><div className="clinic">Phòng {d.room}</div>
        <div className="lbl">Số của bạn</div><div className="big">{d.display_no}</div>
        <div className={'st' + (d.status === 'called' ? ' called' : '')}>{ST[d.status] || d.status}</div>
        {!done && (
          <>
            <div className="row2"><div>Đang gọi<b>{d.current || '—'}</b></div><div>Trước bạn<b>{d.status === 'waiting' ? d.ahead : 0}</b> người</div></div>
            {d.status === 'waiting' && d.est_wait_minutes != null && <div className="lbl">Dự kiến chờ khoảng {d.est_wait_minutes} phút</div>}
          </>
        )}
        <p className="msg">{stale ? 'Mất kết nối, đang hiện dữ liệu gần nhất. ' : ''}Tự cập nhật lúc {(d.updated_at || '').slice(11, 16)}. Mã theo dõi hết hạn cuối ngày.</p>
      </>
    );
  }
  return <main className="tk-main"><div className="tk" id="tk" aria-live="polite">{body}</div></main>;
}