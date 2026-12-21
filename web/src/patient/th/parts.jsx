// Thành phần dùng chung của các màn hình thuốc (meds, med_rx, med_self, med_reminders) và thẻ meds_today.
import { useState } from 'react';
import { papi, usePapi, toast, today, dmy } from '../lib.js';
import { Btn, Chips, Field, Icon, Input, Sheet } from '../ui.jsx';
import './th.css';

export const SAFETY = 'Không tự ý đổi liều. Hỏi bác sĩ, dược sĩ khi có thắc mắc.';
export const NO_SALE = 'Ứng dụng này chỉ hiển thị đơn đã kê và nhắc giờ uống. Không bán thuốc kê đơn qua app.';

export function SafetyNote({ sale = true }) {
  return (
    <div className="th-note" role="note">
      <Icon name="alert-triangle" size={20} />
      <div><b>{SAFETY}</b>{sale ? <p>{NO_SALE}</p> : null}</div>
    </div>
  );
}

// Gợi ý giờ uống theo số lần/ngày (giống máy chủ): 1: 08:00; 2: 08:00, 20:00; 3: 07:00, 12:00, 19:00; 4: 07:00, 11:00, 15:00, 21:00
const SUGGEST = { 1: ['08:00'], 2: ['08:00', '20:00'], 3: ['07:00', '12:00', '19:00'], 4: ['07:00', '11:00', '15:00', '21:00'] };
export const suggestTimes = (n) => SUGGEST[Math.min(4, Math.max(1, Number(n) || 1))];

// Hôm nay cần uống của hồ sơ: { st, doses, total, taken, toggle, busy }
export function useDoses(profileId) {
  const date = today();
  const st = usePapi(profileId ? `/meds/today?profile_id=${profileId}&date=${date}` : null);
  const [busy, setBusy] = useState('');
  const toggle = async (d) => {
    const key = `${d.reminder_id}|${d.time}`;
    setBusy(key);
    try {
      const r = await papi('/meds/doses', 'POST', { reminder_id: d.reminder_id, date: d.date || date, time: d.time, taken: !d.taken });
      st.setData((old) => {
        const doses = old.doses.map((x) => (x.reminder_id === d.reminder_id && x.time === d.time ? { ...x, taken: r.taken, taken_at: r.taken_at } : x));
        return { ...old, doses, taken: doses.filter((x) => x.taken).length };
      });
    } catch { /* papi đã báo lỗi */ } finally { setBusy(''); }
  };
  return { st, doses: st.data?.doses || [], total: st.data?.total || 0, taken: st.data?.taken || 0, toggle, busy };
}

export function DoseRow({ d, onToggle, busy }) {
  return (
    <button type="button" className={'th-dose' + (d.taken ? ' done' : '')} aria-pressed={d.taken} disabled={busy}
      aria-label={`${d.time} ${d.name}: ${d.taken ? 'đã uống, bấm để bỏ đánh dấu' : 'chưa uống, bấm để đánh dấu đã uống'}`} onClick={() => onToggle(d)}>
      <span className="th-box"><Icon name="check" size={20} /></span>
      <span className="th-time">{d.time}</span>
      <span className="th-name">{d.name}</span>
    </button>
  );
}

export function Progress({ taken, total }) {
  return <div className="th-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={taken} aria-label="Số liều đã uống hôm nay"><i style={{ width: total ? `${(taken * 100) / total}%` : 0 }} /></div>;
}

export const drugName = (i) => (i.strength && !String(i.name).includes(i.strength) ? `${i.name} ${i.strength}` : i.name);
export const rangeText = (r) => `${dmy(r.start_date)} đến ${dmy(r.end_date)}`;

// Hộp đặt/sửa lời nhắc. init: { id?, source, ref, name, times, start_date, end_date, minStart?, maxEnd?, timesPerDay? }
export function ReminderSheet({ init, profileId, onClose, onSaved }) {
  const [times, setTimes] = useState(init?.times || ['08:00']);
  const [start, setStart] = useState(init?.start_date || today());
  const [end, setEnd] = useState(init?.end_date || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!init) return null;
  const setAt = (i, v) => setTimes((t) => t.map((x, k) => (k === i ? v : x)));
  const save = async () => {
    setErr('');
    const clean = [...new Set(times.filter(Boolean))].sort();
    if (!clean.length) { setErr('Chọn ít nhất một giờ uống'); return; }
    setBusy(true);
    try {
      if (init.id) await papi(`/meds/reminders/${init.id}`, 'PUT', { times: clean, start_date: start, end_date: end });
      else await papi('/meds/reminders', 'POST', { profile_id: profileId, source: init.source, ref: init.ref, times: clean, start_date: start, end_date: end });
      toast('Đã lưu lời nhắc');
      await onSaved?.();
      onClose();
    } catch (e) { setErr(e.message || 'Không lưu được lời nhắc'); } finally { setBusy(false); }
  };
  return (
    <Sheet open title={init.id ? 'Sửa giờ nhắc' : 'Đặt nhắc uống thuốc'} onClose={onClose}
      footer={<><Btn kind="secondary" onClick={onClose}>Đóng</Btn><Btn busy={busy} onClick={save}>Lưu lời nhắc</Btn></>}>
      <div className="pa-stack">
        <b>{init.name}</b>
        <div>
          <span className="pa-label">Gợi ý theo số lần uống mỗi ngày</span>
          <Chips label="Số lần mỗi ngày" value={times.length > 4 ? null : times.length} onChange={(n) => setTimes(suggestTimes(n))}
            options={[1, 2, 3, 4].map((n) => ({ value: n, label: `${n} lần/ngày` }))} />
        </div>
        <div className="th-times">
          <span className="pa-label">Giờ uống (sửa được)</span>
          {times.map((t, i) => (
            <div className="th-time-row" key={i}>
              <input className="pa-input" type="time" step="60" value={t} aria-label={`Giờ uống thứ ${i + 1}`} onChange={(e) => setAt(i, e.target.value)} />
              {times.length > 1 ? <button type="button" className="th-x" aria-label={`Bỏ giờ ${t}`} onClick={() => setTimes((x) => x.filter((_, k) => k !== i))}><Icon name="x" size={18} /></button> : null}
            </div>
          ))}
          {times.length < 8 ? <Btn kind="secondary" icon="plus" onClick={() => setTimes((x) => [...x, '12:00'])}>Thêm giờ</Btn> : null}
        </div>
        <div className="pa-grid2">
          <Field label="Từ ngày"><Input type="date" value={start} min={init.minStart || undefined} max={init.maxEnd || undefined} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Đến ngày"><Input type="date" value={end} min={start} max={init.maxEnd || undefined} onChange={(e) => setEnd(e.target.value)} /></Field>
        </div>
        {err ? <p className="pa-err" role="alert">{err}</p> : null}
        <p className="th-sub">{SAFETY}</p>
      </div>
    </Sheet>
  );
}
