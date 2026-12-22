// Chi tiết một đơn giao: nhận diện người nhận + mã đơn, địa chỉ/gọi điện, nhận hàng (mã niêm phong, giữ lạnh), giao thành công
// (mã nhận hàng, ảnh gói hàng, chữ ký, thu hộ) hoặc giao không thành công. Không có tên thuốc/chẩn đoán (máy chủ không trả cho người giao).
// Mất mạng: nhận hàng, giao thành công, gửi lại mã cần mạng. Chỉ "giao không thành công" xếp hàng (outbox), vì máy chủ từ chối bản trùng
// bằng 409 và 409 của /fail chỉ có nghĩa đó. /deliver cũng trả 409 khi mã hết hạn nên KHÔNG xếp hàng được (xem docs/wave5/GH.md).
import { useRef, useState } from 'react';
import { api, useApi, useAction, go, money, toast } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Empty, Field, Input, Textarea, Select, Check, OtpInput, Icon, ask } from '../ui.js';
import Scanner from '../../ui/scan/Scanner.jsx';
import { send } from '../../lib/outbox.js';
import Photo from '../gh/Photo.jsx';
import SignPad from '../gh/SignPad.jsx';
import { normalizeOrder, buildDeliverBody, buildFailBody, coldFields, newClientRef, sealOf, telUrl, mapUrl, whenShort, EVENT } from '../gh/core.js';
import { StatusBadge, canUseGh, NoAccess, needNet, netCall, ColdTemp } from '../gh/parts.jsx';

export const tab = 'gh_list';

// Vị trí một lần lúc xác nhận (chỉ khi cấu hình capture_gps bật). Không có / bị từ chối: {}.
const getGeo = () => new Promise((ok) => {
  if (!navigator.geolocation) { ok({}); return; }
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }), () => ok({}), { timeout: 4000, maximumAge: 60000 });
});

export default function GhOrder({ params, me }) {
  const id = Number(params.id) || 0;
  const ok = canUseGh(me);
  const st = useApi(ok && id ? `/api/delivery/${id}` : null);
  const cfg = useApi(ok ? '/api/delivery/config/public' : null);
  if (!ok) return <Screen title="Đơn giao" back="gh_list"><NoAccess /></Screen>;
  if (!id) return <Screen title="Đơn giao" back="gh_list"><Empty icon="truck" title="Thiếu mã đơn" /></Screen>;
  return (
    <Screen title="Đơn giao" back="gh_list">
      <Load s={st}>
        {(r) => {
          const o = normalizeOrder(r.delivery);
          return (
            <div className="pa-stack" data-gh-detail={o.id} data-gh-status={o.status}>
              <Ident o={o} />
              <Facts o={o} r={r} />
              {o.status === 'assigned' ? <Pickup o={o} onDone={st.reload} /> : null}
              {o.status === 'in_transit' ? <Load s={cfg}>{(c) => <Transit o={o} cfg={c} onDone={st.reload} />}</Load> : null}
              {o.status === 'failed' ? <div className="gh-note warn"><Icon name="alert-triangle" size={18} /><span>{o.attempts >= o.maxAttempts ? 'Đã hết số lần giao. Điều phối sẽ cho hoàn thuốc về kho.' : 'Đơn chờ điều phối quyết định giao lại hoặc hoàn về kho.'}</span></div> : null}
              {o.status === 'delivered' ? (
                <div className="gh-note ok" data-gh="delivered"><Icon name="circle-check" size={18} /><span>Đã giao {whenShort(o.deliveredAt)}.{o.cod ? ` Nhớ nộp ${money(o.cod)} tiền thu hộ ở mục Thu hộ.` : ''}</span></div>
              ) : null}
              {o.status === 'delivered' && o.cod ? <Btn kind="secondary" icon="banknote" onClick={() => go('gh_cod')}>Mở mục Thu hộ</Btn> : null}
              <Section title="Lịch sử đơn">
                <div className="pa-list">
                  {(r.events || []).length ? r.events.map((e) => (
                    <div key={e.id} className="gh-line"><span>{EVENT[e.event] || e.event}</span><span className="gh-time">{whenShort(e.at)}</span></div>
                  )) : <div className="pa-muted">Chưa có</div>}
                </div>
              </Section>
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}

// Nhận diện người nhận + mã đơn (nguyên tắc 3: người giao kiểm tra trước khi giao).
function Ident({ o }) {
  return (
    <div className="gh-ident" data-gh="ident">
      <span className="gh-label">Người nhận</span>
      <span className="gh-name">{o.recipient || '(chưa có tên)'}</span>
      <span className="gh-label">Mã đơn</span>
      <span className="gh-code" data-gh="code">{o.code}</span>
      <div className="gh-flags"><StatusBadge status={o.status} />{o.cold ? <Badge tone="info">Giữ lạnh 2-8 °C</Badge> : null}{o.overdue ? <Badge tone="bad">Quá hạn</Badge> : null}</div>
    </div>
  );
}

function Facts({ o, r }) {
  return (
    <div className="gh-card">
      <span className="gh-sub"><Icon name="map-pin" size={16} />{o.address || '(chưa có địa chỉ)'}</span>
      {o.phone ? <span className="gh-sub"><Icon name="phone" size={16} />{o.phone}</span> : null}
      <div className="gh-actions">
        {o.phone ? <a href={telUrl(o.phone)} data-gh="call"><Icon name="phone" size={18} />Gọi người nhận</a> : <span />}
        <a href={mapUrl(o.address)} target="_blank" rel="noopener noreferrer" data-gh="map"><Icon name="map-pin" size={18} />Chỉ đường</a>
      </div>
      {o.cod ? <div className="gh-cod" data-gh="cod">Thu hộ: {money(o.cod)}</div> : <div className="gh-sub">Không thu tiền</div>}
      {o.scheduled ? <div className="gh-sub"><Icon name="clock" size={16} />Hẹn giao {whenShort(o.scheduled)}</div> : null}
      <div className="gh-sub">Lần giao {o.attempts}/{o.maxAttempts}</div>
      {o.note ? <div className="gh-sub">Ghi chú: {o.note}</div> : null}
      {o.coldInfo ? (
        <div className="gh-sub" data-gh="cold-info"><Icon name="alert-triangle" size={16} />Hàng lạnh {o.coldInfo.min}-{o.coldInfo.max} °C, giao trong {o.coldInfo.max_hours} giờ{o.coldInfo.temp_pickup != null ? `. Lúc nhận: ${o.coldInfo.temp_pickup} °C` : ''}</div>
      ) : null}
      {(o.coldInfo?.alerts || []).map((a, i) => <div key={'c' + i} className="gh-note warn" data-gh="cold-alert"><Icon name="alert-triangle" size={18} /><span>{a.message}</span></div>)}
      {(r.warnings || []).map((w, i) => <div key={'w' + i} className="gh-note warn"><Icon name="alert-triangle" size={18} /><span>{w.message}</span></div>)}
      {(r.blocks || []).map((w, i) => <div key={'b' + i} className="gh-note bad"><Icon name="alert-triangle" size={18} /><span>{w.message}</span></div>)}
    </div>
  );
}

function Pickup({ o, onDone }) {
  const [seal, setSeal] = useState('');
  const [cold, setCold] = useState(false);
  const [temp, setTemp] = useState('');
  const [tempReason, setTempReason] = useState('');
  const ref = useRef(newClientRef());   // chống bấm trùng: cùng mã thì máy chủ trả lại kết quả cũ
  const [run, busy] = useAction(async () => {
    if (o.hasSeal && !seal) { toast('Quét hoặc gõ mã niêm phong trên gói', true); return undefined; }
    if (o.cold && !cold) { toast('Xác nhận đã có thùng giữ lạnh cho đơn này', true); return undefined; }
    const cf = o.cold ? coldFields({ temp, tempReason }) : { ok: true, body: {} };
    if (!cf.ok) { toast(cf.message, true); return undefined; }
    if (!needNet('Nhận hàng')) return undefined;
    if (!(await ask(`Nhận gói ${o.code} giao cho ${o.recipient || 'người nhận'}? Mã nhận hàng sẽ được gửi tới người nhận.`, { title: 'Xác nhận nhận hàng', ok: 'Đã nhận hàng' }))) return undefined;
    return netCall(() => api(`/api/delivery/${o.id}/pickup`, 'POST', { seal_code: seal, cold_ack: cold, ...cf.body, client_ref: ref.current }), 'Nhận hàng');
  }, { after: (r) => { if (r) { if (r.otp_sent === false) toast(`Đã nhận hàng nhưng chưa gửi được mã cho người nhận: ${r.otp_error} Báo điều phối.`, true); else toast('Đã nhận hàng. Mã nhận hàng đã gửi cho người nhận'); if ((r.warnings || []).some((w) => w.code === 'cold_temp_out')) toast('Nhiệt độ ngoài khoảng 2-8 °C, điều phối đã được báo', true); onDone(); } } });
  return (
    <Section title="Nhận hàng từ quầy dược">
      <div className="gh-card" data-gh="pickup">
        {o.hasSeal ? (
          seal ? (
            <>
              <div className="gh-seal" data-gh="seal">{seal}</div>
              <Btn kind="secondary" icon="refresh" onClick={() => setSeal('')}>Quét lại mã niêm phong</Btn>
            </>
          ) : (
            <>
              <span className="pa-label">Mã niêm phong trên gói</span>
              <Scanner formats={['qr_code', 'code_128']} label="Quét mã niêm phong" placeholder="Hoặc gõ mã niêm phong" onResult={(t) => setSeal(sealOf(t))} />
            </>
          )
        ) : <div className="pa-muted">Gói này không có mã niêm phong.</div>}
        {o.cold ? <Check checked={cold} onChange={setCold}>Tôi đã có thùng giữ lạnh (2-8 °C) cho đơn này</Check> : null}
        {o.cold ? <ColdTemp label="Nhiệt độ thùng lạnh lúc nhận (°C)" temp={temp} setTemp={setTemp} reason={tempReason} setReason={setTempReason} /> : null}
        <Btn icon="check" busy={busy} onClick={run}>Đã nhận hàng, bắt đầu giao</Btn>
      </div>
    </Section>
  );
}

function Transit({ o, cfg, onDone }) {
  const [tabKey, setTabKey] = useState('ok');
  return (
    <>
      <div className="pa-chips wrap" role="tablist">
        <button type="button" role="tab" aria-selected={tabKey === 'ok'} className={'pa-chip' + (tabKey === 'ok' ? ' on' : '')} onClick={() => setTabKey('ok')} data-gh-tab="ok"><span>Giao thành công</span></button>
        <button type="button" role="tab" aria-selected={tabKey === 'fail'} className={'pa-chip' + (tabKey === 'fail' ? ' on' : '')} onClick={() => setTabKey('fail')} data-gh-tab="fail"><span>Không thành công</span></button>
      </div>
      {/* cả hai biểu mẫu luôn có mặt (chỉ ẩn một): đổi tab không mất ảnh/chữ ký đã nhập */}
      <div hidden={tabKey !== 'ok'}><Deliver o={o} cfg={cfg} onDone={onDone} /></div>
      <div hidden={tabKey !== 'fail'}><Fail o={o} cfg={cfg} onDone={onDone} /></div>
    </>
  );
}

function Deliver({ o, cfg, onDone }) {
  const pad = useRef(null);
  const [otp, setOtp] = useState('');
  const [name, setName] = useState(o.recipient);
  const [relation, setRelation] = useState((cfg.relations || [])[0] || '');
  const [refused, setRefused] = useState(false);
  const [ack, setAck] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [paid, setPaid] = useState(false);
  const [temp, setTemp] = useState('');
  const [tempReason, setTempReason] = useState('');
  const ref = useRef(newClientRef());
  const [resend, resending] = useAction(async () => netCall(() => api(`/api/delivery/${o.id}/otp`, 'POST', {}), 'Gửi lại mã'), { after: (r) => { if (r) toast('Đã gửi lại mã nhận hàng'); } });
  const [run, busy] = useAction(async () => {
    const signature = await pad.current?.data();
    const geo = cfg.capture_gps ? await getGeo() : {};
    const b = buildDeliverBody({ otp, name, relation, photo, refused, signature, ack, geo, cold: o.cold, temp, tempReason, clientRef: ref.current }, cfg);
    if (!b.ok) { toast(b.message, true); return undefined; }
    if (o.cod && !paid) { toast(`Xác nhận đã thu đủ ${money(o.cod)}`, true); return undefined; }
    if (!needNet('Giao thành công')) return undefined;
    if (!(await ask(`Xác nhận đã giao gói ${o.code} cho ${name.trim()}${o.cod ? ` và thu ${money(o.cod)}` : ''}? Không sửa được sau khi xác nhận.`, { title: 'Xác nhận đã giao', ok: 'Đã giao' }))) return undefined;
    return netCall(() => api(`/api/delivery/${o.id}/deliver`, 'POST', b.body), 'Giao thành công');
  }, { after: (r) => { if (r) { toast(r.cod_collected ? `Đã giao. Thu hộ ${money(r.cod_collected)}` : 'Đã giao'); if ((r.warnings || []).length) toast('Hàng lạnh: ' + r.warnings.map((w) => w.message).join(' '), true); onDone(); } } });
  return (
    <Section title="Giao thành công">
      <div className="gh-card" data-gh="deliver">
        <div className="gh-step">1. Xác nhận đúng người nhận</div>
        <div className="gh-note"><Icon name="info" size={18} /><span>Gọi tên và hỏi mã nhận hàng 6 số đã gửi tới người nhận ({o.recipient || 'người nhận'}, đơn {o.code}) trước khi đưa thuốc.</span></div>
        <Field label="Mã nhận hàng (6 số)"><OtpInput value={otp} onChange={setOtp} autoFocus={false} /></Field>
        <Btn kind="ghost" icon="refresh" busy={resending} onClick={resend}>Gửi lại mã nhận hàng</Btn>
        <Field label="Tên người nhận"><Input name="recipient_name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Quan hệ với người bệnh"><Select name="relation" value={relation} onChange={(e) => setRelation(e.target.value)} options={cfg.relations || []} /></Field>
        {o.cold ? <ColdTemp label="Nhiệt độ thùng lạnh lúc giao (°C)" temp={temp} setTemp={setTemp} reason={tempReason} setReason={setTempReason} /> : null}
        <div className="gh-step">2. Ảnh gói hàng</div>
        <div className="gh-note"><Icon name="camera" size={18} /><span>{cfg.photo_guidance}</span></div>
        {!refused ? <Photo label="Ảnh gói hàng tại nơi nhận (không cần chụp mặt)" value={photo} onChange={setPhoto} /> : null}
        <Check checked={refused} onChange={(v) => { setRefused(v); if (v) { setPhoto(null); setAck(false); } }}>Người nhận từ chối chụp ảnh (bắt buộc mã nhận hàng và chữ ký)</Check>
        {!refused ? (
          <>
            <div className="pa-muted">{cfg.notice}</div>
            <Check checked={ack} onChange={setAck}>Tôi đã báo cho người nhận về việc chụp ảnh (mục đích, thời hạn lưu {cfg.photo_retention_days} ngày)</Check>
          </>
        ) : null}
        <div className="gh-step">3. Chữ ký người nhận{refused ? ' (bắt buộc)' : cfg.require_signature ? '' : ' (không bắt buộc)'}</div>
        <SignPad ref={pad} />
        <Btn kind="ghost" icon="x" onClick={() => pad.current?.clear()}>Xóa chữ ký</Btn>
        {o.cod ? (
          <>
            <div className="gh-step">4. Thu hộ</div>
            <div className="gh-cod">{money(o.cod)}</div>
            <Check checked={paid} onChange={setPaid}>Tôi đã thu đủ {money(o.cod)} của người nhận</Check>
          </>
        ) : null}
        <Btn icon="check" busy={busy} onClick={run} data-gh-submit="deliver">Xác nhận đã giao</Btn>
      </div>
    </Section>
  );
}

function Fail({ o, cfg, onDone }) {
  const reasons = Object.entries(cfg.fail_reasons || {});
  const [reason, setReason] = useState(reasons[0]?.[0] || '');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState(null);
  const [queued, setQueued] = useState(false);
  const ref = useRef(newClientRef());   // gửi lại từ hàng chờ cùng client_ref: máy chủ trả kết quả cũ thay vì 409
  const [run, busy] = useAction(async () => {
    const geo = cfg.capture_gps ? await getGeo() : {};
    const b = buildFailBody({ reason, note, photo, geo, clientRef: ref.current }, cfg);
    if (!b.ok) { toast(b.message, true); return undefined; }
    if (!(await ask(`Báo giao không thành công đơn ${o.code}? Lý do: ${cfg.fail_reasons[reason]}.`, { title: 'Giao không thành công', ok: 'Báo không thành công', danger: true }))) return undefined;
    // Xếp hàng được: máy chủ từ chối bản trùng bằng 409 (đơn không còn "đang giao"). Key chống gửi trùng trên máy.
    return send({ method: 'POST', url: `/api/delivery/${o.id}/fail`, body: b.body, label: `Giao không thành công - ${o.code}`, key: `gh:fail:${o.id}` });
  }, { after: (r) => {
    if (!r) return;
    if (r.queued) { setQueued(true); toast('Đã lưu trên máy, sẽ gửi khi có mạng'); return; }   // ở lại: mất mạng thì danh sách không tải được
    toast(r.data?.attempts_left ? `Đã ghi nhận. Còn ${r.data.attempts_left} lần giao lại` : 'Đã ghi nhận. Hết số lần giao');
    onDone();
  } });
  return (
    <Section title="Giao không thành công">
      <div className="gh-card" data-gh="fail">
        {queued ? (
          <>
            <div className="gh-queued" data-gh="queued">Đã lưu trên máy, sẽ gửi khi có mạng. Không cần báo lại.</div>
            <Btn kind="secondary" icon="arrow-left" onClick={() => go('gh_list')}>Về danh sách đơn</Btn>
          </>
        ) : null}
        <div hidden={queued}>
        <Field label="Lý do"><Select name="reason" value={reason} onChange={(e) => setReason(e.target.value)} options={reasons} /></Field>
        <Field label={reason === 'other' ? 'Ghi rõ lý do' : 'Ghi chú (không bắt buộc)'}><Textarea name="fail_note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Photo name="fail_photo" label="Ảnh hiện trường (gói hàng, địa điểm; không cần chụp mặt)" value={photo} onChange={setPhoto} />
        <div className="pa-muted">Mất mạng: báo này được lưu trên máy và tự gửi khi có mạng.</div>
        <Btn kind="danger" icon="x" busy={busy} onClick={run} data-gh-submit="fail">Báo giao không thành công</Btn>
        </div>
      </div>
    </Section>
  );
}
