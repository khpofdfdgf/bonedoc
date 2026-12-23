// Hai hộp thoại của trang Người dùng: quyền hạn riêng (cấp thêm / thu hồi, có hạn) và khu vực thêm.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Field, Modal, Table, Tag, toast } from '../../ui/index.js';
import { Check, dayOnly, endOfDay, joinStates } from './common.jsx';

// Quyền hạn riêng: mỗi quyền chọn Theo vai trò / Cấp thêm / Thu hồi, có thể đặt ngày hết hạn.
export function PermsModal({ u, onClose }) {
  const st = useApi(`/api/users/${u.id}/permissions`);
  return (
    <Modal open size="wide" icon="shield" title={`Quyền hạn riêng: ${u.username}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Đóng</Button><Button variant="pri" icon="save" type="submit" form="perm-form">Lưu quyền hạn</Button></>}>
      <Async state={st}>{(d) => <PermsEditor d={d} id={u.id} onClose={onClose} />}</Async>
    </Modal>
  );
}

function PermsEditor({ d, id, onClose }) {
  const ov = Object.fromEntries(d.overrides.map((o) => [o.perm, o]));
  const [rows, setRows] = useState(() => Object.fromEntries(d.available.map((p) => {
    const o = ov[p.key] || {};
    return [p.key, { effect: o.effect || '', exp: dayOnly(o.expires_at), note: o.note || '' }];
  })));
  const set = (k, patch) => setRows((r) => ({ ...r, [k]: { ...r[k], ...patch } }));
  const [save] = useAction(async (e) => {
    e.preventDefault();
    const body = { grant: [], deny: [] };
    for (const [perm, r] of Object.entries(rows)) {
      if (r.effect) body[r.effect].push({ perm, expires_at: endOfDay(r.exp), note: r.note.trim() || null });
    }
    const r = await api(`/api/users/${id}/permissions`, 'PUT', body);
    toast(r?.logged_out ? 'Đã lưu quyền hạn. Người này đã bị đăng xuất, cần đăng nhập lại.' : 'Đã lưu quyền hạn');
    onClose();
  });
  return (
    <form id="perm-form" onSubmit={save}>
      <Table rowKey="key" rows={d.available} columns={[
        { key: 'label', label: 'Quyền hạn', render: (p) => <><b>{p.label}</b><br /><span className="muted">{p.key}</span></> },
        { key: 'by_role', label: 'Theo vai trò', render: (p) => (p.by_role ? <Tag tone="ok">Có</Tag> : <span className="muted">Không</span>) },
        { key: 'effect', label: 'Thiết lập riêng', render: (p) => (
          <select aria-label={`Thiết lập ${p.key}`} value={rows[p.key].effect} onChange={(e) => set(p.key, { effect: e.target.value })}>
            <option value="">Theo vai trò</option>
            <option value="grant">Cấp thêm</option>
            <option value="deny">Thu hồi</option>
          </select>
        ) },
        { key: 'exp', label: 'Hết hạn', render: (p) => <input type="date" aria-label={`Hết hạn ${p.key}`} value={rows[p.key].exp} onChange={(e) => set(p.key, { exp: e.target.value })} /> },
        { key: 'note', label: 'Ghi chú', render: (p) => <input aria-label={`Ghi chú ${p.key}`} value={rows[p.key].note} onChange={(e) => set(p.key, { note: e.target.value })} /> },
      ]} />
      <p>Đang có: {d.effective.length ? d.effective.map((x) => <Tag key={x}>{x}</Tag>) : <span className="muted">không có quyền hạn riêng nào</span>}</p>
      <p className="muted">Admin không tự đổi quyền của chính mình. Mọi thay đổi được ghi nhật ký.</p>
    </form>
  );
}

// Khu vực thêm (ngoài khu vực chính theo chi nhánh). Chỉ chủ giao quyền quản trị khu vực.
export function RegionsModal({ u, owner, onClose, onSaved }) {
  const st = joinStates(useApi(`/api/users/${u.id}/regions`), useApi('/api/regions'));
  return (
    <Modal open icon="map-pin" title={`Khu vực thêm: ${u.username}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Đóng</Button><Button variant="pri" icon="save" type="submit" form="reg-form">Lưu khu vực</Button></>}>
      <Async state={st}>{([d, regions]) => <RegionsEditor d={d} regions={regions} u={u} owner={owner} onClose={onClose} onSaved={onSaved} />}</Async>
    </Modal>
  );
}

function RegionsEditor({ d, regions, u, owner, onClose, onSaved }) {
  const canAdm = owner && u.roles.split(',').includes('admin');
  const list = regions.filter((r) => r.active && r.id !== d.home_region && (owner || r.can_admin));
  const has = Object.fromEntries(d.regions.map((x) => [x.region_id, x]));
  const [sel, setSel] = useState(() => Object.fromEntries(list.map((r) => [r.id, { on: !!has[r.id], adm: !!has[r.id]?.is_admin }])));
  const set = (id, patch) => setSel((s) => ({ ...s, [id]: { ...s[id], ...patch } }));
  const [save] = useAction(async (e) => {
    e.preventDefault();
    const regs = list.filter((r) => sel[r.id].on).map((r) => ({ region_id: r.id, is_admin: canAdm && sel[r.id].adm }));
    const r = await api(`/api/users/${u.id}/regions`, 'PUT', { regions: regs });
    toast(r?.logged_out ? 'Đã lưu khu vực. Người này đã bị đăng xuất, cần đăng nhập lại.' : 'Đã lưu khu vực');
    onSaved();
    onClose();
  });
  return (
    <form id="reg-form" onSubmit={save}>
      <p>Khu vực chính: <b>{regions.find((r) => r.id === d.home_region)?.code || d.home_region}</b> (theo chi nhánh). Khu vực thêm cho phép làm việc ở khu vực khác.</p>
      <Table rowKey="id" rows={list} empty={<p className="muted">Không có khu vực nào khác để thêm.</p>} columns={[
        { key: 'name', label: 'Khu vực', render: (r) => `${r.code} - ${r.name}` },
        { key: 'on', label: 'Thêm', render: (r) => <Check compact label="" aria-label={`Thêm ${r.code}`} checked={sel[r.id].on} onChange={(e) => set(r.id, { on: e.target.checked })} /> },
        canAdm && { key: 'adm', label: 'Quản trị khu vực này', render: (r) => <Check compact label="" aria-label={`Quản trị ${r.code}`} checked={sel[r.id].adm} onChange={(e) => set(r.id, { adm: e.target.checked })} /> },
      ].filter(Boolean)} />
    </form>
  );
}

// Phạm vi hành nghề của bác sĩ đọc phim đối tác CĐHA (Đợt 9, PUT /api/imaging/reader-scopes/:id): loại ca được ký.
// Chưa khai báo thì bác sĩ không ký được báo cáo. Nhãn như MODALITIES của modules/imaging.js.
const MODS = [['CT', 'CT (cắt lớp vi tính)'], ['MR', 'MRI (cộng hưởng từ)'], ['XR', 'X-quang'], ['US', 'Siêu âm'], ['MG', 'Nhũ ảnh'], ['OT', 'Khác']];
export function ScopeModal({ u, onClose }) {
  const st = useApi('/api/imaging/reader-scopes');
  return (
    <Modal open icon="eye" title={`Phạm vi đọc phim: ${u.username}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Đóng</Button><Button variant="pri" icon="save" type="submit" form="scope-form">Lưu phạm vi</Button></>}>
      <Async state={st}>{(list) => <ScopeEditor cur={list.find((x) => x.id === u.id)} u={u} onClose={onClose} />}</Async>
    </Modal>
  );
}

function ScopeEditor({ cur, u, onClose }) {
  const [mods, setMods] = useState(() => new Set(cur?.modalities || []));
  const [note, setNote] = useState(cur?.note || '');
  const all = mods.has('ALL');
  const flip = (k, on) => setMods((s) => { const n = new Set(s); if (on) n.add(k); else n.delete(k); return n; });
  const [save] = useAction(async (e) => {
    e.preventDefault();
    await api(`/api/imaging/reader-scopes/${u.id}`, 'PUT', { modalities: all ? ['ALL'] : [...mods], note: note.trim() || null });
    toast('Đã lưu phạm vi đọc phim');
    onClose();
  });
  if (!cur) return <p className="muted">Tài khoản này không phải bác sĩ đọc phim của đối tác CĐHA.</p>;
  return (
    <form id="scope-form" onSubmit={save}>
      <p>Chọn các loại ca bác sĩ được đọc và ký, theo chứng chỉ hành nghề. Không chọn loại nào thì bác sĩ không ký được.</p>
      <Check label="Mọi loại ca" checked={all} onChange={(e) => flip('ALL', e.target.checked)} />
      {MODS.map(([k, label]) => <Check key={k} label={label} disabled={all} checked={all || mods.has(k)} onChange={(e) => flip(k, e.target.checked)} />)}
      <Field label="Ghi chú (vd. phạm vi ghi trên chứng chỉ hành nghề)">
        <input aria-label="Ghi chú phạm vi" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className="muted">Mỗi lần đổi được ghi nhật ký. Chỉ quản trị toàn phòng khám đổi được.</p>
    </form>
  );
}
