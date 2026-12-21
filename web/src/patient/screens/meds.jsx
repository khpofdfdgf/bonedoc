// Tab Thuốc: hôm nay cần uống (đánh dấu đã uống), thuốc đang dùng từ phòng khám, thuốc tự khai.
import { usePapi, today, dmy, href } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Badge, Empty } from '../ui.jsx';
import { SafetyNote, DoseRow, Progress, useDoses, drugName } from '../th/parts.jsx';

export const tab = 'meds';

const dispense = { none: ['Chưa nhận thuốc', 'muted'], partial: ['Nhận một phần', 'warn'], full: ['Đã nhận thuốc', 'ok'] };

function Today({ profile }) {
  const { st, doses, total, taken, toggle, busy } = useDoses(profile?.id);
  return (
    <Section title="Hôm nay cần uống" action={total ? <Badge tone={taken === total ? 'ok' : 'brand'}>{taken}/{total} liều</Badge> : null}>
      <Load s={st}>{() => (total ? (
        <div className="pa-stack">
          <Progress taken={taken} total={total} />
          <div className="th-doses">{doses.map((d) => <DoseRow key={`${d.reminder_id}|${d.time}`} d={d} onToggle={toggle} busy={busy === `${d.reminder_id}|${d.time}`} />)}</div>
        </div>
      ) : (
        <div className="pa-card pa-stack">
          <p className="pa-muted">Hôm nay chưa có lời nhắc nào. Chọn một thuốc bên dưới rồi bấm "Đặt nhắc" để app nhắc bạn giờ uống.</p>
          <Btn kind="secondary" icon="bell" onClick={() => { location.hash = '#med_reminders'; }}>Quản lý lời nhắc</Btn>
        </div>
      ))}</Load>
    </Section>
  );
}

export default function Meds({ profile }) {
  const st = usePapi(profile ? `/meds?profile_id=${profile.id}&date=${today()}` : null);
  return (
    <Screen title="Thuốc" actions={<a className="pa-btn k-ghost" href="#med_reminders" aria-label="Lời nhắc uống thuốc"><span>Lời nhắc</span></a>}>
      <SafetyNote />
      <Today profile={profile} />
      <Load s={st}>{(d) => (
        <>
          {d.errors?.length ? <div className="pa-card tone-warn" role="status">Chưa lấy được đơn thuốc từ: {d.errors.map((e) => e.tenant_name).join(', ')}. Thử lại sau.</div> : null}
          {d.clinics.map((c) => (
            <Section key={c.tenant_code} title={`Thuốc đang dùng · ${c.tenant_name}`}>
              {!c.enabled ? (
                <div className="pa-card pa-muted">Phòng khám này không hiển thị đơn thuốc trên app. Vui lòng hỏi nhân viên phòng khám.</div>
              ) : c.items.length ? (
                <div className="pa-list">
                  {c.items.map((i) => (
                    <Item key={i.id} icon="pill" title={drugName(i)}
                      sub={`${[i.dose, i.frequency].filter(Boolean).join(', ')} · còn ${i.days_left} ngày (đến ${dmy(i.end_date)})`}
                      right={i.reminder_id ? <Badge tone="ok">Có nhắc</Badge> : <Badge tone={dispense[i.dispense_status][1]}>{dispense[i.dispense_status][0]}</Badge>}
                      href={href('med_rx', { clinic: c.tenant_code, id: i.prescription_id })} />
                  ))}
                </div>
              ) : <div className="pa-card pa-muted">Hiện không có thuốc nào còn trong thời gian dùng theo đơn.</div>}
              {c.prescriptions.length ? (
                <div className="pa-list">
                  {c.prescriptions.map((rx) => (
                    <Item key={rx.id} icon="file-medical" title={`Đơn ${rx.code}`} sub={`${dmy(rx.issued_at)} · ${rx.names.slice(0, 3).join(', ')}${rx.names.length > 3 ? '...' : ''}`}
                      right={rx.active ? <Badge tone="ok">Còn hạn</Badge> : <Badge>Hết hạn</Badge>} href={href('med_rx', { clinic: c.tenant_code, id: rx.id })} />
                  ))}
                </div>
              ) : null}
            </Section>
          ))}
          {!d.clinics.length && !d.errors?.length ? (
            <Section title="Thuốc từ phòng khám">
              <Empty icon="pill" title="Chưa có đơn thuốc" text={d.linked ? 'Chưa thấy đơn thuốc nào trong 180 ngày gần đây.' : 'Liên kết hồ sơ phòng khám để xem đơn thuốc của bạn tại đây.'}
                action={d.linked ? null : <a className="pa-btn k-secondary" href="#link_claim">Nhận hồ sơ phòng khám</a>} />
            </Section>
          ) : null}
          <Section title="Thuốc tự khai" action={<a className="pa-btn k-ghost" href="#med_self">+ Thêm</a>}>
            {d.self.length ? (
              <div className="pa-list">
                {d.self.map((m) => (
                  <Item key={m.id} icon="pill" title={m.name} sub={[m.dose, m.note].filter(Boolean).join(' · ') || 'Chỉ mình bạn thấy'}
                    right={!m.active ? <Badge>Đã ngừng</Badge> : m.reminder_id ? <Badge tone="ok">Có nhắc</Badge> : null} href={href('med_self', { id: m.id })} />
                ))}
              </div>
            ) : <div className="pa-card pa-muted">Thuốc, thực phẩm chức năng bạn tự mua. Phòng khám không thấy mục này.</div>}
          </Section>
          <p className="pa-fine">{d.rx_notice}</p>
        </>
      )}</Load>
    </Screen>
  );
}
