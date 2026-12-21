// Thẻ sinh hiệu, thẻ lý do khám + bệnh sử, và thẻ kết luận + hẹn tái khám.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, Field, Icon, Tag } from '../../ui/index.js';
import { A, BP_CLASS, DISP, VITALS, VITAL_FLAG, bmiOf, useSearch, vitalBad } from './common.js';

export function VitalsCard({ lock, vit, setVit, saved, female, pregnancy, setPregnancy, onSave, busy }) {
  const bmi = bmiOf(vit.weight, vit.height);
  const sv = saved || {};
  return (
    <form className="card" onSubmit={(ev) => { ev.preventDefault(); onSave(); }}>
      <h3 className="inline"><Icon name="heart" /> Sinh hiệu</h3>
      <div className="form-grid">
        {VITALS.map(([k, l]) => (
          <Field key={k} label={l}>
            <input name={k} type="number" step="any" value={vit[k]} disabled={lock} className={vitalBad(k, vit[k]) ? 'invalid' : ''}
              onChange={(ev) => setVit({ ...vit, [k]: ev.target.value })} />
          </Field>
        ))}
        {female && (
          <Field label="Thai kỳ">
            <select name="pregnancy" value={pregnancy || ''} disabled={lock} onChange={(ev) => setPregnancy(ev.target.value)}>
              {[['', '— chưa hỏi —'], ['no', 'Không mang thai'], ['yes', 'Đang mang thai'], ['unknown', 'Không rõ']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        )}
      </div>
      <p style={{ margin: '8px 0 0' }}>
        BMI: <b>{bmi ?? '—'}</b> {sv.bp_class ? <>· HA: <b>{BP_CLASS[sv.bp_class]}</b></> : null}{' '}
        {(sv.flags || []).map((f) => <Tag key={f} tone="bad">{VITAL_FLAG[f] || f}</Tag>)}
      </p>
      {!lock && <div className="toolbar" style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu sinh hiệu</Button></div>}
    </form>
  );
}

export function HistoryCard({ lock, doc, patch }) {
  const [sym, setSym] = useState('');
  const [opts, setOpts] = useState([]);
  useSearch(sym.trim(), async (q) => {
    if (q.length < 2) { setOpts([]); return; }
    try { setOpts(await api(`${A}/symptoms?q=${encodeURIComponent(q)}`, 'GET', undefined, { quiet: true })); } catch { setOpts([]); }
  }, 150);
  const add = () => {
    const t = sym.trim();
    if (!t) return;
    patch({ history: doc.history ? `${doc.history.replace(/[\s,;]+$/, '')}, ${t.toLowerCase()}` : t });
    setSym('');
  };
  return (
    <form className="card" onSubmit={(ev) => ev.preventDefault()}>
      <h3 className="inline"><Icon name="file-medical" /> Lý do khám và bệnh sử</h3>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <Field label="Lý do khám"><textarea name="reason" disabled={lock} rows={2} value={doc.reason} onChange={(ev) => patch({ reason: ev.target.value })} /></Field>
        {!lock && (
          <div className="toolbar" style={{ margin: 0 }}>
            <input value={sym} onChange={(ev) => setSym(ev.target.value)} placeholder="Gõ triệu chứng (≥ 2 ký tự, có dấu hoặc không dấu)" list="symlist" style={{ minWidth: 280 }} autoComplete="off" aria-label="Triệu chứng" />
            <datalist id="symlist">{opts.map((x) => <option key={x} value={x} />)}</datalist>
            <Button variant="ghost" icon="plus" onClick={add}>Thêm vào bệnh sử</Button>
          </div>
        )}
        <Field label="Bệnh sử"><textarea name="history" disabled={lock} rows={3} value={doc.history} onChange={(ev) => patch({ history: ev.target.value })} /></Field>
      </div>
    </form>
  );
}

export function ConclusionCard({ lock, doc, patch }) {
  return (
    <form className="card" onSubmit={(ev) => ev.preventDefault()}>
      <h3 className="inline"><Icon name="calendar-check" /> Kết luận và hẹn tái khám</h3>
      <div className="form-grid">
        <Field label="Kết luận" style={{ gridColumn: '1/-1' }}>
          <textarea name="conclusion" disabled={lock} rows={2} value={doc.conclusion} onChange={(ev) => patch({ conclusion: ev.target.value })} />
        </Field>
        <Field label="Hướng xử trí">
          <select name="disposition" disabled={lock} value={doc.disposition} onChange={(ev) => patch({ disposition: ev.target.value })}>
            {Object.entries(DISP).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Ngày tái khám">
          <input name="followup_date" type="date" disabled={lock} value={doc.followup_date} onChange={(ev) => patch({ followup_date: ev.target.value })} />
        </Field>
      </div>
      <p className="muted" style={{ margin: '8px 0 0' }}>Ngày tái khám tự tạo lịch nhắc tái khám cho lễ tân.</p>
    </form>
  );
}
