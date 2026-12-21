// Liên khu vực (chủ phòng khám): nhóm ≥ 2 khu vực + phần dùng chung. Ma trận khu vực x khu vực cho từng phần.
// Không bắc cầu: nhóm {1,2} và {2,3} không cho khu vực 1 thấy khu vực 3.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Table, Tag, confirmBox, toast } from '../ui/index.js';
import { Check, joinStates } from './admin/common.jsx';

export default function AdmLinks() {
  const st = joinStates(useApi('/api/regions'), useApi('/api/region-links'));
  const [edit, setEdit] = useState(null);
  return (
    <Async state={st}>
      {([regions, d]) => {
        const active = regions.filter((r) => r.active);
        const cur = edit ? d.links.find((l) => l.id === edit) : null;
        return (
          <>
            <LinkForm key={cur ? cur.id : 'new'} cur={cur} active={active} scopes={d.scopes} onDone={() => { setEdit(null); st.reload(); }} onCancel={() => setEdit(null)} />
            <LinkList links={d.links} regions={regions} scopes={d.scopes} reload={st.reload} onEdit={setEdit} />
            {d.scopes.map((s) => <Matrix key={s.key} scope={s} active={active} links={d.links} />)}
          </>
        );
      }}
    </Async>
  );
}

function LinkForm({ cur, active, scopes, onDone, onCancel }) {
  const [name, setName] = useState(cur?.name || '');
  const [note, setNote] = useState(cur?.note || '');
  const [rids, setRids] = useState(cur?.region_ids || []);
  const [sc, setSc] = useState(cur?.scopes || []);
  const flip = (set, v) => set((a) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]));
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    const body = { name: name.trim(), note: note.trim() || null, region_ids: rids, scopes: sc };
    if (cur) await api('/api/region-links/' + cur.id, 'PUT', { ...body, active: cur.active }); else await api('/api/region-links', 'POST', body);
    toast('Đã lưu nhóm liên kết');
    onDone();
  });
  return (
    <Card title={cur ? 'Sửa nhóm liên kết' : 'Tạo nhóm liên kết'} icon="link">
      <form onSubmit={save}>
        <FormGrid>
          <Field label="Tên nhóm"><input name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nhóm 1-2" /></Field>
          <Field label="Ghi chú"><input name="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <fieldset style={{ gridColumn: '1/-1' }}>
            <legend>Khu vực trong nhóm (chọn ít nhất 2)</legend>
            {active.map((r) => <Check key={r.id} name="region_ids" label={r.code} hint={r.name} checked={rids.includes(r.id)} onChange={() => flip(setRids, r.id)} />)}
          </fieldset>
          <fieldset style={{ gridColumn: '1/-1' }}>
            <legend>Phần dùng chung</legend>
            {scopes.map((s) => <Check key={s.key} name="scopes" label={s.label} checked={sc.includes(s.key)} onChange={() => flip(setSc, s.key)} />)}
          </fieldset>
          <div>
            <Button variant="pri" type="submit" icon="save" busy={saving}>{cur ? 'Lưu nhóm' : 'Tạo nhóm'}</Button>{' '}
            {cur && <Button variant="ghost" onClick={onCancel}>Hủy sửa</Button>}
          </div>
        </FormGrid>
      </form>
      <p className="muted">
        <Icon name="info" size={14} /> Không tự bắc cầu: có nhóm 1-2 và nhóm 2-3 không có nghĩa khu vực 1 thấy khu vực 3. Muốn 1-3 phải tạo nhóm riêng. Chủ phòng khám luôn thấy mọi khu vực.
      </p>
    </Card>
  );
}

function LinkList({ links, regions, scopes, reload, onEdit }) {
  const [run, busy] = useAction(async (fn) => { await fn(); toast('Đã cập nhật'); }, { after: reload });
  const stop = async (l) => {
    if (!(await confirmBox('Ngừng nhóm này? Các khu vực sẽ không còn thấy dữ liệu của nhau qua nhóm.', { danger: true, okText: 'Ngừng nhóm' }))) return;
    run(() => api('/api/region-links/' + l.id, 'DELETE'));
  };
  const reuse = (l) => run(() => api('/api/region-links/' + l.id, 'PUT', { name: l.name, note: l.note, region_ids: l.region_ids, scopes: l.scopes, active: true }));
  return (
    <Card title="Các nhóm liên kết">
      <Table rows={links} empty={<Empty text="Chưa có nhóm liên kết: các khu vực đang tách biệt hoàn toàn" icon="link" />} columns={[
        { key: 'name', label: 'Nhóm', render: (l) => <>{l.name}{l.note && <><br /><span className="muted">{l.note}</span></>}</> },
        { key: 'regions', label: 'Khu vực', render: (l) => l.region_ids.map((id) => <Tag key={id}>{regions.find((r) => r.id === id)?.code || id}</Tag>) },
        { key: 'scopes', label: 'Phần dùng chung', render: (l) => l.scopes.map((k) => <Tag key={k}>{scopes.find((s) => s.key === k)?.label || k}</Tag>) },
        { key: 'active', label: 'Trạng thái', render: (l) => (l.active ? <Tag tone="ok">Đang dùng</Tag> : <Tag tone="bad">Đã ngừng</Tag>) },
        { key: 'act', label: '', render: (l) => (
          <>
            <Button variant="ghost" icon="edit" onClick={() => onEdit(l.id)}>Sửa</Button>{' '}
            {l.active
              ? <Button variant="danger" icon="lock" onClick={() => stop(l)} disabled={busy}>Ngừng</Button>
              : <Button variant="ghost" icon="check" onClick={() => reuse(l)} disabled={busy}>Dùng lại</Button>}
          </>
        ) },
      ]} />
    </Card>
  );
}

// Ma trận: ô (A,B) = có ít nhất một nhóm đang hoạt động chứa cả A và B và có phần đó.
function Matrix({ scope, active, links }) {
  const linked = (a, b) => links.some((l) => l.active && l.scopes.includes(scope.key) && l.region_ids.includes(a) && l.region_ids.includes(b));
  return (
    <Card title={`Ma trận: ${scope.label}`}>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Xem dữ liệu của &rarr;<br /><span className="muted">người ở khu vực &darr;</span></th>{active.map((r) => <th key={r.id}>{r.code}</th>)}</tr>
          </thead>
          <tbody>
            {active.map((a) => (
              <tr key={a.id}>
                <th>{a.code}</th>
                {active.map((b) => (
                  <td key={b.id}>
                    {a.id === b.id ? <span className="muted">-</span>
                      : linked(a.id, b.id) ? <Tag tone="ok"><Icon name="check" size={14} /> có</Tag> : <span className="muted">không</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
