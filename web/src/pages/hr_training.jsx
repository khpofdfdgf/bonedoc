// Đào tạo: khóa học, đăng ký, điểm danh (cộng tiết CME), khóa bắt buộc chưa hoàn thành. Mọi nhân viên xem và đăng ký; nhân sự/quản lý quản lý khóa.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { saveFile } from '../lib/download.js';
import { formData } from '../lib/form.js';
import { Async, Button, Card, Empty, Field, FormGrid, Modal, Select, Stat, Stats, Table, Tag, Toolbar } from '../ui/index.js';
import { useHrRoles } from './hr-people/common.jsx';

const KIND = { internal: 'Nội bộ', external: 'Bên ngoài', cme: 'CME y khoa', infection_control: 'Kiểm soát nhiễm khuẩn', fire_safety: 'PCCC', radiation_safety: 'An toàn bức xạ' };
const ATT = [['completed', 'Hoàn thành'], ['attended', 'Có mặt'], ['absent', 'Vắng'], ['failed', 'Không đạt']];

export default function HrTraining() {
  const { canEdit: isHr } = useHrRoles();
  const courses = useApi('/api/hr/courses');
  const meApi = useApi('/api/hr/me');
  const me = meApi.data?.employee;
  const mine = useApi(me ? `/api/hr/employees/${me.id}/training` : null);
  const overdue = useApi(isHr ? '/api/hr/training/overdue' : null);
  const [att, setAtt] = useState(null);   // khóa đang điểm danh
  const reload = () => { courses.reload(); mine.reload(); overdue.reload(); };

  const [addCourse, sc] = useAction((b) => api('/api/hr/courses', 'POST', b), { ok: 'Đã thêm khóa', after: reload });
  const [enroll] = useAction((id) => api(`/api/hr/courses/${id}/enroll`, 'POST', {}), { ok: 'Đã đăng ký', after: reload });
  const [remind, sr] = useAction(() => api('/api/hr/training/remind', 'POST', {}), { ok: 'Đã gửi nhắc', after: reload });
  const [cert] = useAction(async (id) => {
    const c = await api(`/api/hr/enrollments/${id}/certificate`);
    const bin = atob(c.data);
    saveFile(c.name, new Blob([Uint8Array.from(bin, (ch) => ch.charCodeAt(0))], { type: 'application/octet-stream' }));
  });

  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = formData(f);
    for (const k of ['hours', 'cme_hours', 'cost', 'bond_months']) b[k] = Number(b[k] || 0);
    b.mandatory_positions = String(b.mandatory_positions || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const k of ['start_date', 'end_date']) if (!b[k]) delete b[k];
    if (await addCourse(b)) f.reset();
  };

  return (
    <>
      {mine.data && (
        <Stats>
          <Stat label="Tiết CME tích lũy" value={mine.data.cme_total} />
          <Stat label="CME năm nay" value={mine.data.cme_year} />
        </Stats>
      )}
      <Card title="Khóa đào tạo" icon="clipboard-list">
        <Async state={courses}>
          {(rows) => <Table rows={rows} empty={<Empty text="Chưa có khóa đào tạo" icon="clipboard-list" />} columns={[
            { key: 'title', label: 'Khóa' }, { key: 'kind', label: 'Loại', render: (c) => KIND[c.kind] || c.kind },
            { key: 'time', label: 'Thời gian', render: (c) => `${c.start_date || ''}${c.end_date ? ' → ' + c.end_date : ''}` },
            { key: 'hours', label: 'Giờ', num: true }, { key: 'cme_hours', label: 'CME', num: true },
            { key: 'mandatory', label: 'Bắt buộc', render: (c) => (c.mandatory ? <Tag tone="warn">Bắt buộc</Tag> : null) },
            { key: 'enrolled', label: 'Đăng ký', num: true }, { key: 'completed', label: 'Hoàn thành', num: true },
            { key: 'act', label: '', render: (c) => (
              <span className="inline">
                {me && <Button variant="ghost" onClick={() => enroll(c.id)}>Đăng ký</Button>}
                {isHr && <Button variant="ghost" icon="check" onClick={() => setAtt(c)}>Điểm danh</Button>}
              </span>) }]} />}
        </Async>
        {isHr && (
          <form className="form-grid" onSubmit={submit}>
            <Field label="Tên khóa"><input name="title" required /></Field>
            <Field label="Loại"><Select name="kind" options={KIND} /></Field>
            <Field label="Số giờ"><input name="hours" type="number" step="0.5" defaultValue="0" /></Field>
            <Field label="Tiết CME"><input name="cme_hours" type="number" step="0.5" defaultValue="0" /></Field>
            <Field label="Chi phí (VND)"><input name="cost" type="number" defaultValue="0" /></Field>
            <Field label="Cam kết gắn bó (tháng)"><input name="bond_months" type="number" defaultValue="0" /></Field>
            <Field label="Bắt đầu"><input name="start_date" type="date" /></Field>
            <Field label="Kết thúc"><input name="end_date" type="date" /></Field>
            <Field label="Chức danh bắt buộc (cách nhau dấu phẩy; trống = tất cả)"><input name="mandatory_positions" /></Field>
            <Field label=""><span><input type="checkbox" name="mandatory" /> Khóa bắt buộc</span></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={sc}>Thêm khóa</Button></div>
          </form>
        )}
      </Card>
      {mine.data && (
        <Card title="Đào tạo của tôi">
          <Table rows={mine.data.enrollments} empty={<Empty text="Chưa đăng ký khóa nào" icon="clipboard-list" />} columns={[
            { key: 'title', label: 'Khóa' }, { key: 'status', label: 'Trạng thái' }, { key: 'score', label: 'Điểm', num: true },
            { key: 'cme_awarded', label: 'CME', num: true }, { key: 'completed_at', label: 'Hoàn thành' },
            { key: 'act', label: '', render: (x) => (x.cert_name ? <Button variant="ghost" onClick={() => cert(x.id)}>Chứng nhận</Button> : null) }]} />
        </Card>
      )}
      {!me && meApi.data && <Empty text="Tài khoản chưa liên kết hồ sơ nhân viên, chưa đăng ký khóa học được. Liên hệ bộ phận nhân sự." icon="user" />}
      {isHr && (
        <Card title="Chưa hoàn thành khóa bắt buộc" icon="alert-triangle">
          <Toolbar><Button variant="ghost" icon="bell" busy={sr} onClick={() => remind()}>Nhắc nhân viên</Button></Toolbar>
          <Async state={overdue}>
            {(rows) => <Table rows={rows} rowKey={(o, i) => `${o.course_id}-${o.employee_id}-${i}`} empty={<Empty text="Mọi người đã hoàn thành" icon="circle-check" />} columns={[
              { key: 'who', label: 'Nhân viên', render: (o) => `${o.full_name} (${o.code})` }, { key: 'position', label: 'Chức danh' },
              { key: 'course', label: 'Khóa' }, { key: 'end_date', label: 'Hạn' }]} />}
          </Async>
        </Card>
      )}
      {att && <Attendance course={att} onClose={() => setAtt(null)} onDone={() => { setAtt(null); reload(); }} />}
    </>
  );
}

function Attendance({ course, onClose, onDone }) {
  const list = useApi(`/api/hr/courses/${course.id}/enrollments`);
  const [save, busy] = useAction((results) => api(`/api/hr/courses/${course.id}/attendance`, 'POST', { results }), { ok: 'Đã cập nhật điểm danh và tiết CME', after: onDone });
  const submit = (e) => {
    e.preventDefault();
    const o = formData(e.currentTarget);
    save((list.data || []).map((x) => {
      const status = o['st_' + x.employee_id], score = o['sc_' + x.employee_id];
      return { employee_id: x.employee_id, status, score: status === 'completed' && score !== null ? score : undefined };
    }));
  };
  return (
    <Modal open size="wide" title={`Điểm danh: ${course.title}`} onClose={onClose}
      footer={<><Button onClick={onClose}>Hủy</Button><Button variant="pri" type="submit" form="tr-att" icon="check" busy={busy} disabled={!list.data?.length}>Lưu điểm danh</Button></>}>
      <Async state={list}>
        {(rows) => (rows.length ? (
          <form id="tr-att" onSubmit={submit}>
            <Table rows={rows} rowKey="employee_id" columns={[
              { key: 'full_name', label: 'Nhân viên', render: (x) => `${x.full_name} (${x.code})` },
              { key: 'st', label: 'Kết quả', render: (x) => <Select name={'st_' + x.employee_id} defaultValue={x.status === 'registered' ? 'completed' : x.status} options={ATT} aria-label={'Kết quả ' + x.full_name} /> },
              { key: 'sc', label: 'Điểm (0-100)', render: (x) => <input name={'sc_' + x.employee_id} type="number" min="0" max="100" defaultValue={x.score ?? ''} aria-label={'Điểm ' + x.full_name} /> }]} />
          </form>
        ) : <Empty text="Chưa có người đăng ký" icon="users" />)}
      </Async>
    </Modal>
  );
}
