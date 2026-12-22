// Lời nhắc uống thuốc: xem, sửa giờ, tắt, xóa và tải lịch .ics để thêm vào lịch điện thoại.
import { useState } from 'react';
import { papi, usePapi, useAct, openFile } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Badge, Check, Empty, ask } from '../ui.jsx';
import { ReminderSheet, SafetyNote, rangeText } from '../th/parts.jsx';

export const tab = 'meds';

export default function MedReminders({ profile }) {
  const st = usePapi(profile ? `/meds?profile_id=${profile.id}` : null);
  const [sheet, setSheet] = useState(null);
  const [names, setNames] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toggle] = useAct((r) => papi(`/meds/reminders/${r.id}`, 'PUT', { active: !r.active }), { ok: (r) => (r.active ? 'Đã bật nhắc' : 'Đã tắt nhắc'), after: st.reload });
  const [togglePush] = useAct((r) => papi(`/meds/reminders/${r.id}`, 'PUT', { push: !r.push }), { ok: (r) => (r.push ? 'Đã bật thông báo đẩy' : 'Đã tắt thông báo đẩy'), after: st.reload });
  const [del] = useAct((r) => papi(`/meds/reminders/${r.id}/delete`, 'POST', {}), { ok: 'Đã xóa lời nhắc', after: st.reload });
  const remove = async (r) => { if (await ask(`Xóa lời nhắc "${r.name}"?`, { ok: 'Xóa', danger: true })) del(r); };
  const download = async () => { setBusy(true); try { await openFile(`/meds/reminders.ics?profile_id=${profile.id}&names=${names ? 1 : 0}`, 'nhac-uong-thuoc.ics'); } finally { setBusy(false); } };
  return (
    <Screen title="Lời nhắc uống thuốc" back="meds">
      <SafetyNote sale={false} />
      <Load s={st} >{(d) => {
        const live = d.reminders.filter((r) => r.active);
        return (
          <>
            <Section title="Lời nhắc của bạn">
              {d.reminders.length ? (
                <div className="pa-stack">
                  {d.reminders.map((r) => (
                    <div className="th-card pa-stack" key={r.id} data-reminder={r.id}>
                      <div className="pa-row-between"><b>{r.name}</b>{r.active ? <Badge tone="ok">Đang nhắc</Badge> : <Badge>Đã tắt</Badge>}</div>
                      <p className="th-sub">{r.times.join(' · ')} · {rangeText(r)}</p>
                      {r.stopped ? <p className="th-sub">{r.stopped}</p> : null}
                      {r.active ? <p className="th-sub" data-push={r.push ? 'on' : 'off'}>{r.push ? 'Có thông báo đẩy đúng giờ uống (cần bật thông báo trong Tài khoản).' : 'Đã tắt thông báo đẩy cho lời nhắc này.'}</p> : null}
                      <div className="pa-row">
                        <Btn kind="secondary" icon="edit" onClick={() => setSheet({ id: r.id, name: r.name, times: r.times, start_date: r.start_date, end_date: r.end_date })}>Sửa giờ</Btn>
                        {r.active ? <Btn kind="ghost" data-act="push-toggle" onClick={() => togglePush(r)}>{r.push ? 'Tắt đẩy' : 'Bật đẩy'}</Btn> : null}
                        <Btn kind="ghost" onClick={() => toggle(r)}>{r.active ? 'Tắt' : 'Bật lại'}</Btn>
                        <Btn kind="ghost" icon="trash" onClick={() => remove(r)}>Xóa</Btn>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <Empty icon="bell" title="Chưa có lời nhắc" text="Mở một đơn thuốc hoặc thuốc tự khai rồi bấm “Đặt nhắc uống thuốc”." action={<a className="pa-btn k-secondary" href="#meds">Về danh sách thuốc</a>} />}
            </Section>
            <Section title="Nhắc qua lịch điện thoại">
              <div className="th-card th-ics">
                <p className="pa-muted">Tải tệp lịch (.ics) rồi mở bằng ứng dụng Lịch trên điện thoại. Mỗi giờ uống là một sự kiện lặp hằng ngày đến ngày hết thuốc, có chuông báo đúng giờ.</p>
                <Check checked={names} onChange={setNames}>Ghi tên thuốc vào lịch</Check>
                <p className="th-sub">{names ? 'Tên thuốc sẽ hiện trong lịch và có thể đồng bộ lên đám mây hoặc lộ khi chia sẻ lịch.' : 'Mặc định lịch chỉ ghi "Đến giờ uống thuốc", không ghi tên thuốc, để giữ kín thông tin sức khỏe của bạn.'}</p>
                <Btn icon="download" block busy={busy} disabled={!live.length} onClick={download}>Tải lịch nhắc (.ics)</Btn>
                {!live.length ? <p className="th-sub">Cần có ít nhất một lời nhắc đang bật.</p> : null}
              </div>
            </Section>
          </>
        );
      }}</Load>
      {sheet ? <ReminderSheet init={sheet} profileId={profile?.id} onClose={() => setSheet(null)} onSaved={st.reload} /> : null}
    </Screen>
  );
}
