// Danh sách study của bệnh nhân đã chọn + tạo study mới (POST /api/imaging-local/studies).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { qs, today } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, Select, Table, Tag } from '../../ui/index.js';
import { MODALITIES, stamp } from '../imaging/common.js';
import { A, matchOf, studyBody } from './contract.js';

export default function StudyList({ patient, onOpen }) {
  const [f, setF] = useState({ q: '', modality: '' });
  const [v, setV] = useState({ modality: '', body_part: '', study_date: today(), note: '' });
  const url = patient ? `${A}/studies${qs({ patient_id: patient.id, q: f.q.trim(), modality: f.modality, limit: 50 })}` : null;
  const st = useApi(url);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const [create, busy] = useAction(
    () => api(`${A}/studies`, 'POST', studyBody(patient.id, v)),
    { ok: (r) => `Đã tạo study ${r.code}`, after: (r) => { st.reload(); onOpen(r.id); } },
  );
  if (!patient) {
    return <Card title="Study hình ảnh" icon="scan"><Empty text="Chọn bệnh nhân để xem và tạo study" icon="users" /></Card>;
  }
  return (
    <Card title={`Study của ${patient.full_name}`} icon="scan">
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (v.modality) create(); }} data-role="img-study-create">
        <Field label="Loại chụp">
          <Select value={v.modality} onChange={set('modality')} options={MODALITIES} placeholder="Chọn…" data-role="img-study-modality" />
        </Field>
        <Field label="Vị trí"><input value={v.body_part} onChange={set('body_part')} placeholder="Ngực, bụng…" maxLength={100} /></Field>
        <Field label="Ngày chụp"><input type="date" value={v.study_date} onChange={set('study_date')} /></Field>
        <Field label="Ghi chú"><input value={v.note} onChange={set('note')} maxLength={500} /></Field>
        <div><Button variant="pri" icon="plus" type="submit" busy={busy} disabled={!v.modality} data-role="img-study-create-ok">Tạo study</Button></div>
      </form>
      <div className="toolbar">
        <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Mã study, vị trí" aria-label="Tìm study" />
        <select value={f.modality} onChange={(e) => setF({ ...f, modality: e.target.value })} aria-label="Loại chụp">
          <option value="">Mọi loại</option>
          {Object.entries(MODALITIES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
        <Button icon="refresh" iconOnly title="Tải lại" onClick={st.reload} />
      </div>
      <Async state={st}>
        {(rows) => (
          <Table rows={rows} onRowClick={(x) => onOpen(x.id)} empty={<Empty text="Chưa có study nào" icon="scan" />} columns={[
            { key: 'code', label: 'Mã study' },
            { key: 'study_date', label: 'Ngày chụp', render: (x) => x.study_date || stamp(x.created_at) },
            { key: 'modality', label: 'Loại', render: (x) => MODALITIES[x.modality] || x.modality },
            { key: 'body_part', label: 'Vị trí' },
            { key: 'file_count', label: 'Tệp', num: true },
            {
              key: 'match', label: 'Đối chiếu', render: (x) => {
                const m = matchOf(x);
                return m === 'mismatch' ? <Tag tone="bad">Lệch hồ sơ</Tag> : m === 'unknown' ? <Tag tone="warn">Chưa đối chiếu</Tag> : null;
              },
            },
            { key: 'act', label: '', render: (x) => <Button icon="eye" iconSize={14} onClick={() => onOpen(x.id)} data-role="img-study-open">Mở</Button> },
          ]} />
        )}
      </Async>
    </Card>
  );
}