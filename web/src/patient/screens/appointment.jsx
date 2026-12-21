// Chi tiết một lịch hẹn: #appointment?tenant=<mã phòng khám>&code=<mã lịch>. Mã QR check-in, thêm vào lịch điện thoại, hủy lịch.
import { papi, usePapi, useAct, useProfile, openFile, go, whenText } from '../lib.js';
import { Screen, Section, Load, Btn, Card, Svg, ask } from '../ui.jsx';
import { StatusBadge } from '../dk/common.jsx';

export const tab = 'book';

export default function Appointment({ params }) {
  const profile = useProfile();
  const { tenant = '', code = '' } = params;
  const pid = profile?.id;
  const st = usePapi(tenant && code && pid ? `/appointments/${encodeURIComponent(code)}?tenant_code=${encodeURIComponent(tenant)}&profile_id=${pid}` : null);
  const [cancel, busy] = useAct(async () => {
    if (!(await ask('Hủy lịch hẹn này? Giờ khám sẽ được trả lại cho người khác.', { title: 'Hủy lịch hẹn', ok: 'Hủy lịch', cancel: 'Giữ lịch', danger: true }))) return undefined;
    return papi(`/appointments/${encodeURIComponent(code)}/cancel`, 'POST', { tenant_code: tenant, profile_id: pid });
  }, { ok: (r) => (r?.late_cancel ? 'Đã hủy lịch (hủy sát giờ, phòng khám sẽ ghi nhận)' : 'Đã hủy lịch hẹn'), after: (r) => { if (r) st.reload(); } });

  return (
    <Screen title="Chi tiết lịch hẹn" back="appointments">
      <Load s={st}>
        {(a) => (
          <>
            <Card>
              <div className="pa-row-between"><b>{a.tenant_name}</b><StatusBadge status={a.status} /></div>
              <dl className="pa-kv" style={{ marginTop: 10 }}>
                <dt>Thời gian</dt><dd>{whenText(a.start_at)}</dd>
                <dt>Bác sĩ</dt><dd>{a.doctor_name || '—'}</dd>
                {a.branch_name ? <><dt>Cơ sở</dt><dd>{a.branch_name}</dd></> : null}
                {a.branch_address ? <><dt>Địa chỉ</dt><dd>{a.branch_address}</dd></> : null}
                {a.room ? <><dt>Phòng</dt><dd>{a.room}</dd></> : null}
                {a.reason ? <><dt>Lý do khám</dt><dd>{a.reason}</dd></> : null}
                <dt>Mã lịch</dt><dd><b>{a.code}</b></dd>
              </dl>
              {a.status === 'pending' ? <p className="pa-muted" style={{ marginTop: 8 }}>Phòng khám chưa xác nhận lịch này. Phòng khám có thể gọi điện cho bạn.</p> : null}
            </Card>
            {a.qr_svg ? (
              <Section title="Mã check-in">
                <div className="dk-qr"><Svg html={a.qr_svg} label={`Mã QR check-in lịch ${a.code}`} /><span className="pa-muted">Đưa mã này cho lễ tân khi đến khám</span></div>
              </Section>
            ) : null}
            <div className="pa-stack">
              {a.upcoming ? <Btn block kind="secondary" icon="calendar-plus" onClick={() => openFile(`/appointments/${encodeURIComponent(a.code)}/ics?tenant_code=${encodeURIComponent(tenant)}&profile_id=${pid}`, `lich-hen-${a.code}.ics`)}>Thêm vào lịch điện thoại</Btn> : null}
              {a.can_cancel ? <Btn block kind="danger" icon="x" busy={busy} onClick={() => cancel()}>Hủy lịch hẹn</Btn> : null}
              {a.branch_phone ? <a className="pa-btn k-secondary block" href={'tel:' + a.branch_phone}>Gọi phòng khám: {a.branch_phone}</a> : null}
              <Btn block kind="ghost" onClick={() => go('book_clinic', { code: tenant })}>Đặt lịch khác tại phòng khám này</Btn>
            </div>
          </>
        )}
      </Load>
    </Screen>
  );
}
