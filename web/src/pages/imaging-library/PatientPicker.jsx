// Tìm và chọn bệnh nhân cho thư viện ảnh. Chỉ gửi q/limit lên API, không đưa tên/ngày sinh vào URL.
import { useState } from 'react';
import { useApi, useDebounced } from '../../lib/hooks.js';
import { dmy, qs } from '../../lib/format.js';
import { Async, Button, Card, Empty } from '../../ui/index.js';
import s from '../imaging/imaging.module.css';
import { A, patientLine } from './contract.js';

export default function PatientPicker({ selected, onSelect }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 300);
  const term = dq.trim().slice(0, 100);
  const st = useApi(term ? `${A}/patients${qs({ q: term, limit: 20 })}` : null);
  return (
    <Card title="Bệnh nhân" icon="users">
      {selected ? (
        <p data-role="img-patient-selected">
          <b>{selected.full_name}</b> <span className="muted">{selected.code} · {dmy(selected.dob)}</span>{' '}
          <Button variant="ghost" icon="x" iconSize={14} onClick={() => onSelect(null)}>Đổi bệnh nhân</Button>
        </p>
      ) : <p className="muted">Tìm theo tên hoặc mã bệnh nhân, rồi chọn để tạo/xem study.</p>}
      <div className="toolbar">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tên hoặc mã bệnh nhân" aria-label="Tìm bệnh nhân" maxLength={100} />
        <Button icon="refresh" iconOnly title="Tải lại" onClick={st.reload} disabled={!term} />
      </div>
      {term ? (
        <Async state={st}>
          {(rows) => rows.length ? (
            <div className={s.cases} data-role="img-patient-results">
              {rows.map((p) => (
                <button type="button" className={s.case} key={p.id} onClick={() => onSelect(p)} data-role="img-patient-pick">
                  <header><b>{p.full_name}</b><span className="muted">{p.code}</span></header>
                  <span className="muted">Ngày sinh: {dmy(p.dob) || 'Không rõ'}</span>
                </button>
              ))}
            </div>
          ) : <Empty text="Không tìm thấy bệnh nhân" icon="search" />}
        </Async>
      ) : <p className="muted">Chưa có bệnh nhân nào được chọn.</p>}
      {selected && <p className="muted" data-role="img-patient-current">Đang chọn: {patientLine(selected)}</p>}
    </Card>
  );
}