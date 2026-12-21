// Yêu cầu của phòng khám xin xem tóm tắt hoặc hồ sơ đầy đủ của bệnh nhân. Duyệt cần OTP xác nhận lại; từ chối không cần.
import { useState } from 'react';
import { papi, usePapi, useAct } from '../lib.js';
import { Screen, Section, Btn, Badge, Empty, Load, Sheet, Item, ask } from '../ui.jsx';
import { ConsentText, ScopePick, StatusBadge, localTime } from '../cs/parts.jsx';

export const tab = 'account';

function Req({ r, onApprove, onDeny, busy }) {
  const pending = r.status === 'pending';
  return (
    <div className={'cs-req' + (pending ? ' pending' : '')} data-req={r.id}>
      <div className="pa-row-between"><h3>{r.viewer_clinic}</h3><StatusBadge status={r.status} /></div>
      <p className="pa-muted">{r.viewer_role === 'nurse' ? 'Điều dưỡng' : 'Bác sĩ'} {r.viewer_name} xin xem: <b>{r.scope_label}</b>{r.profile_name ? ` · hồ sơ ${r.profile_name}` : ''}</p>
      {r.reason ? <p className="cs-reason">Lý do: {r.reason}</p> : null}
      <small className="pa-muted">Gửi lúc {localTime(r.created_at)}{pending ? ` · hết hạn ${localTime(r.expires_at)}` : r.decided_at ? ` · xử lý ${localTime(r.decided_at)}` : ''}</small>
      {pending ? (
        <div className="cs-actions">
          <Btn kind="secondary" disabled={busy} onClick={() => onDeny(r)}>Từ chối</Btn>
          <Btn disabled={busy} onClick={() => onApprove(r)}>{r.scope === 'full' ? 'Cho phép xem' : 'Đồng ý chia sẻ'}</Btn>
        </div>
      ) : null}
    </div>
  );
}

export default function ShareRequests({ reloadMe }) {
  const st = usePapi('/share-requests');
  const [sum, setSum] = useState(null);   // yêu cầu tóm tắt đang duyệt: cần đọc văn bản
  const [accepted, setAccepted] = useState(false);
  const [scopes, setScopes] = useState([]);
  const after = async () => { st.reload(); await reloadMe?.(); };
  const [approve, aBusy] = useAct((r, body) => papi(`/share-requests/${r.id}/approve`, 'POST', body), { ok: 'Đã cho phép', after: async () => { setSum(null); await after(); } });
  const [deny, dBusy] = useAct((r) => papi(`/share-requests/${r.id}/deny`, 'POST', {}), { ok: 'Đã từ chối', after });
  const doApprove = async (r, data) => {
    if (r.scope === 'summary') { setAccepted(false); setScopes(data.scopes.map((s) => s.key)); setSum({ r, data }); return; }
    if (await ask(`Cho ${r.viewer_clinic} xem hồ sơ đầy đủ của bạn trong ${data.full_access_hours} giờ?`, { ok: 'Cho phép xem' })) approve(r, {});
  };
  const doDeny = async (r) => { if (await ask('Từ chối yêu cầu này?', { ok: 'Từ chối', danger: true })) deny(r); };
  return (
    <Screen title="Yêu cầu của phòng khám" back="sharing">
      <Load s={st} empty={(d) => !d.items.length} emptyView={<Empty icon="shield" title="Chưa có yêu cầu nào" text="Khi bác sĩ ở phòng khám khác xin xem hồ sơ của bạn, yêu cầu hiện ở đây." />}>
        {(d) => {
          const pend = d.items.filter((r) => r.status === 'pending'), rest = d.items.filter((r) => r.status !== 'pending');
          return (
            <div className="pa-stack">
              {pend.length ? <Section title="Đang chờ bạn">{pend.map((r) => <Req key={r.id} r={r} busy={aBusy || dBusy} onApprove={(x) => doApprove(x, d)} onDeny={doDeny} />)}</Section> : <Badge tone="ok">Không có yêu cầu nào đang chờ</Badge>}
              {rest.length ? <Section title="Đã xử lý">{rest.map((r) => <Req key={r.id} r={r} />)}</Section> : null}
              <Item icon="list-ordered" title="Ai đã xem hồ sơ của tôi" href="#access_log" />
              <Sheet open={!!sum} onClose={() => setSum(null)} title="Đồng ý chia sẻ tóm tắt"
                footer={<><Btn kind="secondary" onClick={() => setSum(null)}>Hủy</Btn><Btn busy={aBusy} disabled={!accepted || !scopes.length} onClick={() => approve(sum.r, { accept: true, text_version: d.text.version, scopes })}>Đồng ý chia sẻ</Btn></>}>
                {sum ? (
                  <div className="pa-stack">
                    <p>{sum.r.viewer_clinic} xin xem tóm tắt sức khỏe của bạn trong lúc đang khám.</p>
                    <ConsentText text={d.text} accepted={accepted} onAccept={setAccepted} />
                    <ScopePick scopes={d.scopes} value={scopes} onChange={setScopes} />
                  </div>
                ) : null}
              </Sheet>
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}
