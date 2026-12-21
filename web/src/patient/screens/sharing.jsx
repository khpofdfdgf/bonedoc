// Chia sẻ tóm tắt sức khỏe giữa các phòng khám: mặc định TẮT. Bật cần đọc văn bản + OTP xác nhận lại (papi tự mở hộp OTP); tắt không cần OTP.
import { useEffect, useState } from 'react';
import { papi, usePapi, useAct } from '../lib.js';
import { Screen, Section, Card, Item, Btn, Badge, Empty, Load, Sheet, Select, Field, Toggle, Check, ask } from '../ui.jsx';
import { ConsentText, ScopePick, localTime } from '../cs/parts.jsx';

export const tab = 'account';

function Setup({ open, onClose, data, onSaved, profileId }) {
  const [accepted, setAccepted] = useState(false);
  const [scopes, setScopes] = useState(data.default_scopes);
  const [target, setTarget] = useState('*');
  const [sources, setSources] = useState('*');   // '*' hoặc mảng mã
  useEffect(() => {
    if (!open) return;
    const c = data.consent;
    setAccepted(false); setScopes(c?.scopes?.length ? c.scopes : data.default_scopes); setTarget(c?.target || '*'); setSources(c?.sources ?? '*');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [save, saving] = useAct(() => papi('/sharing', 'PUT', { profile_id: profileId, enabled: true, accept: true, text_version: data.text.version, scopes, target, sources }),
    { ok: 'Đã bật chia sẻ khi bạn đang khám', after: () => { onSaved(); onClose(); } });
  const codes = data.clinics.map((c) => c.code);
  const allSources = sources === '*';
  const toggleSource = (code, on) => {
    const cur = new Set(allSources ? codes : sources);
    if (on) cur.add(code); else cur.delete(code);
    setSources(cur.size === codes.length ? '*' : [...cur]);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Bật chia sẻ tóm tắt"
      footer={<><Btn kind="secondary" onClick={onClose}>Hủy</Btn><Btn busy={saving} disabled={!accepted || !scopes.length || (!allSources && !sources.length)} onClick={() => save()}>Bật chia sẻ</Btn></>}>
      <div className="pa-stack">
        <ConsentText text={data.text} accepted={accepted} onAccept={setAccepted} />
        <Section title="Chia sẻ những mục nào">
          <ScopePick scopes={data.scopes} value={scopes} onChange={setScopes} />
        </Section>
        <Section title="Lấy thông tin từ phòng khám nào">
          <div className="cs-checks">
            {data.clinics.map((c) => (
              <Check key={c.code} checked={allSources || sources.includes(c.code)} onChange={(on) => toggleSource(c.code, on)}>
                {c.name}{c.share_enabled ? '' : ' (phòng khám này đang tắt chia sẻ)'}
              </Check>
            ))}
          </div>
        </Section>
        <Field label="Phòng khám được xem tóm tắt">
          <Select value={target} onChange={(e) => setTarget(e.target.value)}
            options={[['*', 'Phòng khám nào tôi đang khám'], ...data.clinics.map((c) => [c.code, 'Chỉ ' + c.name])]} />
        </Field>
        <p className="pa-muted">Bạn sẽ được hỏi mã OTP để xác nhận. Bạn rút lại được bất cứ lúc nào, không cần mã.</p>
      </div>
    </Sheet>
  );
}

export default function Sharing({ profile }) {
  const st = usePapi(profile ? `/sharing?profile_id=${profile.id}` : null);
  const [open, setOpen] = useState(false);
  const [off, offBusy] = useAct((id) => papi('/sharing', 'PUT', { profile_id: profile.id, enabled: false, consent_id: id }), { ok: 'Đã rút đồng ý chia sẻ', after: st.reload });
  const turnOff = async (id) => { if (await ask('Rút đồng ý? Từ giờ phòng khám khác không xem được tóm tắt của bạn.', { ok: 'Rút đồng ý', danger: true })) off(id); };
  if (!profile) return <Screen title="Chia sẻ giữa các phòng khám" back="account"><Empty icon="user" title="Chưa có hồ sơ" /></Screen>;
  return (
    <Screen title="Chia sẻ giữa các phòng khám" back="account" className="cs-sharing">
      <Load s={st}>
        {(d) => {
          const own = d.consent;
          const others = d.consents.filter((c) => c.id !== own?.id);
          return (
            <div className="pa-stack">
              <div className="cs-intro">
                <div>
                  <b>Mặc định không chia sẻ gì.</b>
                  <p>Khi bạn bật, bác sĩ ở phòng khám bạn đang khám xem được tóm tắt dị ứng, tiền sử, thuốc đang dùng từ các phòng khám bạn đã liên kết, chỉ trong lúc khám. Mỗi lần xem đều được ghi lại cho bạn.</p>
                </div>
              </div>
              {!d.clinics.length ? (
                <Empty icon="link" title="Chưa liên kết phòng khám nào" text="Liên kết hồ sơ với ít nhất một phòng khám để dùng chia sẻ." action={<Btn onClick={() => { location.hash = '#link_claim'; }}>Liên kết phòng khám</Btn>} />
              ) : (
                <>
                  <Card>
                    <Toggle checked={!!own} disabled={offBusy} label="Tự chia sẻ tóm tắt khi tôi đang khám"
                      sub={own ? `Đang bật từ ${localTime(own.granted_at)} · văn bản phiên bản ${own.text_version}` : 'Đang tắt'}
                      onChange={(on) => (on ? setOpen(true) : turnOff(own.id))} />
                    {own ? (
                      <div className="pa-stack">
                        <div className="cs-sum">
                          <Badge tone="brand">Cho: {own.target_name}</Badge>
                          <Badge tone="info">Từ: {own.sources === '*' ? 'mọi phòng khám đã liên kết' : own.sources.map((c) => d.clinics.find((x) => x.code === c)?.name || c).join(', ')}</Badge>
                          {own.scopes.map((k) => <Badge key={k}>{d.scopes.find((s) => s.key === k)?.label || k}</Badge>)}
                        </div>
                        <Btn kind="secondary" onClick={() => setOpen(true)}>Đổi lựa chọn</Btn>
                      </div>
                    ) : null}
                  </Card>
                  {others.length ? (
                    <Section title="Cho phép riêng từng phòng khám">
                      <div className="pa-list">
                        {others.map((c) => <Item key={c.id} icon="shield" title={c.target_name} sub={`Từ ${localTime(c.granted_at)} · ${c.scopes.length} mục`} right={<Btn kind="ghost" onClick={() => turnOff(c.id)}>Rút</Btn>} />)}
                      </div>
                    </Section>
                  ) : null}
                  <Section title="Phòng khám đã liên kết">
                    <div className="cs-clinics">
                      {d.clinics.map((c) => <Item key={c.code} icon="stethoscope" title={c.name} right={c.share_enabled ? null : <span className="cs-off">Đang tắt chia sẻ</span>} />)}
                    </div>
                  </Section>
                  <div className="pa-list">
                    <Item icon="bell" title="Yêu cầu của phòng khám" sub="Phòng khám xin xem hồ sơ đầy đủ hoặc tóm tắt" right={d.pending_requests ? <Badge tone="warn">{d.pending_requests}</Badge> : null} href="#share_requests" />
                    <Item icon="list-ordered" title="Ai đã xem hồ sơ của tôi" sub="Nhật ký mọi lần phòng khám khác xem" href="#access_log" />
                  </div>
                </>
              )}
              <Setup open={open} onClose={() => setOpen(false)} data={d} onSaved={st.reload} profileId={profile.id} />
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}
