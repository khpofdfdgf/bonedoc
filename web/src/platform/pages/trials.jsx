// Đăng ký dùng thử từ trang web phần mềm (/phan-mem/dung-thu): xem, đổi trạng thái + ghi chú, tạo phòng khám dùng thử, xóa.
// Đăng ký không thành khách tự bị xóa sau số ngày lưu (tham số pháp lý). Xem docs/modules/marketing.md.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Muted, Select, Table, Tag, Toolbar, confirmBox, promptBox, toast } from '../../ui/index.js';
import { go } from '../ctx.js';

const TONE = { new: 'warn', contacted: undefined, created: 'ok', rejected: 'bad' };

export default function Trials() {
  const [status, setStatus] = useState('');
  const list = useApi('/api/platform/trials' + (status ? `?status=${status}` : ''));
  const [created, setCreated] = useState(null);
  // mật khẩu tạm của chủ phòng khám mới: tự ẩn sau 5 phút nếu quên bấm Đóng
  useEffect(() => { if (!created) return undefined; const t = setTimeout(() => setCreated(null), 5 * 60e3); return () => clearTimeout(t); }, [created]);

  const [update, busyU] = useAction((id, body) => api('/api/platform/trials/' + id, 'PUT', body), { ok: 'Đã cập nhật', after: () => list.reload() });
  const [remove] = useAction((id) => api('/api/platform/trials/' + id, 'DELETE'), { ok: 'Đã xóa đăng ký', after: () => list.reload() });
  const [purge, busyP] = useAction(() => api('/api/platform/trials/purge', 'POST'), { ok: (r) => `Đã xóa ${r.deleted} đăng ký quá hạn`, after: () => list.reload() });
  const [makeTenant] = useAction(async (t) => {
    const code = await promptBox(`Mã phòng khám dùng thử cho "${t.clinic_name}" (3-12 ký tự, chữ in hoa không dấu hoặc số)`, { title: 'Tạo phòng khám dùng thử', required: true, pattern: '^[A-Za-z0-9]{3,12}$', patternMessage: '3-12 ký tự: chữ không dấu hoặc số', okText: 'Tạo', maxLength: 12 });
    if (code == null) return null;
    const r = await api(`/api/platform/trials/${t.id}/create-tenant`, 'POST', { code: code.toUpperCase() });
    setCreated(r); toast('Đã tạo phòng khám dùng thử');
    return r;
  }, { after: () => list.reload() });

  async function note(t) {
    const v = await promptBox('Ghi chú cho đăng ký này (ví dụ: đã gọi lúc nào, hẹn gì)', { title: 'Ghi chú', multiline: true, value: t.note || '', maxLength: 1000 });
    if (v != null) update(t.id, { note: v });
  }
  async function del(t) {
    if (await confirmBox(`Xóa đăng ký của "${t.clinic_name}"? Không khôi phục được.`, { danger: true, okText: 'Xóa' })) remove(t.id);
  }

  const cols = [
    { key: 'created_at', label: 'Ngày gửi', render: (t) => date(t.created_at) },
    { key: 'clinic_name', label: 'Phòng khám', render: (t) => <><b>{t.clinic_name}</b><br /><span className="muted">{t.province} · {t.branches} cơ sở</span></> },
    { key: 'contact', label: 'Người liên hệ', render: (t) => <>{t.full_name}<br /><a href={'tel:' + t.phone}>{t.phone}</a><br />{t.phone && <><Tag tone={t.phone_verified ? 'ok' : undefined}>{t.phone_verified ? 'SĐT đã xác minh' : 'SĐT chưa xác minh'}</Tag><br /></>}<a href={'mailto:' + t.email}>{t.email}</a></> },
    { key: 'message', label: 'Lời nhắn', className: 'pre', render: (t) => t.message || '' },
    { key: 'status', label: 'Trạng thái', render: (t) => <><Tag tone={TONE[t.status]}>{t.status_label}</Tag>{t.tenant_code && <> <a href={'#tenant/' + t.tenant_code} onClick={(e) => { e.preventDefault(); go('tenant', t.tenant_code); }}>{t.tenant_code}</a></>}
      {t.expires_at && <><br /><span className="muted">Tự xóa {t.expires_at.slice(0, 10)}</span></>}</> },
    { key: 'note', label: 'Ghi chú', className: 'pre', render: (t) => t.note || '' },
    { key: 'act', label: '', render: (t) => (
      <div className="row-actions" data-id={t.id}>
        {t.status !== 'created' && (
          <>
            {t.status === 'new' && <Button data-act="contacted" disabled={busyU} onClick={() => update(t.id, { status: 'contacted' })}>Đã liên hệ</Button>}
            <Button variant="pri" data-act="create" onClick={() => makeTenant(t)}>Tạo phòng khám</Button>
            {t.status !== 'rejected' && <Button data-act="reject" disabled={busyU} onClick={() => update(t.id, { status: 'rejected' })}>Từ chối</Button>}
          </>
        )}
        <Button variant="ghost" data-act="note" onClick={() => note(t)}>Ghi chú</Button>
        <Button variant="ghost" data-act="delete" icon="trash" iconOnly title="Xóa đăng ký" aria-label="Xóa đăng ký" onClick={() => del(t)} />
      </div>) },
  ];

  return (
    <>
      <Muted>Người dùng gửi biểu mẫu ở /phan-mem/dung-thu. SĐT, email, họ tên được mã hóa khi lưu. Đăng ký không thành khách tự xóa sau thời hạn lưu.</Muted>
      <Toolbar>
        <label>Trạng thái{' '}
          <Select id="tr-status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Tất cả"
            options={[['new', 'Mới'], ['contacted', 'Đã liên hệ'], ['created', 'Đã tạo phòng khám'], ['rejected', 'Từ chối']]} />
        </label>
        <span className="grow" />
        <Button variant="ghost" icon="trash" id="tr-purge" busy={busyP} onClick={() => purge()}>Xóa đăng ký quá hạn</Button>
      </Toolbar>
      {created && (
        <Card title={`Đã tạo phòng khám ${created.code}`} icon="circle-check">
          <div className="secret-box">
            Tài khoản chủ: <b>{created.owner.username}</b><br />Mật khẩu tạm: <code>{created.owner.temp_password}</code><br />
            <span className="muted">Mật khẩu chỉ hiện một lần và tự ẩn sau 5 phút. Chuyển cho chủ phòng khám qua kênh an toàn; hệ thống không lưu bản rõ.</span>
          </div>
          <Button variant="ghost" icon="x" id="tr-close" onClick={() => setCreated(null)}>Đóng</Button>
        </Card>
      )}
      <div className="card" id="trials-list">
        <Async state={list}>{(d) => (
          <>
            <Muted>Thời hạn lưu đăng ký không thành khách: {d.retention_days} ngày. Mới: {d.counts.new} · Đã liên hệ: {d.counts.contacted} · Đã tạo: {d.counts.created} · Từ chối: {d.counts.rejected}</Muted>
            <Table rows={d.items} rowKey="id" columns={cols} empty={<Empty text="Chưa có đăng ký dùng thử" icon="inbox" />} />
          </>
        )}</Async>
      </div>
    </>
  );
}
