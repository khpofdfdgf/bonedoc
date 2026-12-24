// Tài khoản quản trị nền tảng (chỉ tài khoản toàn quyền thấy mục này): thêm tài khoản quản lý, đổi vai trò, khóa / mở, đặt lại mật khẩu.
// Mật khẩu tạm chỉ hiện một lần; người nhận phải đổi mật khẩu (và bật 2FA nếu máy chủ bắt buộc) khi đăng nhập lần đầu.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { date } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Muted, Select, Table, Tag, promptBox, toast } from '../../ui/index.js';
import { usePlatform } from '../ctx.js';

const ROLES = [['manager', 'Quản lý'], ['super', 'Toàn quyền']];
const ROLE_NAME = Object.fromEntries(ROLES);
const askPw = () => promptBox('Nhập mật khẩu của bạn để xác nhận thao tác này.', { type: 'password', required: true, label: 'Mật khẩu của bạn', title: 'Xác nhận', okText: 'Xác nhận' });

export default function Admins() {
  const { admin } = usePlatform();
  const list = useApi('/api/platform/admins');
  const [temp, setTemp] = useState(null);   // { username, password } vừa tạo / đặt lại
  const [create, creating] = useAction(async (e) => {
    const f = e.currentTarget, r = await api('/api/platform/admins', 'POST', formData(f));
    f.reset();
    setTemp({ username: r.username, password: r.temp_password });
    toast('Đã tạo tài khoản ' + r.username);
  }, { after: () => list.reload() });
  const [act] = useAction(async (a, kind) => {
    const pw = await askPw();
    if (pw == null) return;
    if (kind === 'logout') {
      const r = await api(`/api/platform/admins/${a.id}/logout-all`, 'POST', { confirm_password: pw });
      toast(r.count ? `Đã đăng xuất ${r.count} phiên của ${a.username}` : `${a.username} không có phiên nào đang đăng nhập`);
      return;
    }
    if (kind === 'reset') {
      const r = await api(`/api/platform/admins/${a.id}/reset`, 'POST', { confirm_password: pw });
      setTemp({ username: r.username, password: r.temp_password });
      toast('Đã đặt lại mật khẩu ' + r.username);
      return;
    }
    const body = kind === 'role' ? { role: a.role === 'super' ? 'manager' : 'super' } : { active: !a.active };
    await api(`/api/platform/admins/${a.id}`, 'PUT', { ...body, confirm_password: pw });
    toast('Đã lưu ' + a.username);
  }, { after: () => list.reload() });

  return (
    <>
      <Muted>Quản lý: làm việc với phòng khám, gói cước, thuê bao, bài viết. Toàn quyền: mọi việc của Quản lý, cộng thêm tạo tài khoản quản trị, khôi phục khóa, đổi cấu hình gửi tin.</Muted>
      {temp && (
        <Card title="Mật khẩu tạm" icon="key" id="temp-pw">
          <div className="secret-box" role="alert">
            Tài khoản: <b>{temp.username}</b><br />Mật khẩu tạm: <code data-temp-pw>{temp.password}</code><br />
            <span className="muted">Mật khẩu chỉ hiện một lần. Gửi riêng cho người dùng. Họ phải đổi mật khẩu khi đăng nhập lần đầu.</span>
          </div>
          <Button variant="ghost" icon="check" onClick={() => setTemp(null)}>Đã ghi lại</Button>
        </Card>
      )}
      <Card title="Thêm tài khoản quản trị" icon="user-plus">
        <form id="admin-form" onSubmit={(e) => { e.preventDefault(); create(e); }}>
          <FormGrid>
            <Field label="Tên đăng nhập" hint="3-50 ký tự không dấu: chữ, số, . _ -"><input name="username" required minLength={3} maxLength={50} pattern="[A-Za-z0-9._\-]{3,50}" autoComplete="off" /></Field>
            <Field label="Họ tên"><input name="full_name" required maxLength={100} /></Field>
            <Field label="Email (không bắt buộc)"><input name="email" type="email" maxLength={120} /></Field>
            <Field label="Vai trò"><Select name="role" options={ROLES} /></Field>
            <Field label="Mật khẩu của bạn" hint="Nhập lại để xác nhận"><input name="confirm_password" type="password" required autoComplete="current-password" /></Field>
          </FormGrid>
          <div className="gap-top"><Button variant="pri" type="submit" icon="user-plus" busy={creating}>Tạo tài khoản</Button></div>
        </form>
      </Card>
      <div className="card">
        <Async state={list}>{(rows) => (
          <Table rows={rows} empty={<Empty text="Chưa có tài khoản" icon="users" />} columns={[
            { key: 'username', label: 'Tên đăng nhập', render: (a) => <b data-admin={a.username}>{a.username}</b> },
            { key: 'full_name', label: 'Họ tên' },
            { key: 'role', label: 'Vai trò', render: (a) => <Tag tone={a.role === 'super' ? 'warn' : undefined}>{ROLE_NAME[a.role] || a.role}</Tag> },
            { key: 'status', label: 'Trạng thái', render: (a) => (!a.active ? <Tag tone="bad">Đã khóa</Tag> : a.must_change_password ? <Tag>Chờ đổi mật khẩu</Tag> : <Tag tone="ok">Đang dùng</Tag>) },
            { key: 'totp', label: '2FA', render: (a) => (a.totp_enabled ? 'Bật' : 'Chưa') },
            { key: 'sessions', label: 'Phiên đang mở', render: (a) => <span data-f="sessions">{a.sessions}</span> },
            { key: 'last_login', label: 'Đăng nhập gần nhất', render: (a) => (a.last_login ? date(a.last_login) : '') },
            {
              key: 'act', label: '', render: (a) => (a.id === admin.id ? <span className="muted">Tài khoản của bạn</span> : (
                <span className="inline">
                  <Button variant="ghost" data-act="role" onClick={() => act(a, 'role')}>{a.role === 'super' ? 'Đổi thành Quản lý' : 'Đổi thành Toàn quyền'}</Button>
                  <Button variant="ghost" data-act="active" onClick={() => act(a, 'active')}>{a.active ? 'Khóa' : 'Mở khóa'}</Button>
                  <Button variant="ghost" data-act="logout" disabled={!a.sessions} onClick={() => act(a, 'logout')}>Đăng xuất mọi thiết bị</Button>
                  <Button variant="ghost" data-act="reset" onClick={() => act(a, 'reset')}>Đặt lại mật khẩu</Button>
                </span>
              )),
            },
          ]} />
        )}</Async>
      </div>
    </>
  );
}
