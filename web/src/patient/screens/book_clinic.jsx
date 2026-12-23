// Đặt khám tại một phòng khám: chi nhánh -> bác sĩ -> ngày -> giờ trống -> lý do/triệu chứng -> đồng ý -> xác nhận -> màn hình thành công.
//   #book_clinic?code=PK001[&doctor_id=5][&followup=12]   (followup: đặt lịch tái khám, mở từ màn hình tái khám)
import { useEffect, useMemo, useState } from 'react';
import { papi, usePapi, useAct, useProfile, openFile, go, whenText, ApiError } from '../lib.js';
import { Screen, Load, Btn, Card, Field, Textarea, Check, Sheet, Svg, Empty, Spinner, Select, Icon } from '../ui.jsx';
import { dm, hm, isoDay, wdShort, StatusBadge } from '../dk/common.jsx';

export const tab = 'book';

function Step({ n, title, off, children }) {
  return (
    <section className={'dk-step' + (off ? ' off' : '')} aria-disabled={off || undefined}>
      <div className="dk-step-h"><span className="dk-step-n" aria-hidden="true">{n}</span>{title}</div>
      {off ? null : children}
    </section>
  );
}

export default function BookClinic({ params }) {
  const profile = useProfile();
  const code = params.code || '';
  const info = usePapi(code ? `/clinics/${encodeURIComponent(code)}?profile_id=${profile?.id ?? ''}` : null);
  const [done, setDone] = useState(null);
  if (!code) return <Screen title="Đặt khám" back="book"><Empty icon="building" title="Chưa chọn phòng khám" action={<Btn onClick={() => go('book')}>Chọn phòng khám</Btn>} /></Screen>;
  return (
    <Screen title={info.data?.name || 'Đặt khám'} back="book">
      {done ? <Success r={done} code={code} profile={profile} />
        : (
          <Load s={info}>
            {(d) => !d.booking_enabled
              ? <Empty icon="phone" title="Phòng khám tạm ngừng nhận đặt lịch qua app" text={d.reason || 'Vui lòng gọi điện cho phòng khám để đặt lịch.'} />
              : <Form info={d} code={code} params={params} profile={profile} reload={info.reload} onDone={setDone} />}
          </Load>
        )}
    </Screen>
  );
}

// Phòng khám không cho chọn bác sĩ (mặc định): chỉ chọn ngày giờ, phòng khám tự xếp bác sĩ còn trống.
// Cho chọn bác sĩ: chọn ngày rồi chọn bác sĩ; bác sĩ bận (hết giờ trống ngày đó) bị khóa, chọn người khác hoặc "Bác sĩ nào cũng được".
const ANY = 'any';
function Form({ info, code, params, profile, reload, onDone }) {
  const followup = params.followup || '';
  const choose = !!info.choose_doctor;
  const branches = info.branches || [];
  const [branch, setBranch] = useState(() => (branches.length === 1 ? branches[0].id : ''));
  const doctors = useMemo(() => (info.doctors || []).filter((d) => !branch || d.branch_id === Number(branch)), [info.doctors, branch]);
  const [doctor, setDoctor] = useState(() => (!choose ? ANY : params.doctor_id && (info.doctors || []).some((d) => String(d.id) === String(params.doctor_id)) ? Number(params.doctor_id) : null));
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState('');
  const [busyNote, setBusyNote] = useState('');
  const [reason, setReason] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [agree, setAgree] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const nDays = Math.min(info.days_ahead || 30, 14);
  const days = useMemo(() => Array.from({ length: nDays }, (_, i) => isoDay(i)), [nDays]);
  const base = `/clinics/${encodeURIComponent(code)}/slots?date=${date}${branch ? '&branch_id=' + branch : ''}`;
  const avail = usePapi(date ? base : null);   // giờ còn bác sĩ trống; khi cho chọn kèm doctors: [{ id, free }]
  const picked = typeof doctor === 'number';
  const mine = usePapi(choose && date && picked ? `/clinics/${encodeURIComponent(code)}/slots?doctor_id=${doctor}&date=${date}` : null);
  const slots = picked ? mine : avail;
  const freeOf = useMemo(() => Object.fromEntries((avail.data?.doctors || []).map((x) => [x.id, x.free])), [avail.data]);
  const nameOf = (id) => (info.doctors || []).find((d) => d.id === id)?.full_name || 'Bác sĩ';

  useEffect(() => { if (picked && !doctors.some((d) => d.id === doctor)) { setDoctor(choose ? null : ANY); setSlot(''); } }, [doctors, doctor, picked, choose]);
  useEffect(() => { setSlot(''); }, [doctor, date, branch]);
  useEffect(() => { setBusyNote(''); }, [date, branch]);
  // Bác sĩ đã chọn bận cả ngày đó: bỏ chọn và báo để chọn người khác
  useEffect(() => {
    if (choose && picked && avail.data?.doctors && freeOf[doctor] === 0) { setBusyNote(`${nameOf(doctor)} bận ngày ${dm(date)}. Hãy chọn bác sĩ khác hoặc ngày khác.`); setDoctor(null); }
  }, [choose, picked, doctor, freeOf, avail.data, date]);   // eslint-disable-line react-hooks/exhaustive-deps

  const [submit, busy] = useAct(async () => {
    try {
      return await papi(`/clinics/${encodeURIComponent(code)}/book`, 'POST', {
        profile_id: profile.id, doctor_id: picked ? doctor : undefined, start_at: slot, branch_id: branch || undefined, reason: reason.trim(), symptoms: symptoms.trim(),
        followup_id: followup || undefined, consent_version: info.consent.version,
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { setAgree(false); setSlot(''); reload(); avail.reload(); if (picked) mine.reload(); }   // đồng ý đổi, bác sĩ vừa bận, hoặc giờ vừa có người đặt: tải lại để chọn lại
      throw e;
    }
  }, { after: (r) => { if (r) onDone(r); } });

  const ready = date && slot && agree && !busy && doctor != null;
  let n = 0;
  const no = () => String(++n);
  return (
    <div className="pa-stack">
      <Card tone="brand">
        <div className="pa-row-between">
          <span>Đặt cho: <b>{profile?.full_name}</b>{profile && !profile.is_self ? ` (${profile.relation_label})` : ''}</span>
          {followup ? <span>Tái khám</span> : null}
        </div>
        {info.linked === false ? <p className="pa-muted" style={{ marginTop: 6 }}>Hồ sơ này chưa liên kết với phòng khám. Khi đến khám, lễ tân sẽ đối chiếu giấy tờ và liên kết giúp bạn.</p> : null}
      </Card>

      {branches.length > 1 && (
        <Step n={no()} title="Chọn chi nhánh">
          <Select aria-label="Chi nhánh" placeholder="Tất cả chi nhánh" value={branch} onChange={(e) => setBranch(e.target.value)}
            options={branches.map((b) => ({ value: b.id, label: b.name + (b.address ? ' · ' + b.address : '') }))} />
        </Step>
      )}

      <Step n={no()} title="Chọn ngày">
        <div className="dk-days" role="listbox" aria-label="Ngày khám">
          {days.map((d) => (
            <button type="button" role="option" aria-selected={date === d} key={d} className={'pa-chip' + (date === d ? ' on' : '')} onClick={() => setDate(d)}>
              <span>{dm(d)}</span><small>{d === isoDay(0) ? 'Hôm nay' : wdShort(d)}</small>
            </button>
          ))}
        </div>
        {info.days_ahead > nDays ? <Field label="Hoặc chọn ngày khác"><input className="pa-input" type="date" min={isoDay(0)} max={isoDay(info.days_ahead)} value={date} onChange={(e) => setDate(e.target.value)} /></Field> : null}
      </Step>

      {choose && (
        <Step n={no()} title="Chọn bác sĩ" off={!date}>
          {busyNote ? <p className="pa-err" role="alert" data-busy-note="1">{busyNote}</p> : null}
          {!doctors.length ? <Empty icon="stethoscope" title="Chưa có bác sĩ nhận đặt lịch" /> : (
            <div className="dk-doctors" role="listbox" aria-label="Bác sĩ">
              <button type="button" role="option" aria-selected={doctor === ANY} className={'dk-doc' + (doctor === ANY ? ' on' : '')} data-doctor="any" onClick={() => { setDoctor(ANY); setBusyNote(''); }}>
                <span className="pa-item-ic"><Icon name="users" size={20} /></span>
                <span><b>Bác sĩ nào cũng được</b><small>Phòng khám xếp bác sĩ còn trống</small></span>
              </button>
              {doctors.map((d) => {
                const free = freeOf[d.id], off = avail.data?.doctors ? !free : false;
                return (
                  <button type="button" role="option" aria-selected={doctor === d.id} aria-disabled={off || undefined} disabled={off} key={d.id} data-doctor={d.id}
                    className={'dk-doc' + (doctor === d.id ? ' on' : '') + (off ? ' busy' : '')} onClick={() => { setDoctor(d.id); setBusyNote(''); }}>
                    <span className="pa-item-ic"><Icon name="stethoscope" size={20} /></span>
                    <span>
                      <b>{d.full_name}</b>
                      <small>{off ? 'Bận ngày này' : free ? `Còn ${free} khung giờ trống` : ''}{branches.length > 1 ? ((off || free ? ' · ' : '') + (branches.find((b) => b.id === d.branch_id)?.name || '')) : ''}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Step>
      )}

      <Step n={no()} title="Chọn giờ" off={!date || doctor == null}>
        {slots.loading && slots.data === undefined ? <Spinner label="Đang tìm giờ trống..." />
          : slots.error ? <p className="pa-err" role="alert">{slots.error.message}</p>
            : !slots.data?.slots.length ? <Empty icon="clock" title="Hết giờ trống trong ngày này" text={choose ? 'Chọn ngày khác hoặc bác sĩ khác.' : 'Chọn ngày khác.'} />
              : (
                <div className="dk-slots" role="listbox" aria-label="Giờ trống">
                  {slots.data.slots.map((s) => (
                    <button type="button" role="option" aria-selected={slot === s} key={s} className={'pa-chip' + (slot === s ? ' on' : '')} onClick={() => setSlot(s)}>{hm(s)}</button>
                  ))}
                </div>
              )}
        {!choose && slots.data?.slots.length ? <p className="pa-fine">Phòng khám sẽ xếp bác sĩ còn trống vào giờ bạn chọn.</p> : null}
      </Step>

      <Step n={no()} title="Lý do khám (không bắt buộc)" off={!slot}>
        <Field label="Lý do khám" hint="Chỉ phòng khám xem được. Không gửi qua tin nhắn."><Textarea maxLength={150} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: đau khớp gối, khám sức khỏe..." /></Field>
        <Field label="Triệu chứng"><Textarea maxLength={150} rows={2} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} placeholder="Ví dụ: đau về đêm, tê chân..." /></Field>
        <Check checked={agree} onChange={setAgree}>Tôi đã đọc và đồng ý cho phòng khám xử lý dữ liệu để đặt lịch khám. <button type="button" className="pa-btn k-ghost" onClick={() => setShowConsent(true)} style={{ minHeight: 0, padding: 0, textDecoration: 'underline' }}>Đọc nội dung</button></Check>
      </Step>

      <div className="pa-sticky-foot">
        <Btn block busy={busy} disabled={!ready} icon="calendar-check" onClick={() => submit()}>Xác nhận đặt lịch</Btn>
      </div>
      {!ready && !busy && slot && !agree ? <p className="pa-fine" role="status">Cần đồng ý xử lý dữ liệu để đặt lịch.</p> : null}

      <Sheet open={showConsent} title="Đồng ý xử lý dữ liệu" onClose={() => setShowConsent(false)} footer={<Btn onClick={() => { setAgree(true); setShowConsent(false); }}>Tôi đồng ý</Btn>}>
        <pre className="dk-consent">{info.consent.text}</pre>
        <p className="pa-fine">Phiên bản {info.consent.version}</p>
      </Sheet>
    </div>
  );
}

function Success({ r, code, profile }) {
  return (
    <div className="pa-stack">
      <Card tone={r.status === 'pending' ? 'warn' : 'ok'}>
        <div className="dk-ok">
          <h2 style={{ margin: 0 }}>{r.status === 'pending' ? 'Đã gửi yêu cầu đặt lịch' : 'Đặt lịch thành công'}</h2>
          <StatusBadge status={r.status} />
          <b>{whenText(r.start_at)}</b>
          <span>{r.doctor_name}{r.branch_name ? ' · ' + r.branch_name : ''}</span>
          {r.status === 'pending' ? <p className="pa-muted">{r.flag ? 'Bạn có nhiều lần vắng mặt trước đó, phòng khám sẽ gọi điện xác nhận.' : 'Phòng khám sẽ xác nhận lịch của bạn.'}</p> : null}
          <Svg html={r.qr_svg} label="Mã QR check-in" />
          <div className="dk-code" aria-label="Mã lịch hẹn">{r.code}</div>
          <p className="pa-muted">Đưa mã QR này cho lễ tân khi đến khám để check-in.</p>
        </div>
      </Card>
      {r.linked === false ? <p className="dk-note">Lễ tân sẽ đối chiếu giấy tờ và liên kết hồ sơ với tài khoản app khi bạn đến khám.</p> : null}
      <div className="pa-stack">
        <Btn block kind="secondary" icon="calendar-plus" onClick={() => openFile(`/appointments/${r.code}/ics?tenant_code=${encodeURIComponent(code)}&profile_id=${profile.id}`, `lich-hen-${r.code}.ics`)}>Thêm vào lịch điện thoại</Btn>
        <Btn block onClick={() => go('appointment', { tenant: code, code: r.code })}>Xem lịch hẹn</Btn>
        <Btn block kind="ghost" onClick={() => go('home')}>Về trang chủ</Btn>
      </div>
    </div>
  );
}
