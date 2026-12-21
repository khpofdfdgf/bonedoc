// Tìm bệnh nhân theo tên / SĐT / mã (GET /api/reception/patients?q=). Chọn một dòng -> onPick(bệnh nhân).
import { useState } from 'react';
import { qs, useApi, useDebounced, ageGender } from '../lib.js';
import { Field, Input, Item, Spinner, Empty } from '../ui.js';
import './tt.css';

export default function PatientPicker({ onPick, label = 'Tìm bệnh nhân', placeholder = 'Tên, số điện thoại hoặc mã BN' }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 350);
  const st = useApi(dq.length >= 2 ? '/api/reception/patients' + qs({ q: dq }) : null);
  const rows = st.data || [];
  return (
    <div className="pa-stack" data-picker>
      <Field label={label}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} autoComplete="off" inputMode="search" aria-label={label} />
      </Field>
      {dq.length >= 2 && st.loading && st.data === undefined ? <Spinner label="Đang tìm..." /> : null}
      {dq.length >= 2 && !st.loading && !st.error && !rows.length ? <Empty icon="search" title="Không thấy bệnh nhân" text="Kiểm tra lại cách gõ hoặc đăng ký mới." /> : null}
      {st.error ? <p className="tt-err">{st.error.message}</p> : null}
      {rows.length ? (
        <div className="pa-list">
          {rows.map((p) => (
            <Item key={p.id} icon="user" title={p.full_name} sub={`${p.code} · ${ageGender(p.dob, p.gender)}${p.phone ? ' · ' + p.phone : ''}`} onClick={() => onPick(p)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
