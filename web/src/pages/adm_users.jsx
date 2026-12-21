// Người dùng: chủ phòng khám và quản trị khu vực cùng dùng trang này nhưng quyền khác nhau.
//  - Chủ: cấp được vai trò Quản trị khu vực, giao quản trị khu vực thêm; thấy mọi khu vực.
//  - Quản trị khu vực: không cấp vai trò admin, không đụng chủ; chỉ quản lý người trong khu vực mình (u.can_manage do máy chủ quyết).
// Mỗi tài khoản nhiều vai trò; quyền hạn cấp thêm / thu hồi có hạn; tài khoản đối tác chỉ admin tạo (partner_type).
// Máy chủ vẫn là nơi chặn thật; giao diện chỉ ẩn nút theo vai trò.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { qs } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Tag, Toolbar, confirmBox, promptBox, toast } from '../ui/index.js';
import { Check, Warnings, dayOnly, endOfDay, joinStates, roleWarnings } from './admin/common.jsx';
import { PermsModal, RegionsModal } from './admin/UserPanels.jsx';

const KIND = { owner: 'Chủ phòng khám', staff: 'Nhân viên', partner: 'Đối tác' };

export default function AdmUsers() {
  const { user, roles: roleNames, partnerTypes } = useSession();
  const owner = !!user.owner;
  const [filter, setFilter] = useState({ region_id: '', kind: '' });
  const users = useApi('/api/adm/users' + qs(filter));
  const meta = joinStates(useApi('/api/permissions'), useApi('/api/regions'), useApi('/api/adm/branches'), useApi('/api/adm/partner-profiles'));
  const [permsFor, setPermsFor] = useState(null);
  const [regionsFor, setRegionsFor] = useState(null);

  return (
    <>
      <Async state={meta}>
        {([perm, regions, branches, prof]) => {
          const rname = Object.fromEntries(regions.map((r) => [r.id, r.code]));
          // owner và partner không cấp qua danh sách vai trò; quản trị khu vực chỉ chủ mới cấp.
          const roleList = perm.roles.filter((r) => r.key !== 'owner' && r.key !== 'partner' && (owner || r.key !== 'admin'));
          const scope = Object.fromEntries(perm.roles.map((r) => [r.key, r.scope]));
          return (
            <>
              <NewUser owner={owner} roleList={roleList} scope={scope} roleNames={roleNames} partnerTypes={partnerTypes} branches={branches} rname={rname} prof={prof} onDone={users.reload} />
              <Card title="Danh sách tài khoản" icon="users">
                <form className="toolbar" onSubmit={(e) => e.preventDefault()}>
                  <Field label="Khu vực">
                    <Select value={filter.region_id} onChange={(e) => setFilter((f) => ({ ...f, region_id: e.target.value }))} placeholder="Tất cả"
                      options={regions.map((r) => [r.id, `${r.code} - ${r.name}`])} />
                  </Field>
                  <Field label="Loại">
                    <Select value={filter.kind} onChange={(e) => setFilter((f) => ({ ...f, kind: e.target.value }))} placeholder="Tất cả" options={KIND} />
                  </Field>
                </form>
                <Async state={users}>
                  {(rows) => (rows.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead><tr><th>Tài khoản</th><th>Khu vực</th><th>Vai trò</th><th>Chứng chỉ / hạn dùng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
                        <tbody>
                          {rows.map((u) => (
                            <UserRow key={`${u.id}:${u.roles}:${u.practice_license_no}:${u.expires_at}`} u={u} me={user} roleList={roleList} scope={scope}
                              roleNames={roleNames} partnerTypes={partnerTypes} rname={rname} reload={users.reload}
                              onPerms={() => setPermsFor(u)} onRegions={() => setRegionsFor(u)} />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <Empty text="Không có tài khoản phù hợp" icon="users" />)}
                </Async>
                <p className="muted">Tài khoản không bị xóa; chỉ vô hiệu hóa. Chủ phòng khám do quản trị nền tảng thay đổi. Mật khẩu đặt lại buộc người dùng đổi ở lần đăng nhập sau. Đặt lại 2FA đăng xuất mọi phiên của người đó.</p>
              </Card>
            </>
          );
        }}
      </Async>
      {permsFor && <PermsModal u={permsFor} onClose={() => setPermsFor(null)} />}
      {regionsFor && <RegionsModal u={regionsFor} owner={owner} onClose={() => setRegionsFor(null)} onSaved={users.reload} />}
    </>
  );
}

function NewUser({ owner, roleList, scope, roleNames, partnerTypes, branches, rname, prof, onDone }) {
  const [kind, setKind] = useState('staff');
  const [picked, setPicked] = useState([]);
  const [lic, setLic] = useState('');
  const partner = kind === 'partner';
  const [create, saving] = useAction(async (o) => api('/api/users', 'POST', o), { after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    o.roles = partner ? [] : picked;
    o.expires_at = endOfDay(o.expires_at);
    if (partner) o.partner_id = o.partner_id ? Number(o.partner_id) : null;
    const r = await create(o);
    if (!r) return;
    const w = partner ? [] : roleWarnings(o.roles, o.practice_license_no, roleNames);
    toast(w.length ? 'Đã tạo. ' + w.join(' ') : 'Đã tạo');
    f.reset();
    setKind('staff'); setPicked([]); setLic('');
  };
  const toggle = (k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  return (
    <Card title="Tạo tài khoản" icon="user-plus">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Loại tài khoản">
            <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="staff">Nhân viên</option>
              <option value="partner">Đối tác (chỉ admin tạo)</option>
            </select>
          </Field>
          <Field label="Chi nhánh (quyết định khu vực chính)">
            <Select name="branch_id" options={branches.filter((b) => b.can_edit && b.active).map((b) => [b.id, `${b.name} (${rname[b.region_id] || ''})`])} />
          </Field>
          <Field label="Tên đăng nhập"><input name="username" required /></Field>
          <Field label="Họ tên / tên người đại diện"><input name="full_name" required /></Field>
          <Field label="Mật khẩu tạm (≥10, chữ và số)"><input name="password" type="password" required autoComplete="new-password" /></Field>
          <Field label="Hạn dùng tài khoản (để trống = không hạn)"><input name="expires_at" type="date" /></Field>
          {!partner && <Field label="Số chứng chỉ hành nghề"><input name="practice_license_no" value={lic} onChange={(e) => setLic(e.target.value)} /></Field>}
          {partner && (
            <>
              <Field label="Loại đối tác"><Select name="partner_type" options={partnerTypes || {}} /></Field>
              <Field label={prof.available ? 'Hồ sơ đối tác' : 'Hồ sơ đối tác (nhập mã hồ sơ)'}>
                {prof.available
                  ? <Select name="partner_id" placeholder="- chưa gắn -" options={prof.items.map((p) => [p.id, `${p.name} (${p.types})`])} />
                  : <input name="partner_id" type="number" min="1" />}
              </Field>
            </>
          )}
          {!partner && (
            <fieldset style={{ gridColumn: '1/-1' }}>
              <legend>Vai trò</legend>
              {roleList.map((r) => (
                <Check key={r.key} label={r.label} hint={scope[r.key]} checked={picked.includes(r.key)} onChange={() => toggle(r.key)} />
              ))}
            </fieldset>
          )}
          {!partner && <div style={{ gridColumn: '1/-1' }}><Warnings list={roleWarnings(picked, lic, roleNames)} /></div>}
          <div><Button variant="pri" type="submit" icon="user-plus" busy={saving}>Tạo tài khoản</Button></div>
        </FormGrid>
      </form>
      <p className="muted">Không gán được vai trò Chủ phòng khám hay Đối tác qua danh sách vai trò. {owner ? '' : 'Quản trị khu vực không cấp được vai trò Quản trị khu vực.'}</p>
    </Card>
  );
}

function UserRow({ u, me, roleList, scope, roleNames, partnerTypes, rname, reload, onPerms, onRegions }) {
  const m = u.can_manage;
  const isPartner = u.kind === 'partner';
  const [roles, setRoles] = useState(() => u.roles.split(',').filter(Boolean));
  const [lic, setLic] = useState(u.practice_license_no || '');
  const [exp, setExp] = useState(dayOnly(u.expires_at));
  const [dirty, setDirty] = useState(false);
  const warnings = dirty ? roleWarnings(roles, lic, roleNames) : (u.warnings || []).map((x) => x.message);
  const [run, busy] = useAction(async (fn) => { const msg = await fn(); if (msg) toast(msg); return !!msg; }, { after: (ok) => { if (ok) reload(); } });

  const saveRoles = () => run(async () => {
    let msg = 'Đã cập nhật';
    if (!isPartner) {
      const r = await api(`/api/adm/users/${u.id}/roles`, 'PUT', { roles });
      if (r.warnings?.length) msg = 'Đã lưu vai trò. ' + r.warnings.map((x) => x.message).join(' ');
    }
    const body = { expires_at: endOfDay(exp) };
    if (!isPartner) body.practice_license_no = lic.trim() || null;
    await api('/api/users/' + u.id, 'PUT', body);
    return msg;
  });
  const reset2fa = () => run(async () => {
    if (!(await confirmBox('Đặt lại 2FA cho tài khoản này? Họ bị đăng xuất và phải cài lại 2FA.', { danger: true, okText: 'Đặt lại 2FA' }))) return null;
    await api('/api/users/' + u.id, 'PUT', { reset_2fa: true });
    return 'Đã đặt lại 2FA; phiên đang mở của người này bị đăng xuất.';
  });
  const toggleActive = () => run(async () => {
    let reason = '';
    if (u.active) {
      reason = await promptBox('Lý do khóa tài khoản?', { required: true, title: 'Khóa tài khoản ' + u.username });
      if (!reason) return null;
    }
    await api(`/api/adm/users/${u.id}/status`, 'POST', { active: !u.active, reason });
    return 'Đã cập nhật';
  });
  const clearLock = () => run(async () => { await api(`/api/adm/users/${u.id}/unlock`, 'POST'); return 'Đã cập nhật'; });
  const resetPw = () => run(async () => {
    if (Number(u.id) === me.id) { toast('Dùng nút "Đổi mật khẩu" ở góc trên để đổi mật khẩu của chính mình', true); return null; }
    const pw = await promptBox('Mật khẩu tạm cho người này (≥10 ký tự, có cả chữ và số). Họ phải đổi khi đăng nhập:', { required: true, type: 'password', title: 'Đặt lại mật khẩu ' + u.username });
    if (!pw) return null;
    await api('/api/users/' + u.id, 'PUT', { password: pw });
    return 'Đã đặt mật khẩu tạm. Phiên đang mở của người này đã bị đăng xuất.';
  });

  return (
    <tr data-user={u.username}>
      <td>
        <b>{u.username}</b><br />{u.full_name}<br />
        <Tag>{KIND[u.kind] || u.kind}</Tag>{u.partner_type && <> <Tag>{partnerTypes?.[u.partner_type] || u.partner_type}</Tag></>}
      </td>
      <td>
        <Tag tone="ok">{rname[u.region_id] || u.region_id}</Tag>{' '}
        {u.extra_regions.map((x) => <Tag key={x.region_id}>{rname[x.region_id] || x.region_id}{x.is_admin ? ' (QT)' : ''}</Tag>)}
      </td>
      <td>
        {isPartner ? <span className="muted">Chỉ cổng đối tác</span> : (
          <>
            <div>
              {roleList.map((r) => (
                <Check compact key={r.key} title={scope[r.key] || ''} label={r.label} disabled={!m} checked={roles.includes(r.key)}
                  onChange={(e) => { setDirty(true); setRoles((p) => (e.target.checked ? [...p, r.key] : p.filter((x) => x !== r.key))); }} />
              ))}
            </div>
            <Warnings list={warnings} />
          </>
        )}
      </td>
      <td>
        {!isPartner && <input aria-label={`Số chứng chỉ ${u.username}`} value={lic} disabled={!m} onChange={(e) => { setDirty(true); setLic(e.target.value); }} />}
        <input type="date" aria-label={`Hạn dùng ${u.username}`} value={exp} disabled={!m} onChange={(e) => setExp(e.target.value)} />
        {u.expired && <Tag tone="bad">Hết hạn</Tag>}
      </td>
      <td>
        {u.active ? <Tag tone="ok">Hoạt động</Tag> : <Tag tone="bad">Đã khóa</Tag>}{' '}
        {u.locked && <Tag tone="warn">Khóa đăng nhập tạm</Tag>}{' '}
        {u.totp_enabled ? <Tag tone="ok">2FA</Tag> : <Tag tone="warn">Chưa bật 2FA</Tag>}
      </td>
      <td>
        {m ? (
          <Toolbar>
            <Button variant="ghost" icon="save" data-a="roles" onClick={saveRoles} disabled={busy}>Lưu vai trò / hạn</Button>
            <Button variant={u.active ? 'danger' : 'ghost'} icon={u.active ? 'lock' : 'check'} data-a="lock" onClick={toggleActive} disabled={busy}>{u.active ? 'Khóa' : 'Mở khóa'}</Button>
            <Button variant="ghost" icon="key" data-a="clear" onClick={clearLock} disabled={busy}>Gỡ khóa đăng nhập</Button>
            <Button variant="ghost" icon="key" data-a="pw" onClick={resetPw} disabled={busy}>Đặt lại mật khẩu</Button>
            <Button variant="ghost" icon="shield" data-a="r2fa" onClick={reset2fa} disabled={busy}>Đặt lại 2FA</Button>
            {!isPartner && <Button variant="ghost" icon="map-pin" data-a="regions" onClick={onRegions}>Khu vực thêm</Button>}
            <Button variant="ghost" icon="shield" data-a="perms" onClick={onPerms}>Quyền hạn riêng</Button>
          </Toolbar>
        ) : <span className="muted">Không thuộc quyền quản lý của bạn</span>}
      </td>
    </tr>
  );
}
