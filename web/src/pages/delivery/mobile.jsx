// Giao diện điện thoại (390 px) cho người giao hàng (dl_ship) và đối tác vận chuyển (dl_partner), thay public/modules/dl_mobile.js:
// danh sách đơn, chi tiết, nhận hàng, giao (ảnh gói hàng, chữ ký, mã nhận hàng), giao thất bại, thu hộ và nộp tiền.
// Ảnh chụp là ẢNH KIỆN HÀNG làm bằng chứng, không chụp mặt người nhận. GPS chỉ lấy khi cấu hình capture_gps bật (mặc định tắt).
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useApi, useInterval } from '../../lib/hooks.js';
import { date, money, today } from '../../lib/format.js';
import { Async, Button, Empty, Icon, Select, toast } from '../../ui/index.js';
import { DlTag, PhotoInput, SignPad, Timeline, getGeo, mapUrl, telUrl } from './common.jsx';
import { COLD_MAX, COLD_MIN, newClientRef, parseTemp, tempOut } from '../../staff/gh/core.js';
import s from './delivery.module.css';

const cx = (...a) => a.filter(Boolean).join(' ');
// GT-25: ô nhiệt độ hàng lạnh. Trả [phần giao diện, kiểm tra()]; kiểm tra() trả { temp_c, temp_reason? } hoặc null (đã báo lỗi bằng toast).
function useColdTemp(label) {
  const [temp, setTemp] = useState(''), [why, setWhy] = useState('');
  const t = parseTemp(temp), out = t.ok && tempOut(t.value);
  const node = (
    <div data-gh="cold-temp">
      <label className={s.field}>{label}
        <input name="temp_c" inputMode="decimal" autoComplete="off" placeholder="Ví dụ 5.5" value={temp} onChange={(e) => setTemp(e.target.value)} />
      </label>
      {temp && !t.ok && <div className={s.note}>{t.message}</div>}
      {out && (
        <>
          <div className={s.note}><Icon name="alert-triangle" size={18} /> {t.value} °C ngoài khoảng {COLD_MIN}-{COLD_MAX} °C. Điều phối sẽ được báo. Ghi lý do bên dưới.</div>
          <label className={s.field}>Lý do nhiệt độ ngoài khoảng (bắt buộc)<input name="temp_reason" maxLength={300} autoComplete="off" value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        </>
      )}
    </div>
  );
  const check = () => {
    if (!t.ok) { toast(t.message, true); return null; }
    if (out && why.trim().length < 3) { toast(`Nhiệt độ ${t.value} °C ngoài ${COLD_MIN}-${COLD_MAX} °C: ghi lý do`, true); return null; }
    return { temp_c: t.value, ...(out ? { temp_reason: why.trim() } : {}) };
  };
  return [node, check];
}

// api đã báo lỗi bằng toast: ở đây chỉ trả null để dừng
const call = async (fn) => { try { return await fn(); } catch { return null; } };

export default function Mobile({ listUrl }) {
  const cfg = useApi('/api/delivery/config/public');
  const [tab, setTab] = useState('orders');
  const [openId, setOpenId] = useState(null);
  return (
    <Async state={cfg}>
      {(c) => (
        <div className={s.wrap}>
          {!openId && (
            <div className={s.tabs} role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'orders'} className={cx(tab === 'orders' && 'on')} onClick={() => setTab('orders')}><Icon name="truck" size={18} /> Đơn giao</button>
              <button type="button" role="tab" aria-selected={tab === 'cod'} className={cx(tab === 'cod' && 'on')} onClick={() => setTab('cod')}><Icon name="banknote" size={18} /> Thu hộ</button>
            </div>
          )}
          {openId
            ? <Detail id={openId} cfg={c} onBack={() => { setTab('orders'); setOpenId(null); }} />
            : tab === 'cod' ? <Cod /> : <Orders listUrl={listUrl} onOpen={setOpenId} />}
        </div>
      )}
    </Async>
  );
}

function OrderCard({ x, onOpen }) {
  return (
    <div className={cx(s.card, s.tap, x.overdue && s.late, x.requires_cold && s.cold)} role="button" tabIndex={0}
      onClick={() => onOpen(x.id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(x.id); }}>
      <div className={s.head}>
        <strong>{x.code}</strong><DlTag status={x.status} />
        {x.requires_cold && <span className="tag">Giữ lạnh</span>}
        {x.overdue && <span className="tag bad">Quá hạn</span>}
        <span className={cx(s.money, s.right)}>{x.cod_amount ? 'Thu ' + money(x.cod_amount) : ''}</span>
      </div>
      <div className={s.sub}><Icon name="user" size={18} /> {x.recipient_name || ''} · {x.recipient_phone || ''}</div>
      <div className={s.sub}><Icon name="map-pin" size={18} /> {x.address || '(chưa có địa chỉ)'}</div>
    </div>
  );
}

function Orders({ listUrl, onOpen }) {
  const st = useApi(listUrl);
  useInterval(st.reload, 60000);
  return (
    <Async state={st}>
      {(rows) => {
        const act = rows.filter((x) => ['assigned', 'in_transit', 'failed'].includes(x.status));
        const done = rows.filter((x) => ['delivered', 'returned'].includes(x.status));
        return (
          <>
            {act.length ? act.map((x) => <OrderCard key={x.id} x={x} onOpen={onOpen} />) : <div className={s.card}><Empty text="Chưa có đơn nào cần giao" icon="truck" /></div>}
            {done.length > 0 && (
              <>
                <h3 style={{ margin: '14px 2px 6px', fontSize: 14 }}>Đã xong hôm nay</h3>
                {done.map((x) => <OrderCard key={x.id} x={x} onOpen={onOpen} />)}
              </>
            )}
          </>
        );
      }}
    </Async>
  );
}

function Detail({ id, cfg, onBack }) {
  const st = useApi('/api/delivery/' + id);
  return (
    <>
      <Button variant="ghost" icon="arrow-left" onClick={onBack} style={{ marginBottom: 8 }}>Danh sách đơn</Button>
      <Async state={st}>
        {(r) => {
          const d = r.delivery;
          return (
            <div data-detail={id}>
              <div className={s.card}>
                <div className={s.head}>
                  <strong>{d.code}</strong><DlTag status={d.status} />
                  {d.overdue && <span className="tag bad">Quá hạn</span>}
                  <span className={cx('muted', s.right)}>Lần giao {d.attempts}/{d.max_attempts}</span>
                </div>
                <div className={s.sub}><b>{d.recipient_name || ''}</b> · {d.recipient_phone || ''}</div>
                <div className={s.sub}>{d.address || ''}</div>
                {d.note && <div className={s.sub}>Ghi chú: {d.note}</div>}
                {d.cod_amount ? <div className={s.money} style={{ fontSize: 18, marginTop: 6 }}>Thu hộ: {money(d.cod_amount)}</div> : <div className={s.sub}>Không thu tiền</div>}
                {d.scheduled_at && <div className={s.sub}>Hẹn giao: {date(d.scheduled_at)}</div>}
                <div className={s.btns}>
                  <a className={s.linkbtn} href={telUrl(d.recipient_phone)}><Icon name="phone" size={18} /> Gọi người nhận</a>
                  <a className={s.linkbtn} href={mapUrl(d.address)} target="_blank" rel="noopener"><Icon name="map-pin" size={18} /> Chỉ đường</a>
                </div>
                {r.warnings.map((w, i) => <div key={'w' + i} className={cx(s.note, s.info)}><Icon name="alert-triangle" size={18} /> {w.message}</div>)}
                {r.blocks.map((w, i) => <div key={'b' + i} className={cx(s.note, s.bad)}>{w.message}</div>)}
              </div>
              {d.status === 'assigned' && <PickupForm d={d} onDone={st.reload} />}
              {d.status === 'in_transit' && <TransitForm d={d} cfg={cfg} onDone={st.reload} />}
              {d.status === 'failed' && (
                <div className={s.note}>{d.attempts >= d.max_attempts
                  ? 'Đã hết số lần giao. Điều phối sẽ cho hoàn thuốc về kho.'
                  : 'Đơn chờ điều phối quyết định giao lại hoặc hoàn về kho.'}</div>
              )}
              {d.status === 'delivered' && (
                <div className={cx(s.note, s.info)}>Đã giao {date(d.delivered_at)}.{d.cod_amount ? ' Nhớ nộp tiền thu hộ ở mục Thu hộ.' : ''}</div>
              )}
              <div className={s.card} style={{ marginTop: 10 }}><h3>Lịch sử</h3><Timeline events={r.events} /></div>
            </div>
          );
        }}
      </Async>
    </>
  );
}

function PickupForm({ d, onDone }) {
  const [seal, setSeal] = useState('');
  const [cold, setCold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tempNode, tempCheck] = useColdTemp('Nhiệt độ thùng lạnh lúc nhận (°C)');
  const ref = useRef(newClientRef());
  const pick = async () => {
    const tc = d.requires_cold ? tempCheck() : {};
    if (!tc) return;
    setBusy(true);
    const r = await call(() => api(`/api/delivery/${d.id}/pickup`, 'POST', { seal_code: seal, cold_ack: cold, ...tc, client_ref: ref.current }));
    setBusy(false);
    if (r) { toast('Đã gửi mã nhận hàng cho người nhận'); onDone(); }
  };
  return (
    <div className={s.card}>
      <h3>Nhận hàng từ quầy dược</h3>
      {d.has_seal && (
        <label className={s.field}>Mã niêm phong trên gói
          <input name="seal" autoComplete="off" autoCapitalize="characters" value={seal} onChange={(e) => setSeal(e.target.value)} />
        </label>
      )}
      {d.requires_cold && (
        <label className={s.check}><input type="checkbox" name="cold" checked={cold} onChange={(e) => setCold(e.target.checked)} /> Tôi đã có thùng giữ lạnh (2-8 °C) cho đơn này</label>
      )}
      {d.requires_cold && tempNode}
      <div className={s.btns}><Button variant="pri" icon="check" busy={busy} onClick={pick}>Đã nhận hàng, bắt đầu giao</Button></div>
    </div>
  );
}

function TransitForm({ d, cfg, onDone }) {
  const [otp, setOtp] = useState('');
  const [name, setName] = useState(d.recipient_name || '');
  const [rel, setRel] = useState(cfg.relations[0] || '');
  const [refuse, setRefuse] = useState(false);
  const [ack, setAck] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [reason, setReason] = useState(Object.keys(cfg.fail_reasons)[0] || '');
  const [fnote, setFnote] = useState('');
  const [fphoto, setFphoto] = useState(null);
  const [busy, setBusy] = useState('');
  const pad = useRef(null);
  const [tempNode, tempCheck] = useColdTemp('Nhiệt độ thùng lạnh lúc giao (°C)');
  const dref = useRef(newClientRef()), fref = useRef(newClientRef());   // client_ref: bấm trùng / gửi lại thì máy chủ trả kết quả cũ

  const resend = async () => { if (await call(() => api(`/api/delivery/${d.id}/otp`, 'POST', {}))) toast('Đã gửi lại mã nhận hàng'); };
  const deliver = async () => {
    if (!refuse && !photo) return toast('Cần chụp ảnh gói hàng bằng camera, hoặc chọn người nhận từ chối chụp', true);
    if (!/^\d{6}$/.test(otp.trim())) return toast('Nhập mã nhận hàng 6 số', true);
    if (refuse && pad.current.empty()) return toast('Người nhận từ chối chụp: cần chữ ký', true);
    if (!refuse && !ack) return toast('Cần báo cho người nhận về việc chụp ảnh', true);
    const tc = d.requires_cold ? tempCheck() : {};
    if (!tc) return;
    setBusy('ok');
    const g = cfg.capture_gps ? await getGeo() : {};
    const r = await call(() => api(`/api/delivery/${d.id}/deliver`, 'POST', {
      otp: otp.trim(), recipient_name: name, relation: rel, photo: refuse ? null : photo, photo_refused: refuse,
      signature: pad.current.data(), notice_ack: !refuse, ...tc, ...g, client_ref: dref.current,
    }));
    setBusy('');
    if (r) { toast(r.cod_collected ? `Đã giao. Thu hộ ${money(r.cod_collected)}` : 'Đã giao'); onDone(); }
  };
  const fail = async () => {
    if (!fphoto) return toast('Cần chụp ảnh hiện trường', true);
    setBusy('bad');
    const g = cfg.capture_gps ? await getGeo() : {};
    const r = await call(() => api(`/api/delivery/${d.id}/fail`, 'POST', { reason, note: fnote, photo: fphoto, ...g, client_ref: fref.current }));
    setBusy('');
    if (r) { toast(r.attempts_left ? `Đã ghi nhận. Còn ${r.attempts_left} lần giao lại` : 'Đã ghi nhận. Hết số lần giao'); onDone(); }
  };

  return (
    <>
      <div className={s.card}>
        <h3><Icon name="check" size={18} /> Giao thành công</h3>
        <div className={cx(s.note, s.info)}>Mã nhận hàng 6 số đã gửi tới người nhận. Hỏi người nhận mã này trước khi đưa thuốc.</div>
        <label className={s.field}>Mã nhận hàng (6 số)
          <input className={s.otp} name="otp" inputMode="numeric" maxLength={6} autoComplete="one-time-code" placeholder="••••••" value={otp} onChange={(e) => setOtp(e.target.value)} />
        </label>
        <div className={s.btns} style={{ marginTop: 6 }}><Button variant="ghost" icon="refresh" onClick={resend}>Gửi lại mã</Button></div>
        {d.requires_cold && tempNode}
        <label className={s.field}>Tên người nhận<input name="name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className={s.field}>Quan hệ với người bệnh
          <Select name="rel" value={rel} onChange={(e) => setRel(e.target.value)} options={cfg.relations} />
        </label>
        <div className={cx(s.note, s.info)}><Icon name="camera" size={18} /> {cfg.photo_guidance}</div>
        {!refuse && <PhotoInput label="Ảnh gói hàng tại nơi nhận (chụp bằng camera, không cần chụp mặt)" value={photo} onChange={setPhoto} />}
        <label className={s.check}><input type="checkbox" name="refuse" checked={refuse} onChange={(e) => setRefuse(e.target.checked)} /> Người nhận từ chối chụp ảnh (bắt buộc mã nhận hàng và chữ ký)</label>
        <div className={s.field}>
          <span>Chữ ký người nhận{refuse ? ' (bắt buộc)' : cfg.require_signature ? '' : ' (không bắt buộc)'}</span>
          <SignPad ref={pad} />
        </div>
        <div className={s.btns} style={{ marginTop: 6 }}><Button variant="ghost" icon="x" onClick={() => pad.current.clear()}>Xóa chữ ký</Button></div>
        <div className={s.note}><Icon name="camera" size={18} /> {cfg.notice}</div>
        <label className={s.check}><input type="checkbox" name="ack" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Tôi đã thông báo cho người nhận việc chụp ảnh (mục đích, thời hạn lưu {cfg.photo_retention_days} ngày)</label>
        <div className={s.btns}><Button variant="pri" icon="check" busy={busy === 'ok'} disabled={!!busy} onClick={deliver}>Xác nhận đã giao</Button></div>
      </div>
      <div className={s.card}>
        <h3><Icon name="alert-triangle" size={18} /> Giao không thành công</h3>
        <label className={s.field}>Lý do
          <Select name="reason" value={reason} onChange={(e) => setReason(e.target.value)} options={cfg.fail_reasons} />
        </label>
        <label className={s.field}>Ghi chú<textarea name="fnote" maxLength={500} value={fnote} onChange={(e) => setFnote(e.target.value)} /></label>
        <PhotoInput label="Ảnh hiện trường (gói hàng, địa điểm; không cần chụp mặt)" value={fphoto} onChange={setFphoto} />
        <div className={s.btns}><Button variant="danger" icon="x" busy={busy === 'bad'} disabled={!!busy} onClick={fail}>Báo giao không thành công</Button></div>
      </div>
    </>
  );
}

function Cod() {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const st = useApi(`/api/delivery/cod?from=${from}&to=${to || from}`);
  const [busy, setBusy] = useState(false);
  const submit = async (c) => {
    setBusy(true);
    const r = await call(() => api('/api/delivery/cod/handover', 'POST', { from: c.from, to: c.to }));
    setBusy(false);
    if (r) { toast('Đã tạo phiếu nộp tiền, chờ thu ngân xác nhận'); st.reload(); }
  };
  const hv = { received: ['ok', 'Đã nhận'], disputed: ['bad', 'Tranh chấp'] };
  return (
    <>
      <div className={s.card}>
        <div className={s.dates}>
          <label className={s.field}>Từ ngày<input type="date" name="cfrom" value={from} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} /></label>
          <label className={s.field}>Đến ngày<input type="date" name="cto" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      </div>
      <Async state={st}>
        {(c) => (
          <>
            <div className={s.sum}>
              <div><b>{money(c.collected)}</b><span>Đã thu</span></div>
              <div><b>{money(c.handed)}</b><span>Đã nộp</span></div>
              <div><b>{money(c.pending)}</b><span>Chưa nộp</span></div>
            </div>
            <div className={s.card}>
              {c.rows.length ? c.rows.map((x) => (
                <div className={s.line} key={x.delivery_id}>
                  <span style={{ flex: 1 }}>{x.code} · {x.recipient_name || ''}</span>
                  <b>{money(x.amount)}</b>
                  {x.handed ? <span className="tag ok">Đã nộp</span> : <span className="tag warn">Chưa nộp</span>}
                </div>
              )) : <Empty text="Không có khoản thu hộ trong khoảng này" icon="banknote" />}
              {c.pending > 0 && (
                <div className={s.btns}><Button variant="pri" icon="banknote" busy={busy} onClick={() => submit(c)}>Nộp {money(c.pending)} cho thu ngân</Button></div>
              )}
            </div>
            {c.handovers.length > 0 && (
              <div className={s.card}>
                <h3>Phiếu nộp gần đây</h3>
                {c.handovers.slice(0, 8).map((h) => (
                  <div className={s.line} key={h.id}>
                    <span style={{ flex: 1 }}>{h.code} · {date(h.created_at)}</span>
                    <b>{money(h.amount)}</b>
                    <span className={cx('tag', hv[h.status]?.[0] || 'warn')}>{hv[h.status]?.[1] || 'Chờ nhận'}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </Async>
    </>
  );
}
