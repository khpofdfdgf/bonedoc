// Chấm dứt hợp đồng và bàn giao dữ liệu: bắt đầu, theo dõi, xóa dữ liệu + hủy khóa, hủy chấm dứt.
import { api, ApiError } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { date } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, confirmBox, Field, FormGrid, Muted, Tag, toast } from '../../ui/index.js';

const ST = {
  requested: 'Đã yêu cầu, chờ chủ xuất dữ liệu', export_ready: 'Chủ đã xuất dữ liệu, chờ xác nhận đã nhận', confirmed: 'Chủ đã xác nhận đã nhận dữ liệu',
  deleted: 'Đã xóa dữ liệu và hủy khóa', cancelled: 'Đã hủy',
};

export default function Termination({ code, base, sub, refresh }) {
  const term = useApi(base + '/termination');
  const enc = encodeURIComponent(code);
  const [start, starting] = useAction(async (e) => {
    const body = formData(e.currentTarget);
    if (!(await confirmBox('Bắt đầu chấm dứt hợp đồng phòng khám này?', { danger: true, okText: 'Bắt đầu' }))) return false;
    await api(base + '/termination', 'POST', body);
    toast('Đã bắt đầu');
    return true;
  }, { after: (r) => { if (r) refresh(); } });
  const [cancel, cancelling] = useAction(() => api(base + '/termination/cancel', 'POST'), { ok: 'Đã hủy chấm dứt', after: refresh });
  const [execute, executing] = useAction(async () => {
    if (!(await confirmBox('Xóa vĩnh viễn dữ liệu phòng khám và hủy khóa mã hóa? Không thể hoàn tác.', { danger: true, okText: 'Xóa vĩnh viễn' }))) return false;
    try { await api(base + '/termination/execute', 'POST'); } catch (e) { if (e instanceof ApiError) return false; throw e; }   // API đã báo lý do chưa xóa được
    toast('Đã xóa');
    return true;
  }, { after: (r) => { if (r) refresh(); } });
  const [retain] = useAction((v) => api(`/api/platform/subscriptions/${enc}`, 'PUT', { retention_contract: v }), { ok: 'Đã lưu' });

  return (
    <div id="term">
      <Async state={term}>{(tm) => {
        if (!tm || ['deleted', 'cancelled'].includes(tm.status)) {
          return (
            <>
              {tm && <p className="muted">Lần trước: {ST[tm.status]}</p>}
              <form id="tmf" className="form-grid" onSubmit={(e) => { e.preventDefault(); start(e); }}>
                <Field label="Lý do chấm dứt"><input name="reason" required /></Field>
                <Field label="Cửa sổ xuất dữ liệu (ngày, tối thiểu 60)"><input name="window_days" type="number" min="60" defaultValue={90} /></Field>
                <div style={{ alignSelf: 'end' }}><Button variant="danger" type="submit" icon="x" busy={starting}>Bắt đầu chấm dứt</Button></div>
              </form>
              <Muted>Phòng khám chuyển sang chỉ đọc, chủ xuất và xác nhận đã nhận dữ liệu. Hết cửa sổ xuất, nền tảng mới xóa dữ liệu và hủy khóa; không tự xóa khi chủ chưa xác nhận hoặc có hợp đồng lưu trữ riêng.</Muted>
            </>
          );
        }
        return (
          <>
            <dl className="kv">
              <dt>Trạng thái</dt><dd><Tag tone="warn">{ST[tm.status] || tm.status}</Tag></dd>
              <dt>Yêu cầu</dt><dd>{tm.requested_date} ({tm.reason || ''})</dd>
              <dt>Hết cửa sổ xuất</dt><dd>{tm.window_end}</dd>
              <dt>Xác nhận của chủ</dt><dd>{tm.confirmed_at ? `${tm.confirmed_by} lúc ${date(tm.confirmed_at)}, phương án lưu bệnh án: ${tm.retention_plan}` : 'Chưa'}</dd>
              <dt>Bản kê xuất</dt><dd>{tm.manifest ? `${tm.manifest.total_rows} dòng, SHA-256 ${tm.manifest.sha256.slice(0, 16)}…` : 'Chưa'}</dd>
              <dt>Hợp đồng lưu trữ riêng</dt>
              <dd><label><input type="checkbox" id="ret" defaultChecked={!!sub.retention_contract} onChange={(e) => retain(e.target.checked)} /> Có (không xóa dữ liệu)</label></dd>
            </dl>
            <Button variant="danger" id="tmx" icon="trash" busy={executing} onClick={() => execute()}>Xóa dữ liệu và hủy khóa</Button>{' '}
            <Button variant="ghost" id="tmc" icon="x" busy={cancelling} onClick={() => cancel()}>Hủy chấm dứt</Button>
          </>
        );
      }}</Async>
    </div>
  );
}
