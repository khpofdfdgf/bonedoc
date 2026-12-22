// Sao lưu (chủ phòng khám): lịch sao lưu tự động, bản sao lưu mã hóa AES-256-GCM, kiểm tra RPO, diễn tập phục hồi theo quý, cảnh báo.
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date } from '../lib/format.js';
import { useState } from 'react';
import { Async, Button, Card, Field, FormGrid, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../ui/index.js';
import { joinStates } from './admin/common.jsx';

export default function AdmBackup() {
  const st = joinStates(useApi('/api/adm/backups'), useApi('/api/adm/backups/status'), useApi('/api/adm/backups/drills'), useApi('/api/adm/alerts?open=1'), useApi('/api/adm/backups/schedule'));
  const [run, busy] = useAction(async (fn) => fn(), { after: st.reload });
  const backup = () => run(async () => { await api('/api/adm/backups', 'POST'); toast('Đã sao lưu (mã hóa)'); });
  const check = () => run(async () => { const r = await api('/api/adm/backups/check', 'POST'); toast(r.rpo_ok ? 'RPO đạt' : 'RPO chưa đạt: đã tạo cảnh báo', !r.rpo_ok); });
  const verify = (r) => run(async () => {
    const v = await api(`/api/adm/backups/${r.id}/verify`, 'POST');
    toast(v.ok ? 'Bản sao lưu hợp lệ, giải mã được' : 'Bản sao lưu LỖI (băm hoặc giải mã không đạt)', !v.ok);
  });
  const drill = (r) => run(async () => {
    const v = await api(`/api/adm/backups/${r.id}/drill`, 'POST');
    toast(v.ok ? `Diễn tập đạt (${v.elapsed_ms} ms)` : 'Diễn tập THẤT BẠI: ' + (v.note || ''), !v.ok);
  });
  const ack = (a) => run(async () => { await api(`/api/adm/alerts/${a.id}/ack`, 'POST'); });

  return (
    <Async state={st}>
      {([rows, s, drills, alerts, sch]) => (
        <>
          <Stats>
            <Stat label="Bản sao lưu gần nhất" value={<span style={{ fontSize: 16 }}>{s.last_backup_at || 'chưa có'}</span>} />
            <Stat label={`RPO (mục tiêu ${s.rpo_target_hours} giờ)`} value={s.rpo_ok ? <Tag tone="ok">Đạt</Tag> : <Tag tone="bad">Chưa đạt</Tag>} />
            <Stat label={`Diễn tập phục hồi ${s.quarter} (RTO ${s.rto_target_hours} giờ)`} value={s.drill_done ? <Tag tone="ok">Đã làm</Tag> : <Tag tone="warn">Chưa làm</Tag>} />
            <Stat label="Cảnh báo chưa xử lý" value={s.open_alerts} />
          </Stats>
          {alerts.length > 0 && (
            <Card title="Cảnh báo" icon="bell">
              <Table rows={alerts} columns={[
                { key: 'created_at', label: 'Thời gian', render: (a) => date(a.created_at) },
                { key: 'kind', label: 'Loại', render: (a) => <Tag tone="bad">{a.kind}</Tag> },
                { key: 'message', label: 'Nội dung' },
                { key: 'channels', label: 'Gửi tới (mô phỏng)', className: 'muted' },
                { key: 'act', label: '', render: (a) => <Button variant="ghost" icon="check" data-a="ack" onClick={() => ack(a)} disabled={busy}>Đã xử lý</Button> },
              ]} />
            </Card>
          )}
          <ScheduleCard key={sch.updated_at || 'new'} sch={sch} reload={st.reload} />
          <Toolbar>
            <Button variant="pri" icon="database" data-a="backup" onClick={backup} busy={busy}>Sao lưu ngay</Button>
            <Button variant="ghost" icon="refresh" data-a="check" onClick={check} disabled={busy}>Kiểm tra RPO</Button>
          </Toolbar>
          <p className="muted">Bản sao lưu được mã hóa AES-256-GCM bằng khóa riêng trong biến môi trường CLINIC_BACKUP_KEY (64 ký tự hex, khác khóa dữ liệu, lưu tách khỏi máy chủ). Thiếu khóa thì hệ thống từ chối sao lưu và gửi cảnh báo. Tệp nằm trong thư mục backups/ cạnh CSDL; cần chép thêm ra ngoài site. Sao lưu theo lịch do chính phần mềm chạy, không cần Task Scheduler; máy chủ phải đang bật.</p>
          <p className="muted">Khôi phục (quản trị, dừng dịch vụ trước): <code>node scripts/restore-backup.js &lt;tệp.enc&gt; &lt;đầu-ra.db&gt; --sha256 &lt;mã băm&gt;</code>. Nút "Diễn tập" giải mã, mở thử và kiểm tra toàn vẹn rồi ghi vào báo cáo quý.</p>
          <Card title="Bản sao lưu" icon="database">
            <Table rowKey="filename" rows={rows} empty="Chưa có bản sao lưu" emptyIcon="database" columns={[
              { key: 'filename', label: 'Tệp', render: (r) => <>{r.filename}{sch.auto_files.includes(r.filename) && <> <Tag>Tự động</Tag></>}</> },
              { key: 'encrypted', label: 'Mã hóa', render: (r) => (r.encrypted ? <Tag tone="ok">AES-256-GCM</Tag> : <Tag tone="bad">Không mã hóa</Tag>) },
              { key: 'kb', label: 'KB', num: true, render: (r) => Math.round(r.size_bytes / 1024) },
              { key: 'modified_at', label: 'Thời điểm', render: (r) => date(r.modified_at) },
              { key: 'sha256', label: 'SHA-256', render: (r) => <code>{(r.sha256 || '').slice(0, 16)}{r.sha256 ? '…' : ''}</code> },
              { key: 'verified_at', label: 'Đã kiểm tra', render: (r) => (r.verified_at ? date(r.verified_at) : <Tag tone="warn">Chưa</Tag>) },
              { key: 'act', label: '', render: (r) => (r.encrypted && r.id ? (
                <>
                  <Button variant="ghost" icon="check" data-a="verify" onClick={() => verify(r)} disabled={busy}>Kiểm tra</Button>{' '}
                  <Button variant="ghost" icon="refresh" data-a="drill" onClick={() => drill(r)} disabled={busy}>Diễn tập phục hồi</Button>
                </>
              ) : null) },
            ]} />
          </Card>
          <Card title="Báo cáo diễn tập phục hồi" icon="clipboard-list">
            <Table rows={drills} empty="Chưa có lần diễn tập nào" emptyIcon="clipboard-list" columns={[
              { key: 'performed_at', label: 'Thời điểm', render: (d) => date(d.performed_at) },
              { key: 'quarter', label: 'Quý' },
              { key: 'filename', label: 'Bản sao' },
              { key: 'ok', label: 'Kết quả', render: (d) => (d.ok ? <Tag tone="ok">Đạt</Tag> : <Tag tone="bad">Lỗi</Tag>) },
              { key: 'elapsed_ms', label: 'Thời gian (ms)', num: true },
              { key: 'patients', label: 'Bệnh nhân', num: true },
              { key: 'note', label: 'Ghi chú' },
            ]} />
          </Card>
        </>
      )}
    </Async>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => [String(h), `${String(h).padStart(2, '0')}:00`]);

// Lịch sao lưu tự động (chỉ chủ phòng khám đổi). Mặc định tắt.
function ScheduleCard({ sch, reload }) {
  const [f, setF] = useState({ enabled: sch.enabled, mode: sch.mode, hour: String(sch.hour), keep_n: String(sch.keep_n) });
  const [save, saving] = useAction(async () => api('/api/adm/backups/schedule', 'PUT', { enabled: f.enabled, mode: f.mode, hour: Number(f.hour), keep_n: Number(f.keep_n) }), { ok: 'Đã lưu lịch sao lưu', after: reload });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Card title="Lịch sao lưu tự động" icon="calendar-clock" data-card="schedule">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="inline"><input type="checkbox" style={{ width: 'auto' }} name="enabled" checked={f.enabled} onChange={set('enabled')} /> Bật sao lưu tự động</label>
        <FormGrid style={{ marginTop: 8 }}>
          <Field label="Chu kỳ"><Select name="mode" value={f.mode} onChange={set('mode')} options={[['daily', 'Mỗi ngày'], ['hourly', 'Mỗi giờ']]} /></Field>
          {f.mode === 'daily' && <Field label="Giờ sao lưu mỗi ngày"><Select name="hour" value={f.hour} onChange={set('hour')} options={HOURS} /></Field>}
          <Field label="Số bản tự động giữ lại" hint="Bản cũ hơn bị xóa. Bản sao lưu tay không bị xóa."><input name="keep_n" type="number" min="1" max="90" value={f.keep_n} onChange={set('keep_n')} /></Field>
        </FormGrid>
        <Toolbar><Button type="submit" variant="pri" icon="check" data-a="save-schedule" busy={saving}>Lưu lịch</Button></Toolbar>
      </form>
      <p className="muted">
        Lần chạy gần nhất: {sch.last_run_at ? date(sch.last_run_at) : 'chưa có'}.{' '}
        {sch.last_error ? <Tag tone="bad">Lỗi: {sch.last_error}</Tag> : sch.last_ok_at ? <Tag tone="ok">Thành công</Tag> : null}
      </p>
      {!sch.key_configured && <p><Tag tone="bad">Chưa có khóa sao lưu</Tag> <span className="muted">Đặt biến môi trường CLINIC_BACKUP_KEY trước khi bật lịch.</span></p>}
      {!sch.owner_email && <p><Tag tone="warn">Chưa có email của chủ phòng khám</Tag> <span className="muted">Cảnh báo chỉ hiện trong phần mềm, chưa gửi email.</span></p>}
      {sch.owner_email && !sch.email_gate && <p><Tag tone="warn">Chưa bật cổng email</Tag> <span className="muted">Cảnh báo chỉ hiện trong phần mềm.</span></p>}
      <p className="muted">{sch.note}</p>
    </Card>
  );
}