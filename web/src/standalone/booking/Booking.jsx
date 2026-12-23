import { useEffect, useState } from 'react';
import { pubCall, clinicCode, sizeSvg } from '../common/pub.js';
import { formData } from '../../lib/form.js';
import { toast, confirmBox } from '../../ui/index.js';

// Chỉ gọi /api/public/booking/*. Nhận ?clinic=MÃ; mã đi kèm mọi API qua header X-Clinic và tham số ?clinic=.
const clinic = clinicCode(true);
const base = pubCall(clinic);
const api = (u, m, b) => base(clinic ? u + (u.includes('?') ? '&' : '?') + 'clinic=' + encodeURIComponent(clinic) : u, m, b);
const STATUS = { pending: 'Chờ phòng khám xác nhận', confirmed: 'Đã xác nhận', cancelled: 'Đã huỷ', done: 'Đã khám', no_show: 'Vắng mặt', checked_in: 'Đã check-in' };

function Lookup({ initCode = '' }) {
  const [code, setCode] = useState(initCode);
  const [phone, setPhone] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (initCode) setCode(initCode); }, [initCode]);

  const find = async (e) => {
    e?.preventDefault(); setErr(''); setBusy(true);
    const r = await api('/api/public/booking/lookup', 'POST', { code: code.trim(), phone: phone.trim() });
    setBusy(false);
    if (!r.ok) { setRes(null); setErr(r.data.error || 'Không tìm thấy lịch hẹn'); return; }
    setRes(r.data);
  };
  const cancel = async () => {
    if (!(await confirmBox('Huỷ lịch hẹn này?', { danger: true, okText: 'Huỷ lịch', title: 'Huỷ lịch hẹn' }))) return;
    setBusy(true);
    const r = await api('/api/public/booking/cancel', 'POST', { code: code.trim(), phone: phone.trim() });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error || 'Không huỷ được lịch này'); return; }
    toast('Đã huỷ lịch hẹn');
    await find();
  };
  return (
    <form className="card" id="lk" onSubmit={find}>
      <h3>Tra cứu hoặc huỷ lịch</h3>
      <div className="lk-row">
        <label className="field">Mã hẹn<input id="lk_code" value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" /></label>
        <label className="field">Số điện thoại đã đặt<input id="lk_phone" value={phone} onChange={(e) => setPhone(e.target.value)} required inputMode="tel" autoComplete="tel" /></label>
      </div>
      <button type="submit" id="lk_go" disabled={busy}>Tra cứu</button>
      {err && <p className="msg" id="lk_err" role="alert">{err}</p>}
      {res && (
        <div className="res" id="lk_res">
          <div>Mã hẹn: <b>{res.code}</b></div>
          <div>Thời gian: {String(res.start_at || '').replace('T', ' ')}{res.doctor ? ' · ' + res.doctor : ''}</div>
          <div>Trạng thái: {STATUS[res.status] || res.status}</div>
          {['pending', 'confirmed'].includes(res.status) && <p><button type="button" className="danger" id="lk_cancel" disabled={busy} onClick={cancel}>Huỷ lịch</button></p>}
        </div>
      )}
    </form>
  );
}

export default function Booking() {
  const [title, setTitle] = useState('Đặt lịch khám trực tuyến');
  const [consent, setConsent] = useState({ text: '', version: '...' });
  const [branches, setBranches] = useState([]);
  const [branch, setBranch] = useState('');
  const [choose, setChoose] = useState(false);   // phòng khám cho chọn bác sĩ (mặc định không: phòng khám tự xếp bác sĩ còn trống)
  const [doctors, setDoctors] = useState([]);
  const [doctor, setDoctor] = useState('');      // '' = bác sĩ nào cũng được
  const [freeOf, setFreeOf] = useState({});      // số giờ trống từng bác sĩ trong ngày đã chọn (0 = bận)
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState([]);
  const [slot, setSlot] = useState('');
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const multi = branches.length > 1;
  const brq = multi && branch ? '&branch_id=' + branch : '';

  // nội dung đồng ý có phiên bản (T-8) + chi nhánh
  useEffect(() => {
    let dead = false;
    (async () => {
      const cs = await api('/api/public/booking/consent');
      if (dead) return;
      if (cs.ok) setConsent({ text: cs.data.text, version: cs.data.version });
      else setMsg(clinic ? 'Không tìm thấy phòng khám này.' : (cs.data.error || 'Chưa chọn phòng khám.'));
      const br = await api('/api/public/booking/branches');
      if (dead || !br.ok) return;
      if (br.data.clinic) setTitle('Đặt lịch khám: ' + br.data.clinic);
      setChoose(!!br.data.choose_doctor);
      const list = br.data.branches || [];
      setBranches(list);
      if (list.length > 1) setBranch(String(list[0].id));
    })();
    return () => { dead = true; };
  }, []);

  useEffect(() => {
    let dead = false;
    (async () => {
      if (!choose) { setDoctors([]); setDoctor(''); return; }
      const r = await api('/api/public/booking/doctors' + (multi && branch ? '?branch_id=' + branch : ''));
      if (dead) return;
      const list = r.ok && Array.isArray(r.data) ? r.data : [];
      setDoctors(list); setDoctor('');
    })();
    return () => { dead = true; };
  }, [choose, multi, branch]);

  // Giờ trống: của bác sĩ đã chọn, hoặc giờ còn bác sĩ trống (phòng khám tự xếp). Cho chọn bác sĩ: biết bác sĩ nào bận ngày này.
  useEffect(() => {
    let dead = false;
    (async () => {
      if (!date) { setSlots([]); setSlot(''); setFreeOf({}); return; }
      const all = await api(`/api/public/booking/slots?date=${date}${brq}`);
      if (dead) return;
      const free = all.ok && Array.isArray(all.data.doctors) ? Object.fromEntries(all.data.doctors.map((d) => [String(d.id), d.free])) : {};
      setFreeOf(free);
      if (choose && doctor && free[doctor] === 0) {
        setMsg(`${doctors.find((d) => String(d.id) === doctor)?.full_name || 'Bác sĩ'} bận ngày này, vui lòng chọn bác sĩ khác hoặc ngày khác.`);
        setDoctor(''); return;
      }
      const r = choose && doctor ? await api(`/api/public/booking/slots?doctor_id=${doctor}&date=${date}`) : all;
      if (dead) return;
      const list = r.ok ? r.data.slots || [] : [];
      setSlots(list); setSlot(list[0] || '');
      if (r.ok && !list.length) setMsg('Ngày này không còn giờ trống, vui lòng chọn ngày khác.');
      else if (!r.ok) setMsg(r.data.error || ''); else setMsg('');
    })();
    return () => { dead = true; };
  }, [choose, doctor, date, brq]);   // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    const o = formData(e.currentTarget);
    if (!multi) delete o.branch_id;
    if (!o.doctor_id) delete o.doctor_id;   // bác sĩ nào cũng được: phòng khám xếp người còn trống
    setBusy(true);
    const r = await api('/api/public/booking/book', 'POST', o);
    setBusy(false);
    if (!r.ok) { setMsg(r.data.error || 'Không đặt được lịch'); return; }
    setMsg(''); setDone(r.data);
  };

  if (done) {
    return (
      <main className="bk">
        <div className="card ok" id="ok">
          <h3>Đã nhận yêu cầu đặt lịch</h3><p>Mã hẹn</p><div className="code" id="okcode">{done.code}</div>
          <p>{String(done.start_at || '').replace('T', ' ')} · {done.doctor}</p>
          {/* SVG mã QR do máy chủ tạo sẵn, không chứa dữ liệu người dùng nhập */}
          <div className="qr" dangerouslySetInnerHTML={{ __html: sizeSvg(done.qr_svg, 180) }} />
          <p className="muted">Đưa mã QR này (hoặc mã hẹn) khi đến để check-in nhanh. Hãy lưu mã để tra cứu hoặc huỷ lịch. Phòng khám sẽ xác nhận lịch của bạn.</p>
        </div>
        <Lookup initCode={done.code} />
      </main>
    );
  }

  return (
    <main className="bk">
      <form className="card" id="f" onSubmit={submit}>
        <h3 id="ttl">{title}</h3>
        {multi && (
          <div className="form-grid" id="brw">
            <label>Chi nhánh
              <select name="branch_id" id="br" value={branch} onChange={(e) => setBranch(e.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.address ? ' - ' + b.address : ''}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="form-grid">
          <label>Họ tên<input name="full_name" required autoComplete="name" /></label>
          <label>Số điện thoại<input name="phone" required inputMode="tel" autoComplete="tel" /></label>
          <label>Năm sinh<input name="dob" size={6} required inputMode="numeric" /></label>
        </div>
        <div className="form-grid">
          {choose && (
            <label>Bác sĩ<select name="doctor_id" id="doc" value={doctor} onChange={(e) => { setDoctor(e.target.value); setMsg(''); }}>
              <option value="">Bác sĩ nào cũng được</option>
              {doctors.map((d) => { const off = date && freeOf[String(d.id)] === 0; return <option key={d.id} value={d.id} disabled={off}>{d.full_name}{off ? ' (bận ngày này)' : ''}</option>; })}
            </select></label>
          )}
          <label>Ngày<input type="date" name="date" id="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label>Giờ<select name="start_at" id="slot" value={slot} onChange={(e) => setSlot(e.target.value)}>{slots.map((s) => <option key={s} value={s}>{s.slice(11)}</option>)}</select></label>
        </div>
        <label className="field" style={{ marginTop: 12 }}>Lý do khám<input name="reason" size={40} /></label>
        <input className="hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
        <div className="card consent" id="ctext">{consent.text}</div>
        <p className="muted">Phiên bản nội dung đồng ý: <b id="cver">{consent.version}</b></p>
        <input type="hidden" name="consent_version" id="cvin" value={consent.version === '...' ? '' : consent.version} readOnly />
        <p><label><input type="checkbox" name="consent" /> Tôi đã đọc và đồng ý với nội dung trên</label></p>
        <button type="submit" className="pri" disabled={busy}>Đặt lịch</button>
        <p className="msg" id="msg" role="status">{msg}</p>
      </form>
      <Lookup />
    </main>
  );
}
