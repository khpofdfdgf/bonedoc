// Dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP): yêu cầu của chủ thể dữ liệu, sự cố vi phạm, hồ sơ quá hạn lưu trữ, DPIA/DPO/chuyển dữ liệu.
// Lễ tân/quản trị chỉ thấy tab yêu cầu; các tab còn lại dành cho vai trò manager như trang cũ.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { formData } from '../lib/form.js';
import { date } from '../lib/format.js';
import { downloadUrl } from '../lib/download.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Table, Tabs, Tag, confirmBox, promptBox, toast } from '../ui/index.js';

const TYPES = { view: 'Xem dữ liệu', export: 'Sao chép/xuất dữ liệu (JSON)', rectify: 'Chỉnh sửa', withdraw_consent: 'Rút đồng ý tiếp thị', delete: 'Xóa dữ liệu' };
const ST = { new: ['Mới', 'warn'], done: ['Hoàn thành', 'ok'], partial: ['Xử lý một phần', 'warn'], rejected: ['Từ chối', 'bad'] };

export default function AdmPrivacy() {
  const { hasRole } = useSession();
  const mgr = hasRole('manager');
  const [tab, setTab] = useState('requests');
  const tabs = [
    { key: 'requests', label: 'Yêu cầu của chủ thể dữ liệu' },
    { key: 'breaches', label: 'Sự cố vi phạm dữ liệu' },
    { key: 'retention', label: 'Hồ sơ quá hạn lưu trữ' },
    { key: 'compliance', label: 'DPIA, phụ trách, chuyển dữ liệu' },
  ].filter((t) => mgr || t.key === 'requests');
  return (
    <div data-page="adm_privacy">
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'requests' && <Requests mgr={mgr} />}
      {tab === 'breaches' && mgr && <Breaches />}
      {tab === 'compliance' && mgr && <Compliance />}
      {tab === 'retention' && mgr && <Retention />}
    </div>
  );
}

function Requests({ mgr }) {
  const st = useApi('/api/adm/privacy/requests');
  const [create, creating] = useAction(async (o) => api('/api/adm/privacy/requests', 'POST', o), { ok: 'Đã ghi nhận', after: st.reload });
  const [act] = useAction(async (fn) => fn(), { after: st.reload });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, o = formData(f);
    try { o.changes = o.changes ? JSON.parse(o.changes) : undefined; } catch { toast('JSON chỉnh sửa không hợp lệ', true); return; }
    if (await create(o)) f.reset();
  };
  const verify = async (d) => {
    const method = await promptBox('Cách xác minh danh tính chủ thể (ví dụ: xuất trình CCCD trực tiếp):', { required: true });
    if (!method) return;
    act(async () => { await api(`/api/adm/privacy/requests/${d.id}/verify-identity`, 'POST', { method }); toast('Đã ghi nhận xác minh'); });
  };
  const exportFull = async (d) => {
    const reason = await promptBox('Lý do xuất CCCD đầy đủ (ghi nhật ký, tối thiểu 10 ký tự):', { required: true });
    if (reason) downloadUrl(`/api/adm/privacy/requests/${d.id}/export?reason=${encodeURIComponent(reason)}`, `yeu-cau-${d.code}.json`);
  };
  const reject = async (d) => {
    const note = await promptBox('Lý do/căn cứ pháp lý từ chối:', { required: true, multiline: true });
    if (!note) return;
    act(async () => { const r = await api(`/api/adm/privacy/requests/${d.id}/process`, 'POST', { action: 'reject', note }); toast(r.result || 'Đã xử lý'); });
  };
  const run = async (d) => {
    if (!(await confirmBox('Thực hiện yêu cầu này?'))) return;
    act(async () => { const r = await api(`/api/adm/privacy/requests/${d.id}/process`, 'POST', { action: 'execute' }); toast(r.result || 'Đã xử lý'); });
  };
  return (
    <>
      <Card title="Ghi nhận yêu cầu">
        <form onSubmit={submit}>
          <FormGrid>
            <Field label="ID bệnh nhân"><input name="patient_id" type="number" required /></Field>
            <Field label="Loại"><Select name="type" options={TYPES} /></Field>
            <Field label="Nội dung"><input name="detail" /></Field>
            <Field label="Chỉnh sửa (JSON)"><input name="changes" placeholder='{"phone":"..."}' /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={creating}>Ghi nhận</Button></div>
          </FormGrid>
        </form>
        <p className="muted">Hạn xử lý mặc định 72 giờ. Hồ sơ bệnh án trong thời hạn lưu trữ luật định không thể xóa; hệ thống chỉ dừng xử lý tiếp thị.</p>
      </Card>
      <Card>
        <Async state={st}>
          {(rows) => (
            <Table rows={rows} empty="Chưa có yêu cầu nào" columns={[
              { key: 'code', label: 'Mã' },
              { key: 'patient_name', label: 'Bệnh nhân' },
              { key: 'type', label: 'Loại', render: (d) => TYPES[d.type] || d.type },
              { key: 'due_at', label: 'Hạn xử lý', render: (d) => <>{date(d.due_at)} {d.overdue && <Tag tone="bad">Quá hạn</Tag>}</> },
              { key: 'status', label: 'Trạng thái', render: (d) => <Tag tone={ST[d.status]?.[1]}>{ST[d.status]?.[0] || d.status}</Tag> },
              { key: 'result', label: 'Kết quả / căn cứ', render: (d) => <>{d.result}<div className="muted">{d.legal_basis}</div></> },
              { key: 'act', label: '', render: (d) => (
                <div className="toolbar">
                  {d.status === 'new' && !d.identity_verified_at && <Button onClick={() => verify(d)}>Xác minh danh tính</Button>}
                  {d.identity_verified_at && <Tag tone="ok">Đã xác minh</Tag>}
                  {mgr && d.status === 'new' && (
                    <>
                      <Button variant="pri" onClick={() => run(d)}>Thực hiện</Button>
                      <Button onClick={() => reject(d)}>Từ chối</Button>
                    </>
                  )}
                  {mgr && ['export', 'view'].includes(d.type) && d.status !== 'rejected' && d.identity_verified_at && (
                    <>
                      <a href={`/api/adm/privacy/requests/${d.id}/export`} download>Tải JSON (che CCCD)</a>
                      <Button onClick={() => exportFull(d)}>Tải kèm CCCD đầy đủ</Button>
                    </>
                  )}
                </div>
              ) },
            ]} />
          )}
        </Async>
      </Card>
    </>
  );
}

function Breaches() {
  const st = useApi('/api/adm/privacy/breaches');
  const [create, creating] = useAction(async (o) => api('/api/adm/privacy/breaches', 'POST', o), { ok: 'Đã ghi nhận', after: st.reload });
  const [mark] = useAction(async (id, field) => api('/api/adm/privacy/breaches/' + id, 'PUT', { [field]: new Date().toISOString() }), { after: st.reload });
  return (
    <>
      <Card title="Ghi nhận sự cố">
        <form onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; if (await create(formData(f))) f.reset(); }}>
          <FormGrid>
            <Field label="Mô tả"><input name="description" required style={{ minWidth: 280 }} /></Field>
            <Field label="Số người bị ảnh hưởng"><input name="affected_count" type="number" /></Field>
            <Field label="Loại dữ liệu"><input name="data_types" /></Field>
            <Field label="Mức độ"><Select name="severity" defaultValue="medium" options={[['low', 'Thấp'], ['medium', 'Trung bình'], ['high', 'Cao']]} /></Field>
            <Field label="Biện pháp"><input name="measures" /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={creating}>Ghi nhận</Button></div>
          </FormGrid>
        </form>
        <p className="muted">Hạn thông báo cơ quan có thẩm quyền tính từ lúc phát hiện (tham số breach_notify_hours).</p>
      </Card>
      <Card>
        <Async state={st}>
          {(rows) => (
            <Table rows={rows} empty="Chưa có sự cố nào" columns={[
              { key: 'code', label: 'Mã' },
              { key: 'detected_at', label: 'Phát hiện', render: (b) => date(b.detected_at) },
              { key: 'notify_due_at', label: 'Hạn thông báo', render: (b) => <>{date(b.notify_due_at)} {b.overdue && <Tag tone="bad">Quá hạn</Tag>}</> },
              { key: 'description', label: 'Mô tả' },
              { key: 'affected_count', label: 'Ảnh hưởng' },
              { key: 'auth', label: 'Đã báo cơ quan', render: (b) => (b.notified_authority_at ? date(b.notified_authority_at) : <Tag tone="warn">Chưa</Tag>) },
              { key: 'act', label: '', render: (b) => (
                <div className="toolbar">
                  <a href={`/api/adm/privacy/breaches/${b.id}/report`} download>Xuất mẫu báo cáo</a>
                  {!b.notified_authority_at && <Button onClick={() => mark(b.id, 'notified_authority_at')}>Đã báo cơ quan</Button>}
                  {!b.notified_subjects_at && <Button onClick={() => mark(b.id, 'notified_subjects_at')}>Đã báo chủ thể</Button>}
                </div>
              ) },
            ]} />
          )}
        </Async>
      </Card>
    </>
  );
}

function Compliance() {
  const { hasRole } = useSession();
  const admin = hasRole('admin');
  const dpo = useApi('/api/adm/privacy/dpo');
  const dpia = useApi('/api/adm/privacy/dpia');
  const tr = useApi('/api/adm/privacy/transfers');
  const [setDpo, dpoBusy] = useAction(async (o) => api('/api/adm/privacy/dpo', 'PUT', o), { ok: 'Đã chỉ định', after: dpo.reload });
  const [addDpia, dpiaBusy] = useAction(async (o) => api('/api/adm/privacy/dpia', 'POST', o), { after: dpia.reload });
  const [doneDpia] = useAction(async (id) => api('/api/adm/privacy/dpia/' + id, 'PUT', { status: 'completed' }), { after: dpia.reload });
  const [addTr, trBusy] = useAction(async (o) => api('/api/adm/privacy/transfers', 'POST', { ...o, dpia_id: o.dpia_id ? Number(o.dpia_id) : null }), { after: tr.reload });
  const [decide] = useAction(async (id, decision) => {
    const note = await promptBox('Căn cứ quyết định:', { required: true });
    if (note) await api(`/api/adm/privacy/transfers/${id}/decision`, 'POST', { decision, note });
  }, { after: tr.reload });
  const resetting = (fn) => async (e) => { e.preventDefault(); const f = e.currentTarget; if (await fn(formData(f))) f.reset(); };
  return (
    <>
      <Card title="Người phụ trách bảo vệ dữ liệu cá nhân">
        <Async state={dpo}>
          {(d) => (
            <p>{d.current ? `${d.current.full_name} ${d.current.title ?? ''} - ${d.current.email ?? ''} ${d.current.phone ?? ''}` : <Tag tone="bad">Chưa chỉ định</Tag>}</p>
          )}
        </Async>
        {admin && (
          <form onSubmit={resetting(setDpo)}>
            <FormGrid>
              <Field label="Họ tên"><input name="full_name" required /></Field>
              <Field label="Chức danh"><input name="title" /></Field>
              <Field label="Email"><input name="email" /></Field>
              <Field label="Điện thoại"><input name="phone" /></Field>
              <div><Button variant="pri" type="submit" icon="plus" busy={dpoBusy}>Chỉ định</Button></div>
            </FormGrid>
          </form>
        )}
      </Card>
      <Card title="Hồ sơ đánh giá tác động (DPIA)">
        <form onSubmit={resetting(addDpia)}>
          <FormGrid>
            <Field label="Tiêu đề"><input name="title" required /></Field>
            <Field label="Rủi ro"><input name="risks" /></Field>
            <Field label="Biện pháp"><input name="measures" /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={dpiaBusy}>Tạo hồ sơ</Button></div>
          </FormGrid>
        </form>
        <Async state={dpia}>
          {(rows) => (
            <Table rows={rows} empty="Chưa có" columns={[
              { key: 'code', label: 'Mã' }, { key: 'title', label: 'Tiêu đề' }, { key: 'status', label: 'Trạng thái' },
              { key: 'next', label: 'Xem xét lại', render: (x) => <>{x.next_review_at ? date(x.next_review_at) : ''} {x.review_overdue && <Tag tone="bad">Quá hạn</Tag>}</> },
              { key: 'act', label: '', render: (x) => (x.status === 'draft' ? <Button onClick={() => doneDpia(x.id)}>Hoàn tất</Button> : null) },
            ]} />
          )}
        </Async>
      </Card>
      <Card title="Lưu trữ / chuyển dữ liệu ra nước ngoài, đám mây">
        <form onSubmit={resetting(addTr)}>
          <FormGrid>
            <Field label="Nơi lưu/đích"><input name="destination" required /></Field>
            <Field label="Quốc gia"><input name="country" required /></Field>
            <Field label="Loại"><Select name="storage_type" options={[['cloud', 'Đám mây'], ['transfer', 'Chuyển dữ liệu'], ['backup', 'Sao lưu']]} /></Field>
            <label className="inline"><input type="checkbox" name="encrypted_at_rest" style={{ width: 'auto' }} /> Mã hóa khi lưu</label>
            <label className="inline"><input type="checkbox" name="encrypted_in_transit" style={{ width: 'auto' }} /> Mã hóa khi truyền</label>
            <Field label="ID DPIA"><input name="dpia_id" type="number" /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={trBusy}>Ghi nhận</Button></div>
          </FormGrid>
        </form>
        <Async state={tr}>
          {(rows) => (
            <Table rows={rows} empty="Chưa có" columns={[
              { key: 'destination', label: 'Đích' },
              { key: 'country', label: 'Quốc gia', render: (x) => <>{x.country} {x.abroad && <Tag tone="warn">Ngoài nước</Tag>}</> },
              { key: 'status', label: 'Trạng thái' },
              { key: 'warnings', label: 'Cảnh báo', render: (x) => x.warnings.map((w) => <div key={w} className="muted">{w}</div>) },
              { key: 'act', label: '', render: (x) => (admin && x.status === 'pending' ? (
                <div className="toolbar">
                  <Button onClick={() => decide(x.id, 'approved')}>Duyệt</Button>
                  <Button onClick={() => decide(x.id, 'rejected')}>Từ chối</Button>
                </div>
              ) : null) },
            ]} />
          )}
        </Async>
      </Card>
    </>
  );
}

function Retention() {
  const st = useApi('/api/adm/privacy/retention');
  return (
    <Async state={st}>
      {(r) => (
        <Card>
          <p className="warn">{r.note}</p>
          <h3>Bệnh án ngoại trú quá {r.outpatient_years} năm (lần khám cuối trước {r.cutoff})</h3>
          <Table rows={r.medical_records} rowKey="code" empty={<p className="muted">Không có</p>} columns={[
            { key: 'code', label: 'Mã' }, { key: 'full_name', label: 'Họ tên' }, { key: 'last_visit', label: 'Lần khám cuối', render: (x) => date(x.last_visit) },
          ]} />
          <h3>Đơn thuốc gây nghiện/hướng thần quá {r.narcotic_years} năm</h3>
          <Table rows={r.narcotic_prescriptions} rowKey="code" empty={<p className="muted">Không có</p>} columns={[
            { key: 'code', label: 'Mã đơn' }, { key: 'rx_type', label: 'Loại' }, { key: 'issued_at', label: 'Ngày kê', render: (x) => date(x.issued_at) },
          ]} />
        </Card>
      )}
    </Async>
  );
}
