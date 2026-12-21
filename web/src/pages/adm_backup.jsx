// Sao lưu (chủ phòng khám): bản sao lưu mã hóa AES-256-GCM, kiểm tra RPO, diễn tập phục hồi theo quý, cảnh báo.
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date } from '../lib/format.js';
import { Async, Button, Card, Stat, Stats, Table, Tag, Toolbar, toast } from '../ui/index.js';
import { joinStates } from './admin/common.jsx';

export default function AdmBackup() {
  const st = joinStates(useApi('/api/adm/backups'), useApi('/api/adm/backups/status'), useApi('/api/adm/backups/drills'), useApi('/api/adm/alerts?open=1'));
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
      {([rows, s, drills, alerts]) => (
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
          <Toolbar>
            <Button variant="pri" icon="database" data-a="backup" onClick={backup} busy={busy}>Sao lưu ngay</Button>
            <Button variant="ghost" icon="refresh" data-a="check" onClick={check} disabled={busy}>Kiểm tra RPO</Button>
          </Toolbar>
          <p className="muted">Bản sao lưu được mã hóa AES-256-GCM bằng khóa riêng trong biến môi trường CLINIC_BACKUP_KEY (64 ký tự hex, khác khóa dữ liệu, lưu tách khỏi máy chủ). Thiếu khóa thì hệ thống từ chối sao lưu và gửi cảnh báo. Tệp nằm trong thư mục backups/ cạnh CSDL; cần chép thêm ra ngoài site. Sao lưu hằng giờ cần lịch của hệ điều hành gọi API.</p>
          <p className="muted">Khôi phục (quản trị, dừng dịch vụ trước): <code>node scripts/restore-backup.js &lt;tệp.enc&gt; &lt;đầu-ra.db&gt; --sha256 &lt;mã băm&gt;</code>. Nút "Diễn tập" giải mã, mở thử và kiểm tra toàn vẹn rồi ghi vào báo cáo quý.</p>
          <Card title="Bản sao lưu" icon="database">
            <Table rowKey="filename" rows={rows} empty="Chưa có bản sao lưu" emptyIcon="database" columns={[
              { key: 'filename', label: 'Tệp' },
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
