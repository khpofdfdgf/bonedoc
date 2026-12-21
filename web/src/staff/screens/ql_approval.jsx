// Quản lý: chi tiết một việc chờ duyệt -> Duyệt / Từ chối (kèm lý do khi route gốc yêu cầu). Quyết định gọi đúng route gốc của bản máy tính.
import { useState } from 'react';
import { useApi, useAction, api, go, money, toast } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Empty, Sheet, Field, Textarea, ask } from '../ui.js';
import { ago, desktopHref, online } from '../ql/common.jsx';

export const roles = ['owner', 'admin', 'manager'];
export const tab = 'ql_approvals';

export default function QlApproval({ params }) {
  const st = useApi('/api/m/ql/approvals');
  const [sheet, setSheet] = useState(null);   // 'approve' | 'reject'
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const item = st.data?.items.find((x) => x.type === params.type && String(x.id) === String(params.id));
  const [run, busy] = useAction(async (ok, text) => {
    const d = item.decide, body = { ...(ok ? d.approve_body : d.reject_body) };
    if (text) body[d.reason_field] = text;
    await api(ok ? d.url : d.reject_url, d.method, body);
    return ok ? 'Đã duyệt' : 'Đã từ chối';
  }, { ok: (m) => m, after: () => { setSheet(null); go('ql_approvals'); } });

  const needNet = () => { if (online()) return false; toast('Cần có mạng để quyết định việc này', true); return true; };
  const approve = async () => {
    if (needNet()) return;
    if (item.decide.approve_note_required) { setNote(''); setErr(''); setSheet('approve'); return; }
    if (await ask(`${item.decide.approve_label}: ${item.title}?`, { title: 'Xác nhận', ok: item.decide.approve_label })) run(true);
  };
  const reject = async () => {
    if (needNet()) return;
    if (item.decide.reason_used) { setNote(''); setErr(''); setSheet('reject'); return; }
    if (await ask(`${item.decide.reject_label}: ${item.title}?`, { title: 'Xác nhận', ok: item.decide.reject_label, danger: true })) run(false);
  };
  const submit = () => {
    const ok = sheet === 'approve', need = ok ? item.decide.approve_note_required : item.decide.reason_required, text = note.trim();
    if (need && text.length < 3) { setErr(ok ? 'Cần nhập nhận xét (ít nhất 3 ký tự)' : 'Cần nhập lý do (ít nhất 3 ký tự)'); return; }
    run(ok, text);
  };

  return (
    <Screen title="Chi tiết" back="ql_approvals">
      <Load s={st}>
        {() => !item ? (
          <Empty icon="circle-check" title="Việc này không còn trong danh sách" text="Có thể đã được xử lý hoặc không thuộc quyền của bạn."
            action={<Btn kind="secondary" onClick={() => go('ql_approvals')}>Về danh sách chờ duyệt</Btn>} />
        ) : (
          <div className="pa-stack" data-role="ql-approval">
            <div className="ql-head">
              <Badge tone="brand">{item.type_label}</Badge>
              <h2 className="ql-title">{item.title}</h2>
              {item.amount != null ? <div className="ql-amount">{money(item.amount)}</div> : null}
              <p className="pa-muted">{[item.by_name && 'Từ ' + item.by_name, ago(item.at)].filter(Boolean).join(' · ')}</p>
            </div>
            {item.blocked ? <div className="ql-warn" role="alert">{item.blocked}</div> : null}
            <Section title="Nội dung">
              <dl className="ql-kv">{item.details.map(([k, v]) => (<div key={k} className="ql-kvrow"><dt>{k}</dt><dd>{v}</dd></div>))}</dl>
            </Section>
            <div className="pa-sticky-foot ql-foot">
              {item.decide.reject_url ? <Btn kind="danger" icon="x" busy={busy} onClick={reject}>{item.decide.reject_label}</Btn> : null}
              <Btn icon="check" busy={busy} disabled={!!item.blocked} onClick={approve}>{item.decide.approve_label}</Btn>
            </div>
            <a className="pa-btn k-ghost block" href={desktopHref(item.desktop)}>Mở bản đầy đủ</a>
          </div>
        )}
      </Load>
      <Sheet open={!!sheet} title={sheet === 'approve' ? item?.decide.approve_label : item?.decide.reject_label} onClose={() => setSheet(null)}
        footer={<><Btn kind="secondary" onClick={() => setSheet(null)}>Quay lại</Btn><Btn kind={sheet === 'reject' ? 'danger' : 'primary'} busy={busy} onClick={submit}>{sheet === 'approve' ? item?.decide.approve_label : item?.decide.reject_label}</Btn></>}>
        <Field label={sheet === 'approve' ? 'Nhận xét' : item?.decide.reason_required ? 'Lý do từ chối' : 'Lý do (không bắt buộc)'} error={err}>
          <Textarea value={note} onChange={(e) => { setNote(e.target.value); setErr(''); }} placeholder="Nhập nội dung" maxLength={500} aria-label="Lý do hoặc nhận xét" />
        </Field>
      </Sheet>
    </Screen>
  );
}
