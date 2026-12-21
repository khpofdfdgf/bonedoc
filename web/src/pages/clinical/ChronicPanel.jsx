// Bệnh mạn tính đang theo dõi của một bệnh nhân: biểu đồ chỉ số (SVG tự vẽ), thêm / kết thúc theo dõi (bác sĩ).
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useSession } from '../../lib/session.js';
import { Button, Card, Empty, Icon, Tag, promptBox, toast } from '../../ui/index.js';
import { A } from './common.js';

function Chart({ s }) {
  const pts = s.points.slice(-12);
  if (!pts.length) return <p className="muted" style={{ margin: '4px 0' }}>Chưa có số đo.</p>;
  const W = 420, H = 130, pad = 28;
  const vals = pts.map((p) => p.value).concat([s.low, s.high].filter((v) => v != null));
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = hi - lo; lo -= span * 0.1; hi += span * 0.1;
  const x = (i) => pad + (pts.length === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (pts.length - 1));
  const y = (v) => H - pad / 1.4 - ((v - lo) / (hi - lo)) * (H - pad * 1.4);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  const target = (v, lab) => v == null ? null : (
    <>
      <line x1={pad} x2={W - 8} y1={y(v).toFixed(1)} y2={y(v).toFixed(1)} style={{ stroke: 'var(--warn)', strokeDasharray: '5 4' }} />
      <text x={W - 8} y={(y(v) - 3).toFixed(1)} textAnchor="end" fontSize="10" style={{ fill: 'var(--warn)' }}>{lab} {v}</text>
    </>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }} role="img" aria-label={`Biểu đồ ${s.label}`}>
      <rect x="0" y="0" width={W} height={H} style={{ fill: 'var(--surface-2)' }} />
      {target(s.high, 'mục tiêu ≤')}
      {target(s.low, 'mục tiêu ≥')}
      <path d={line} style={{ fill: 'none', stroke: 'var(--brand)', strokeWidth: 2 }} />
      {pts.map((p, i) => (
        <circle key={i} cx={x(i).toFixed(1)} cy={y(p.value).toFixed(1)} r="4" style={{ fill: p.in_target ? 'var(--ok)' : 'var(--bad)' }}>
          <title>{date(p.at)}: {p.value} {s.unit || ''}</title>
        </circle>
      ))}
      <text x={pad} y="12" fontSize="10" style={{ fill: 'var(--muted)' }}>{s.label}{s.unit ? ` (${s.unit})` : ''}</text>
    </svg>
  );
}

export default function ChronicPanel({ pid }) {
  const { hasRole } = useSession();
  const doctor = hasRole('doctor');
  const [tick, setTick] = useState(0);
  const [st, setSt] = useState(null);   // null = đang tải hoặc không xem được (như trang cũ: im lặng)
  const [icd, setIcd] = useState('');
  const reload = () => setTick((t) => t + 1);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const list = await api(`${A}/patients/${pid}/chronic`, 'GET', undefined, { quiet: true });
        const defaults = doctor ? await api(`${A}/chronic/defaults`, 'GET', undefined, { quiet: true }).catch(() => []) : [];
        const charts = await Promise.all(list.filter((c) => c.status === 'active').map((c) => api(`${A}/chronic/${c.id}/chart`, 'GET', undefined, { quiet: true })));
        if (live) { setSt({ charts, defaults }); setIcd((v) => v || defaults[0]?.icd || ''); }
      } catch { if (live) setSt(null); }
    })();
    return () => { live = false; };
  }, [pid, tick, doctor]);

  if (!st) return null;
  const add = async () => {
    try { await api(`${A}/patients/${pid}/chronic`, 'POST', { icd }); toast('Đã thêm theo dõi'); reload(); } catch { /* toast từ api */ }
  };
  const close = async (c) => {
    const reason = await promptBox('Lý do kết thúc theo dõi:', { required: true });
    if (!reason) return;
    try { await api(`${A}/chronic/${c.id}/close`, 'POST', { reason }); reload(); } catch { /* toast từ api */ }
  };
  return (
    <Card
      title="Bệnh mạn tính đang theo dõi"
      icon="heart"
      actions={st.defaults.length ? (
        <>
          <select value={icd} onChange={(e) => setIcd(e.target.value)} aria-label="Bệnh cần theo dõi">
            {st.defaults.map((x) => <option key={x.icd} value={x.icd}>{x.icd} — {x.name}</option>)}
          </select>
          <Button icon="plus" onClick={add}>Thêm theo dõi</Button>
        </>
      ) : null}
    >
      {st.charts.length ? st.charts.map((c) => (
        <div key={c.id} style={{ marginBottom: 12 }}>
          <div className="toolbar" style={{ margin: '0 0 4px' }}>
            <b>{c.icd} {c.name}</b>
            {c.not_at_goal ? <Tag tone="bad">chưa đạt mục tiêu (2 lần liên tiếp vượt ngưỡng)</Tag> : <Tag tone="ok">đạt mục tiêu</Tag>}
            <span className="grow" />
            {doctor && <Button variant="ghost" onClick={() => close(c)}><Icon name="x" size={14} /> Kết thúc theo dõi</Button>}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {c.series.map((s, i) => (
              <div key={s.key ?? i} style={{ flex: '1 1 300px', minWidth: 0 }}>
                <Chart s={s} />
                {s.not_at_goal && <Tag tone="bad">{s.label}: chưa đạt</Tag>}
              </div>
            ))}
          </div>
        </div>
      )) : <Empty text="Chưa theo dõi bệnh mạn tính nào" icon="heart" />}
    </Card>
  );
}
