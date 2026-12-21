// Phòng khám đã liên kết với các hồ sơ của tôi. Hủy liên kết bất cứ lúc nào (không cần OTP; phòng khám vẫn giữ bệnh án).
import { useState } from 'react';
import { papi, usePapi } from '../lib.js';
import { Badge, Btn, Empty, Item, Load, Screen, Section, Sheet, ask } from '../ui.jsx';
import { dmyLocal } from '../lk/util.js';
import '../lk/lk.css';

export const tab = 'account';

export default function Links({ me, reloadMe }) {
  const st = usePapi('/links');
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const revoke = async (l) => {
    if (!(await ask(`Hủy liên kết "${l.profile_name}" với ${l.tenant_name}? Hồ sơ của phòng khám này sẽ không còn hiện trong app. Phòng khám vẫn giữ bệnh án theo quy định.`, { ok: 'Hủy liên kết', danger: true, title: 'Hủy liên kết' }))) return;
    setBusy(true);
    try { await papi(`/links/${l.id}/revoke`, 'POST', {}); setSel(null); await reloadMe(); st.reload(); } catch { /* đã có thông báo lỗi */ } finally { setBusy(false); }
  };
  return (
    <Screen title="Phòng khám đã liên kết" back="account">
      {me.pending_link_requests > 0 && <a className="lk-hint warn" href="#link_requests">Có {me.pending_link_requests} yêu cầu liên kết từ phòng khám đang chờ bạn. Bấm để xem.</a>}
      <Load s={st} empty={(d) => !d.length} emptyView={<Empty icon="link" title="Chưa liên kết phòng khám nào" text="Liên kết để xem lịch khám, đơn thuốc, kết quả ngay trong app." />}>
        {(rows) => {
          const by = new Map();
          rows.forEach((l) => by.set(l.profile_name, [...(by.get(l.profile_name) || []), l]));
          return [...by.entries()].map(([name, list]) => (
            <Section key={name} title={name}>
              <div className="pa-list">
                {list.map((l) => (
                  <Item key={l.id} icon="building" title={l.tenant_name} sub={`${l.method_label} · từ ${dmyLocal(l.created_at)}`}
                    right={<Badge tone={l.level === 'M1' ? 'ok' : 'info'}>{l.level === 'M1' ? 'Đã đối chiếu giấy tờ' : 'Đã xác minh SĐT'}</Badge>} onClick={() => setSel(l)} />
                ))}
              </div>
            </Section>
          ));
        }}
      </Load>
      <div className="pa-grid2">
        <Btn icon="qr" onClick={() => { location.hash = '#link_claim'; }}>Nhận hồ sơ bằng mã</Btn>
        <Btn kind="secondary" icon="id-card" onClick={() => { location.hash = '#my_code'; }}>Mã của tôi</Btn>
      </div>
      <Sheet open={!!sel} title={sel?.tenant_name || ''} onClose={() => setSel(null)}
        footer={<Btn kind="danger" icon="x" block busy={busy} onClick={() => revoke(sel)}>Hủy liên kết</Btn>}>
        {sel && (
          <dl className="pa-kv">
            <dt>Hồ sơ</dt><dd>{sel.profile_name}</dd>
            <dt>Mã bệnh nhân</dt><dd>{sel.patient_code || '—'}</dd>
            <dt>Cách liên kết</dt><dd>{sel.method_label}</dd>
            <dt>Mức xác minh</dt><dd>{sel.level_label}</dd>
            <dt>Người thực hiện</dt><dd>{sel.linked_by_name || '—'}</dd>
            <dt>Từ ngày</dt><dd>{dmyLocal(sel.created_at)}</dd>
          </dl>
        )}
        {sel && !sel.clinic_enabled ? <p className="lk-hint warn">Phòng khám này tạm thời chưa dùng app.</p> : null}
      </Sheet>
    </Screen>
  );
}
