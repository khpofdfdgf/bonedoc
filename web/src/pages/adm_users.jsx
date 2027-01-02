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
import { PermsModal, RegionsModal, ScopeModal } from './admin/UserPanels.jsx';

const KIND = { owner: 'Chủ phòng khám', staff: 'Nhân viên', partner: 'Đối tác' };

// Vị trí trong đối tác (core/accounts.js PARTNER_ROLES): [[khóa, nhãn], ...] của một loại đối tác; [] nếu loại đó không chia vị trí.
const positionsOf = (partnerRoles, type) => Object.entries(partnerRoles?.[type] || {}).map(([k, v]) => [k, v.label + (v.license ? ' - cần CCHN' : '')]);
const needsLicense = (partnerRoles, type, role) => !!partnerRoles?.[type]?.[role || Object.keys(partnerRoles?.[type] || {})[0]]?.license;

export default function AdmUsers() {
  const { user, roles: roleNames, partnerTypes, partnerRoles } = useSession();
  const owner = !!user.owner;
  const [filter, setFilter] = useState({ region_id: '', kind: '' });
  const users = useApi('/api/adm/users' + qs(filter));
  const contacts = useApi('/api/users');   // email, SĐT (danh sách /api/adm/users không có hai cột này)
  const reloadAll = () => { users.reload(); contacts.reload(); };
  const contactOf = Object.fromEntries((contacts.data || []).map((c) => [c.id, c]));
  const meta = joinStates(useApi('/api/permissions'), useApi('/api/regions'), useApi('/api/adm/branches'), useApi('/api/adm/partner-profiles'));
  const [permsFor, setPermsFor] = useState(null);
  const [regionsFor, setRegionsFor] = useState(null);
  const [scopeFor, setScopeFor] = useState(null);

  return (
    <>
      <Async state={meta}>
        {([perm, regions, branches, prof]) => {
          const rname = Object.fromEntries(regions.map((r) => [r.id, r.code]));
          // owner và partner không cấp qua danh sách vai trò; quản trị khu vực và quản trị kỹ thuật chỉ chủ mới cấp.
          const roleList = perm.roles.filter((r) => r.key !== 'owner' && r.key !== 'partner' && (owner || (r.key !== 'admin' && r.key !== 'tech_admin')));
          const scope = Object.fromEntries(perm.roles.map((r) => [r.key, r.scope]));
          return (
            <>
              <NewUser owner={owner} roleList={roleList} scope={scope} roleNames={roleNames} partnerTypes={partnerTypes} partnerRoles={partnerRoles} branches={branches} rname={rname} prof={prof} onDone={reloadAll} />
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
                        <thead><tr><th>Tài khoản</th><th>Khu vực</th><th>Vai trò</th><th>Chứng chỉ / email / SĐT / hạn dùng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
                        <tbody>
                          {rows.map((u) => (
                            <UserRow key={`${u.id}:${u.roles}:${u.practice_license_no}:${u.expires_at}:${u.partner_role}:${u.license_expires_at}:${contactOf[u.id]?.email}:${contactOf[u.id]?.phone}`} u={{ ...u, email: contactOf[u.id]?.email || '', phone: contactOf[u.id]?.phone || '' }} me={user} roleList={roleList} scope={scope}
                              roleNames={roleNames} partnerTypes={partnerTypes} partnerRoles={partnerRoles} rname={rname} reload={reloadAll}
                              onPerms={() => setPermsFor(u)} onRegions={() => setRegionsFor(u)} onScope={() => setScopeFor(u)} />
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
      {regionsFor && <RegionsModal u={regionsFor} owner={owner} onClose={() => setRegionsFor(null)} onSaved={reloadAll} />}
      {scopeFor && <ScopeModal u={scopeFor} onClose={() => setScopeFor(null)} />}
    </>
  );
}

function NewUser({ owner, roleList, scope, roleNames, partnerTypes, partnerRoles, branches, rname, prof, onDone }) {
  const [kind, setKind] = useState('staff');
  const [picked, setPicked] = useState([]);
  const [lic, setLic] = useState('');
  const [ptype, setPtype] = useState('');
  const [prole, setProle] = useState('');
  const partner = kind === 'partner';
  const ptypeV = ptype || Object.keys(partnerTypes || {})[0] || '';   // mặc định: loại đầu tiên (như ô chọn không điều khiển trước đây)
  const positions = partner ? positionsOf(partnerRoles, ptypeV) : [];
  const partnerLicense = partner && needsLicense(partnerRoles, ptypeV, prole);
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
    setKind('staff'); setPicked([]); setLic(''); setPtype(''); setProle('');
  };
  const toggle = (k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  return (
    <Card title="Tạo tài khoản" icon="user-plus">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Loại tài khoản">
            <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="staff">Nhân viên</option>
              <option value="partner">Đối tác (chỉ quản trị toàn phòng khám tạo)</option>
            </select>
          </Field>
          <Field label="Chi nhánh (quyết định khu vực chính)">
            <Select name="branch_id" options={branches.filter((b) => b.can_edit && b.active).map((b) => [b.id, `${b.name} (${rname[b.region_id] || ''})`])} />
          </Field>
          <Field label="Tên đăng nhập"><input name="username" required /></Field>
          <Field label="Họ tên / tên người đại diện"><input name="full_name" required /></Field>
          <Field label="Email (đăng nhập được bằng email)"><input name="email" type="email" autoComplete="off" maxLength={120} /></Field>
          <Field label="Số điện thoại di động (đăng nhập được bằng số này)"><input name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={20} placeholder="0912345678" /></Field>
          <Field label="Mật khẩu tạm (≥10, chữ và số)"><input name="password" type="password" required autoComplete="new-password" /></Field>
          <Field label="Hạn dùng tài khoản (để trống = không hạn)"><input name="expires_at" type="date" /></Field>
          {!partner && <Field label="Số chứng chỉ hành nghề"><input name="practice_license_no" value={lic} onChange={(e) => setLic(e.target.value)} /></Field>}
          {partner && (
            <>
              <Field label="Loại đối tác"><Select name="partner_type" value={ptypeV} onChange={(e) => { setPtype(e.target.value); setProle(''); }} options={partnerTypes || {}} /></Field>
              {positions.length > 0 && (
                <Field label="Vị trí trong đối tác"><Select name="partner_role" value={prole || positions[0][0]} onChange={(e) => setProle(e.target.value)} options={positions} /></Field>
              )}
              {partnerLicense && <Field label="Số chứng chỉ hành nghề (bắt buộc)"><input name="practice_license_no" required value={lic} onChange={(e) => setLic(e.target.value)} /></Field>}
              {partnerLicense && <Field label="Hạn chứng chỉ hành nghề (quá hạn thì không ký được)"><input name="license_expires_at" type="date" /></Field>}
              <Field label="Đối tác (chọn từ danh bạ đối tác)">
                {prof.available
                  ? <Select name="partner_id" required placeholder="- chọn đối tác -" options={prof.items.filter((p) => String(p.types).split(',').includes(ptypeV)).map((p) => [p.id, `${p.name} (${p.code})`])} />
                  : <span className="muted">Chưa có danh bạ đối tác nên chưa tạo được tài khoản đối tác.</span>}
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

function UserRow({ u, me, roleList, scope, roleNames, partnerTypes, partnerRoles, rname, reload, onPerms, onRegions, onScope }) {
  const m = u.can_manage;
  const isPartner = u.kind === 'partner';
  const positions = isPartner ? positionsOf(partnerRoles, u.partner_type) : [];
  const [prole, setProle] = useState(u.partner_role || positions[0]?.[0] || '');
  const partnerLicense = isPartner && needsLicense(partnerRoles, u.partner_type, prole);
  const [roles, setRoles] = useState(() => u.roles.split(',').filter(Boolean));
  const [lic, setLic] = useState(u.practice_license_no || '');
  const [licExp, setLicExp] = useState(dayOnly(u.license_expires_at));
  const [exp, setExp] = useState(dayOnly(u.expires_at));
  const [email, setEmail] = useState(u.email || '');
  const [phone, setPhone] = useState(u.phone || '');
  const [dirty, setDirty] = useState(false);
  const self = Number(u.id) === me.id;
  const warnings = dirty ? roleWarnings(roles, lic, roleNames) : (u.warnings || []).map((x) => x.message);
  const [run, busy] = useAction(async (fn) => { const msg = await fn(); if (msg) toast(msg); return !!msg; }, { after: (ok) => { if (ok) reload(); } });

  const saveRoles = () => run(async () => {
    let msg = 'Đã cập nhật', out = false;
    if (!isPartner) {
      const r = await api(`/api/adm/users/${u.id}/roles`, 'PUT', { roles });
      out = !!r.logged_out;
      if (r.warnings?.length) msg = 'Đã lưu vai trò. ' + r.warnings.map((x) => x.message).join(' ');
    }
    const body = { expires_at: endOfDay(exp) };
    if (!self) { body.email = email.trim(); body.phone = phone.trim(); }   // của chính mình: đổi qua nút "Email, số điện thoại đăng nhập" (cần mật khẩu), không gửi ở đây
    if (!isPartner || partnerLicense || u.practice_license_no) body.practice_license_no = lic.trim() || null;
    if (isPartner && positions.length) body.partner_role = prole;   // vị trí trong đối tác (máy chủ kiểm tra CCHN với vị trí hành nghề)
    if (partnerLicense) body.license_expires_at = licExp || null;   // hạn CCHN của đối tác (quá hạn thì không ký báo cáo được)
    const r2 = await api('/api/users/' + u.id, 'PUT', body);
    if (out || r2?.logged_out) msg += ' Người này đã bị đăng xuất, cần đăng nhập lại.';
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
  const logoutAll = () => run(async () => {
    if (!(await confirmBox(`Đăng xuất ${u.username} khỏi mọi thiết bị (${u.sessions} phiên đang mở)? Người này cần đăng nhập lại.`, { danger: true, okText: 'Đăng xuất mọi thiết bị' }))) return null;
    const r = await api(`/api/adm/users/${u.id}/logout-all`, 'POST', {});
    return r.count ? `Đã đăng xuất ${r.count} phiên của ${u.username}` : 'Người này không có phiên nào đang mở';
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
        {(u.email || u.phone) && <><span className="muted" data-f="contact">{[u.email, u.phone].filter(Boolean).join(' · ')}</span><br /></>}
        <Tag>{KIND[u.kind] || u.kind}</Tag>{u.partner_type && <> <Tag>{partnerTypes?.[u.partner_type] || u.partner_type}</Tag></>}
      </td>
      <td>
        <Tag tone="ok">{rname[u.region_id] || u.region_id}</Tag>{' '}
        {u.extra_regions.map((x) => <Tag key={x.region_id}>{rname[x.region_id] || x.region_id}{x.is_admin ? ' (QT)' : ''}</Tag>)}
      </td>
      <td>
        {isPartner ? (positions.length ? (
          <Field label="Vị trí trong đối tác">
            <Select aria-label={`Vị trí ${u.username}`} value={prole} disabled={!m} onChange={(e) => { setDirty(true); setProle(e.target.value); }} options={positions} />
          </Field>
        ) : <span className="muted">Chỉ cổng đối tác</span>) : (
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
        {(!isPartner || partnerLicense) && <input aria-label={`Số chứng chỉ ${u.username}`} placeholder={partnerLicense ? 'Số CCHN (bắt buộc)' : undefined} value={lic} disabled={!m} onChange={(e) => { setDirty(true); setLic(e.target.value); }} />}
        {partnerLicense && <input type="date" aria-label={`Hạn CCHN ${u.username}`} title="Hạn chứng chỉ hành nghề" value={licExp} disabled={!m} onChange={(e) => setLicExp(e.target.value)} />}
        <input type="email" aria-label={`Email ${u.username}`} placeholder="Email" autoComplete="off" value={email} disabled={!m || self} onChange={(e) => setEmail(e.target.value)} />
        <input type="tel" aria-label={`Số điện thoại ${u.username}`} placeholder="Số điện thoại" autoComplete="off" value={phone} disabled={!m || self} onChange={(e) => setPhone(e.target.value)} />
        <input type="date" aria-label={`Hạn dùng ${u.username}`} value={exp} disabled={!m} onChange={(e) => setExp(e.target.value)} />
        {self && <small className="muted" data-f="self-contact-hint">Email, SĐT của chính mình: dùng nút "Email, số điện thoại đăng nhập" ở thanh trên.</small>}
        {u.expired && <Tag tone="bad">Hết hạn</Tag>}
      </td>
      <td>
        {u.active ? <Tag tone="ok">Hoạt động</Tag> : <Tag tone="bad">Đã khóa</Tag>}{' '}
        {u.locked && <Tag tone="warn">Khóa đăng nhập tạm</Tag>}{' '}
        {u.totp_enabled ? <Tag tone="ok">2FA</Tag> : <Tag tone="warn">Chưa bật 2FA</Tag>}{' '}
        <Tag data-f="sessions" title="Số thiết bị đang đăng nhập">{u.sessions || 0} phiên đang mở</Tag>
      </td>
      <td>
        {m ? (
          <Toolbar>
            <Button variant="ghost" icon="save" data-a="roles" onClick={saveRoles} disabled={busy}>Lưu vai trò / hạn</Button>
            <Button variant={u.active ? 'danger' : 'ghost'} icon={u.active ? 'lock' : 'check'} data-a="lock" onClick={toggleActive} disabled={busy}>{u.active ? 'Khóa' : 'Mở khóa'}</Button>
            <Button variant="ghost" icon="logout" data-a="logout-all" onClick={logoutAll} disabled={busy || !u.sessions}>Đăng xuất mọi thiết bị</Button>
            <Button variant="ghost" icon="key" data-a="clear" onClick={clearLock} disabled={busy}>Gỡ khóa đăng nhập</Button>
            <Button variant="ghost" icon="key" data-a="pw" onClick={resetPw} disabled={busy}>Đặt lại mật khẩu</Button>
            <Button variant="ghost" icon="shield" data-a="r2fa" onClick={reset2fa} disabled={busy}>Đặt lại 2FA</Button>
            {!isPartner && <Button variant="ghost" icon="map-pin" data-a="regions" onClick={onRegions}>Khu vực thêm</Button>}
            {isPartner && u.partner_type === 'imaging' && u.partner_role === 'doctor' && <Button variant="ghost" icon="eye" data-a="scope" onClick={onScope}>Phạm vi đọc phim</Button>}
            <Button variant="ghost" icon="shield" data-a="perms" onClick={onPerms}>Quyền hạn riêng</Button>
          </Toolbar>
        ) : <span className="muted">Không thuộc quyền quản lý của bạn</span>}
      </td>
    </tr>
  );
}
