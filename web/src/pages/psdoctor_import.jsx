// Nhập PsDoctor3: tải .bak theo phần, xem trước rồi xác nhận import.
// Chỉ chủ phòng khám/quản trị. Tên tệp chỉ để hiển thị; server không dùng nó làm đường dẫn.
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi, useInterval } from '../lib/hooks.js';
import { Async, Button, Card, Field, Stat, Stats, Table, Tag, Toolbar, toast } from '../ui/index.js';

const STATUS = {
  uploading: ['Đang tải lên', 'warn'], uploaded: ['Đã tải lên', 'warn'], restoring: ['Đang khôi phục/đọc dữ liệu', 'warn'],
  preview_ready: ['Chờ xác nhận', 'warn'], importing: ['Đang sao lưu và import', 'warn'],
  done: ['Hoàn tất', 'ok'], failed: ['Lỗi', 'bad'], rejected: ['Tệp bị từ chối', 'bad'],
};
const b64 = (buf) => {
  let s = '';
  const a = new Uint8Array(buf);
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};
const statusTag = (s) => { const [label, tone] = STATUS[s] || [s, 'warn']; return <Tag tone={tone}>{label}</Tag>; };
const num = (v) => (v == null ? '—' : Number(v).toLocaleString('vi-VN'));

export default function PsdoctorImport() {
  const jobs = useApi('/api/psdoctor-import/jobs');
  const [activeId, setActiveId] = useState(null);
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const detail = useApi(activeId ? `/api/psdoctor-import/jobs/${activeId}` : null);
  const current = detail.data;

  useEffect(() => {
    if (!activeId && jobs.data?.length) setActiveId(jobs.data[0].id);
  }, [activeId, jobs.data]);
  useEffect(() => { setConfirm(false); }, [activeId]);
  useInterval(() => {
    detail.reload();
    if (current?.status === 'done' || current?.status === 'failed') jobs.reload();
  }, current && ['restoring', 'importing'].includes(current.status) ? 1500 : null);
  useEffect(() => {
    if (current && ['preview_ready', 'done', 'failed', 'rejected'].includes(current.status)) jobs.reload();
  }, [current?.status]);

  const [upload, busy] = useAction(async () => {
    if (!file) return null;
    if (!/\.bak$/i.test(file.name)) throw new Error('Chỉ nhận tệp .bak');
    setProgress(1);
    const init = await api('/api/psdoctor-import/jobs', 'POST', { name: file.name, size: file.size });
    setActiveId(init.id);
    for (let n = 0; n < init.parts; n++) {
      const part = file.slice(n * init.part_size, Math.min(file.size, (n + 1) * init.part_size));
      const data = b64(await part.arrayBuffer());
      await api(`/api/psdoctor-import/jobs/${init.id}/parts/${n}`, 'PUT', { data });
      setProgress(Math.round((n + 1) / init.parts * 100));
    }
    await api(`/api/psdoctor-import/jobs/${init.id}/complete`, 'POST', {});
    await api(`/api/psdoctor-import/jobs/${init.id}/prepare`, 'POST', {});
    setProgress(0);
    detail.reload(); jobs.reload();
    return init;
  }, { ok: 'Đã tải lên và bắt đầu khôi phục/xem trước' });

  const [doConfirm, confirming] = useAction(async () => {
    if (!current) return null;
    await api(`/api/psdoctor-import/jobs/${current.id}/confirm`, 'POST', { confirm: true });
    setConfirm(false);
    detail.reload();
    return true;
  }, { ok: 'Đã xác nhận. Hệ thống đang sao lưu rồi import.' });

  const p = current?.preview;
  const err = current?.error;
  return (
    <div data-page="psdoctor_import">
      <Card title="Tải bản sao lưu PsDoctor (.bak)" icon="upload">
        <p className="muted">
          Tối đa 256 MB. Tệp được lưu trong thư mục riêng của phòng khám, không dùng tên tệp làm đường dẫn.
          Sau khi tải, hệ thống restore vào CSDL staging tên duy nhất và chỉ đọc để xem trước.
        </p>
        <Toolbar>
          <Field label="Tệp .bak"><input type="file" accept=".bak,application/octet-stream" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
          <Button variant="pri" icon="upload" disabled={!file || busy} busy={busy} onClick={() => upload()}>Tải lên và xem trước</Button>
        </Toolbar>
        {busy && <p className="muted" role="status">Đang tải phần: {progress}%</p>}
      </Card>

      <Card title="Các job gần đây" icon="database">
        <Async state={jobs}>
          {(rows) => (
            <Table rows={rows} empty="Chưa có job" columns={[
              { key: 'id', label: 'Job', num: true },
              { key: 'name', label: 'Tệp' },
              { key: 'size_bytes', label: 'Byte', num: true, render: (r) => num(r.size_bytes) },
              { key: 'status', label: 'Trạng thái', render: (r) => statusTag(r.status) },
              { key: 'created_at', label: 'Tạo lúc' },
              { key: 'act', label: '', render: (r) => <Button variant="ghost" onClick={() => setActiveId(r.id)}>Xem</Button> },
            ]} />
          )}
        </Async>
      </Card>

      {current && (
        <Card title={`Job #${current.id} — ${current.name}`} icon="clipboard-list">
          <p>Trạng thái: {statusTag(current.status)} <span className="muted"> {current.stage} · {current.progress}%</span></p>
          {current.sha256 && <p className="muted">SHA-256: <code>{current.sha256}</code></p>}
          {err && <p className="card warn" role="alert">{err}</p>}
          {current.status === 'restoring' && <p className="muted" role="status">Đang restore SQL Server và xuất dữ liệu xem trước. Không ghi vào CSDL đích.</p>}
          {current.status === 'importing' && <p className="muted" role="status">Đang sao lưu CSDL đích, rồi thêm dữ liệu qua openDb/crypto. Không thay thế clinic.db.</p>}

          {p && (
            <>
              <Stats>
                <Stat label="Bảng nguồn" value={num(p.source_tables)} />
                <Stat label="Bệnh nhân dự kiến" value={num(p.imported_estimate.patients)} />
                <Stat label="Lượt khám dự kiến" value={num(p.imported_estimate.visits)} />
                <Stat label="Hóa đơn dự kiến" value={num(p.imported_estimate.fin_invoices)} />
                <Stat label="Lỗi/bỏ qua" value={num(p.errors.total)} tone={p.errors.total ? 'warn' : undefined} />
              </Stats>
              <p className="muted">{p.note}</p>
              <p className="muted">Bảng đích hiện có: {num(p.target_counts.patients)} bệnh nhân, {num(p.target_counts.visits)} lượt khám, {num(p.target_counts.fin_invoices)} hóa đơn.</p>
              <Table rows={Object.entries(p.imported_estimate).map(([k, v]) => ({ k, v }))} rowKey="k" columns={[
                { key: 'k', label: 'Dữ liệu sẽ thêm' }, { key: 'v', label: 'Số dòng', num: true, render: (r) => num(r.v) },
              ]} />
              {p.errors.sample.length > 0 && (
                <Card title={`Lỗi/bỏ qua (${num(p.errors.total)})`} icon="alert-triangle">
                  <Table rows={p.errors.sample} rowKey={(r, i) => i} columns={[
                    { key: 'source_table', label: 'Bảng nguồn' },
                    { key: 'source_pk', label: 'Dòng' },
                    { key: 'source_code', label: 'Mã nguồn' },
                    { key: 'reason', label: 'Lý do' },
                  ]} />
                  {p.errors.total > p.errors.sample.length && <p className="muted">Chỉ hiện {p.errors.sample.length} dòng đầu.</p>}
                </Card>
              )}
              {current.status === 'preview_ready' && (
                <div className="card warn">
                  <p><b>Xác nhận import.</b> Hệ thống sẽ sao lưu CSDL đích trước, rồi chỉ thêm dữ liệu. Không ghi đè hoặc xóa dữ liệu hiện có.</p>
                  <label className="inline"><input type="checkbox" style={{ width: 'auto' }} checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Tôi đã kiểm tra số liệu và lỗi.</label>
                  <Toolbar><Button variant="danger" icon="database" disabled={!confirm || confirming} busy={confirming} onClick={() => doConfirm()}>Sao lưu và import</Button></Toolbar>
                </div>
              )}
            </>
          )}

          {current.result && (
            <Card title="Kết quả import" icon="check">
              <Stats>
                <Stat label="Bệnh nhân" value={num(current.result.imported?.patients)} />
                <Stat label="Lượt khám" value={num(current.result.imported?.visits)} />
                <Stat label="Hóa đơn" value={num(current.result.imported?.fin_invoices)} />
                <Stat label="Bảng raw" value={num(current.result.raw_tables)} />
                <Stat label="Lỗi/bỏ qua" value={num(current.result.errors)} />
              </Stats>
              <p className="muted">Bản sao lưu trước import: <code>{current.backup_file}</code></p>
              <p className="muted">SHA-256: <code>{current.backup_sha256}</code></p>
            </Card>
          )}
        </Card>
      )}
    </div>
  );
}