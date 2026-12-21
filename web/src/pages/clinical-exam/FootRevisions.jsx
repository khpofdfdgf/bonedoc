// Thanh thao tác cuối phiếu (lưu / kết thúc khám; bổ sung / ký / kiểm tra toàn vẹn khi đã khóa) và lịch sử chỉnh sửa.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { date } from '../../lib/format.js';
import { useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, Tag, toast } from '../../ui/index.js';
import { A } from './common.js';
import s from './exam.module.css';

export function FootBar({ lock, d, savedAt, onSave, onFinish, busy, refresh }) {
  const e = d.encounter;
  const [b, setB] = useState('');
  const run = async (name, fn) => { setB(name); try { await fn(); } catch { /* api đã hiện toast */ } finally { setB(''); } };
  if (lock) {
    const addendum = (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      return run('af', async () => { await api(`${A}/encounters/${e.id}/addendum`, 'POST', formData(f)); toast('Đã thêm bổ sung'); refresh(); });
    };
    return (
      <Card className={s.sticky} title="Bổ sung và ký">
        {d.addenda.map((a) => <p key={a.id ?? a.at} style={{ margin: '4px 0' }}><b>{date(a.at)} {a.by_name}:</b> {a.content} <i className="muted">({a.reason})</i></p>)}
        <form className="form-grid" style={{ gridTemplateColumns: '1fr 2fr auto', alignItems: 'end' }} onSubmit={addendum}>
          <Field label="Lý do"><input name="reason" required /></Field>
          <Field label="Nội dung bổ sung"><input name="content" required /></Field>
          <Button type="submit" icon="plus" busy={b === 'af'}>Thêm bổ sung</Button>
        </form>
        <div className="toolbar" style={{ margin: '10px 0 0' }}>
          {e.status === 'completed'
            ? <Button variant="pri" icon="key" busy={b === 'sign'} onClick={() => run('sign', async () => { await api(`${A}/encounters/${e.id}/sign`, 'POST'); toast('Đã ký bệnh án'); refresh(); })}>Ký bệnh án</Button>
            : <Tag tone="ok">Đã ký</Tag>}
          <Button variant="ghost" icon="shield" busy={b === 'ver'} onClick={() => run('ver', async () => {
            const r = await api(`${A}/encounters/${e.id}/verify`);
            toast(r.signed ? (r.valid ? 'Bệnh án nguyên vẹn, chữ ký hợp lệ' : 'CẢNH BÁO: nội dung đã thay đổi sau khi ký') : 'Bệnh án chưa ký', !r.valid && r.signed);
          })}>Kiểm tra toàn vẹn</Button>
        </div>
      </Card>
    );
  }
  return (
    <Card className={s.sticky}>
      <div className="toolbar" style={{ margin: 0 }}>
        <span className="muted">{savedAt ? `Đã lưu lúc ${savedAt}` : 'Tự lưu nháp mỗi 30 giây'}</span>
        <span className="grow" />
        <Button icon="save" busy={busy} onClick={onSave}>Lưu bệnh án</Button>
        <Button variant="pri" icon="check" busy={busy} onClick={onFinish}>Kết thúc khám</Button>
      </div>
    </Card>
  );
}

const NAMES = { reason: 'Lý do khám', history: 'Bệnh sử', exam: 'Khám', conclusion: 'Kết luận', vitals: 'Sinh hiệu', dx_primary_icd: 'Chẩn đoán', disposition: 'Hướng xử trí', followup_date: 'Ngày tái khám' };

export function RevisionsCard({ encId, onClose }) {
  const st = useApi(`${A}/encounters/${encId}/revisions`);
  return (
    <Async state={st}>
      {(r) => (
        <Card title={`Lịch sử chỉnh sửa (${r.revisions.length} phiên bản)`} icon="clock" actions={<Button variant="ghost" icon="x" onClick={onClose}>Đóng</Button>}>
          {r.revisions.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Lúc</th><th>Người sửa</th><th>Trường</th><th>Giá trị trước đó</th></tr></thead>
                <tbody>
                  {r.revisions.slice().reverse().map((x, i) => (
                    <tr key={i}>
                      <td>{date(x.at)}</td><td>{x.by_name}</td>
                      <td>{x.fields.split(',').map((f) => NAMES[f.replace('copy:', '')] || f).join(', ')}</td>
                      <td className="muted">{Object.entries(x.before).map(([k, v]) => `${NAMES[k] || k}: ${typeof v === 'object' ? JSON.stringify(v) : v ?? ''}`).join(' | ').slice(0, 300)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty text="Chưa có chỉnh sửa" icon="clock" />}
        </Card>
      )}
    </Async>
  );
}
