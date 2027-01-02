// Bệnh nhân: tìm kiếm, tạo hồ sơ (nháp tự lưu trong phiên, ảnh webcam, quét QR CCCD), xem chi tiết, BHYT, thẻ bệnh nhân, gộp trùng.
// Luồng nhanh: tìm -> nút "Đăng ký khám" ở mỗi dòng -> sang trang Đăng ký khám với bệnh nhân đã chọn.
import { useEffect, useRef, useState } from 'react';
import { api, raw } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { date, esc } from '../lib/format.js';
import { printHtml } from '../lib/print.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Table, Tag, Toolbar, confirmBox, promptBox, toast } from '../ui/index.js';
import QrScan from './reception/QrScan.jsx';
import AppLinkPanel from './reception/AppLinkPanel.jsx';
import KioskLinkPopup from './reception/KioskLinkPopup.jsx';
import { Capture, ServerSvg, canWriteReception, sizeSvg } from './reception/common.jsx';

const DRAFT = 'reception.patient_draft';

export default function Patients() {
  const { hasRole, go } = useSession();
  const canWrite = canWriteReception(hasRole);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [view, setView] = useState({ mode: 'none' });   // none | detail {id} | new | dups
  const [busy, setBusy] = useState(false);

  const goRegister = (p) => {
    sessionStorage.setItem('reception.pick', JSON.stringify({ id: p.id, label: `${p.code} ${p.full_name}` }));
    go('register');
  };
  const search = async (text = q) => {
    setBusy(true);
    try {
      const r = await api('/api/reception/patients?q=' + encodeURIComponent(text));
      setRows(r);
      if (r.length === 1 && text) setView({ mode: 'detail', id: r[0].id });
    } catch { /* lỗi đã có toast */ } finally { setBusy(false); }
  };
  useEffect(() => { search(''); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const columns = [
    { key: 'code', label: 'Mã' },
    { key: 'full_name', label: 'Họ tên' },
    { key: 'dob', label: 'Năm sinh' },
    { key: 'phone', label: 'SĐT' },
    { key: 'national_id_masked', label: 'CCCD' },
    { key: 'insurance_no', label: 'BHYT' },
    { key: 'allergy', label: 'Dị ứng', render: (p) => <span className="warn">{p.allergy ? p.allergy : p.has_allergy ? 'Có dị ứng' : ''}</span> },
    { key: 'act', label: '', render: (p) => (canWrite
      ? <Button iconOnly variant="ghost" icon="clipboard-list" title="Đăng ký khám" onClick={() => goRegister(p)} /> : null) },
  ];

  return (
    <div data-page="patients">
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <Field label="Tìm (tên, SĐT đầy đủ, mã BN, CCCD, thẻ BHYT)">
          <input value={q} onChange={(e) => setQ(e.target.value)} size={34} placeholder="Nhập rồi Enter" autoFocus />
        </Field>
        <Button variant="pri" type="submit" icon="search" busy={busy}>Tìm</Button>
        <Button icon="user-plus" onClick={() => setView({ mode: 'new' })}>Thêm bệnh nhân</Button>
        {hasRole('manager') && <Button variant="ghost" icon="users" onClick={() => setView({ mode: 'dups' })}>Quét hồ sơ trùng</Button>}
      </form>

      {rows && (
        <Card>
          <Table rows={rows} columns={columns} onRowClick={(p) => setView({ mode: 'detail', id: p.id })}
            empty={<Empty text='Không tìm thấy bệnh nhân. Bấm "Thêm bệnh nhân" để tạo hồ sơ mới.' icon="users" />} />
        </Card>
      )}

      {view.mode === 'detail' && <PatientDetail key={view.id} id={view.id} canWrite={canWrite} onOpen={(id) => setView({ mode: 'detail', id })} onRegister={goRegister} />}
      {view.mode === 'new' && <NewPatient onCreated={(id) => { setView({ mode: 'detail', id }); search(q); }} onCancel={() => setView({ mode: 'none' })} />}
      {view.mode === 'dups' && <Duplicates onMerged={(id) => setView({ mode: 'detail', id })} />}
      <KioskLinkPopup />
    </div>
  );
}

function PatientDetail({ id, canWrite, onOpen, onRegister }) {
  const { hasRole } = useSession();
  const st = useApi(`/api/reception/patients/${id}`);
  const photo = useApi(canWrite ? `/api/reception/patients/${id}/photo` : null);
  const card = useApi(`/api/reception/patients/${id}/qr`);   // thẻ bệnh nhân: QR chứa mã BN
  const [cam, setCam] = useState(false);
  const [revealed, setRevealed] = useState(null);
  const merged = st.data?.merged_into;
  useEffect(() => { if (merged) onOpen(merged); }, [merged]); // eslint-disable-line react-hooks/exhaustive-deps

  const [savePhoto] = useAction(async (img) => api(`/api/reception/patients/${id}/photo`, 'PUT', { data_url: img }), { ok: 'Đã lưu ảnh', after: photo.reload });
  const [addCard, adding] = useAction(async (o) => api(`/api/reception/patients/${id}/insurance`, 'POST', o), { ok: 'Đã lưu thẻ', after: st.reload });

  const reveal = async () => {
    const reason = await promptBox('Lý do xem số giấy tờ đầy đủ (sẽ được ghi nhật ký):', { required: true });
    if (!reason) return;
    try { const r = await api(`/api/reception/patients/${id}/national-id`, 'POST', { reason }); setRevealed(r.national_id); } catch { /* đã có toast */ }
  };

  const printCard = (p, svg) => {   // in thẻ: cửa sổ in riêng, chỉ QR + mã + tên (SVG do máy chủ tạo)
    printHtml(`Thẻ ${p.code}`, `<div style="text-align:center"><div style="width:140px;margin:8px auto">${sizeSvg(svg, 140)}</div><b>${esc(p.code)}</b><div>${esc(p.full_name)}</div></div>`,
      { features: 'width=360,height=420' });
  };

  return (
    <Async state={st}>
      {(d) => {
        if (d.merged_into) return null;
        const p = d.patient;
        const img = photo.data?.data_url;
        const c = card.data;
        const ins = d.insurance || [];
        return (
          <>
            <Card>
              <Toolbar>
                <h3 className="grow" style={{ margin: 0 }}>{p.code} · {p.full_name}{d.age != null && ` (${d.age} tuổi)`}</h3>
                {canWrite && <Button variant="pri" icon="clipboard-list" onClick={() => onRegister(p)}>Đăng ký khám</Button>}
              </Toolbar>
              <Toolbar>
                {img && <img src={img} alt="Ảnh chân dung" width={96} />}
                {canWrite && <Button variant="ghost" icon="user" onClick={() => setCam(true)}>{img ? 'Chụp lại ảnh' : 'Chụp ảnh chân dung'}</Button>}
                {c?.svg && (
                  <span className="pcard inline" title={`Thẻ bệnh nhân: QR mã ${c.code}`}>
                    <ServerSvg svg={c.svg} size={96} className="pcard-qr" />
                    <Button variant="ghost" icon="printer" onClick={() => printCard(p, c.svg)}>In thẻ</Button>
                  </span>
                )}
              </Toolbar>
              {cam && <Capture onDone={(i) => { setCam(false); if (i) savePhoto(i); }} />}
              <p>{(d.alerts || []).map((a, i) => <Tag key={i} tone={a.level === 'bad' ? 'bad' : a.level === 'warn' ? 'warn' : undefined}>{a.text}</Tag>)}</p>
              <p>
                SĐT: {p.phone || '—'} · CCCD: {revealed ?? (p.national_id_masked || '—')}{' '}
                {hasRole('manager') && p.has_national_id && !revealed && <Button variant="ghost" icon="eye" onClick={reveal}>Xem đầy đủ</Button>}
              </p>
              <p>Địa chỉ: {p.address} · Giám hộ: {p.guardian_name} {p.guardian_phone}</p>
              {d.insurance && <p className="muted">Đồng ý xử lý dữ liệu: {p.consent_at ? `v${p.consent_version} (${date(p.consent_at)})` : 'chưa có'}</p>}
            </Card>

            {d.insurance && <AppLinkPanel patient={p} />}

            {d.insurance && (
              <Card title="Thẻ BHYT">
                <Table rows={ins} rowKey="card_no" empty={<Empty text="Chưa có thẻ BHYT" icon="id-card" />} columns={[
                  { key: 'card_no', label: 'Số thẻ' },
                  { key: 'benefit_rate', label: 'Mức hưởng', num: true, render: (r) => `${r.benefit_rate}%` },
                  { key: 'valid', label: 'Hiệu lực', render: (r) => `${r.valid_from} → ${r.valid_to}` },
                  { key: 'status', label: 'Trạng thái', render: (r) => <Tag tone={r.status === 'valid' ? 'ok' : r.status === 'expiring' ? 'warn' : 'bad'}>{r.status}</Tag> },
                  { key: 'ver', label: 'Tra cứu lúc', render: (r) => `${date(r.verified_at)} (${r.verify_mode})` },
                ]} />
                {canWrite && (
                  <form onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; addCard(formData(f)).then((r) => { if (r) f.reset(); }); }}>
                    <FormGrid>
                      <Field label="Số thẻ (15 ký tự)"><input name="card_no" required /></Field>
                      <Field label="Mức hưởng"><Select name="benefit_rate" options={['80', '95', '100']} /></Field>
                      <Field label="Từ"><input type="date" name="valid_from" required /></Field>
                      <Field label="Đến"><input type="date" name="valid_to" required /></Field>
                      <Field label="Nơi đăng ký KCB"><input name="registered_place" /></Field>
                      <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm thẻ</Button></div>
                    </FormGrid>
                  </form>
                )}
              </Card>
            )}

            {d.visits && (
              <Card title="Lượt khám gần đây">
                <Table rows={d.visits} empty={<Empty text="Chưa có lượt khám" icon="clipboard-list" />} columns={[
                  { key: 'code', label: 'Mã' },
                  { key: 'registered_at', label: 'Đăng ký lúc', render: (v) => date(v.registered_at) },
                  { key: 'room', label: 'Phòng' },
                  { key: 'status', label: 'Trạng thái' },
                  { key: 'reason', label: 'Lý do' },
                ]} />
              </Card>
            )}
          </>
        );
      }}
    </Async>
  );
}

function NewPatient({ onCreated, onCancel }) {
  const form = useRef(null);
  const [photo, setPhoto] = useState(null);
  const [cam, setCam] = useState(false);
  const [msg, setMsg] = useState({ text: '', warn: false });
  const [saving, setSaving] = useState(false);

  useEffect(() => {   // nháp chỉ giữ trong sessionStorage (mất khi đóng tab), không ghi lên máy chủ
    const f = form.current;
    try {
      const dr = JSON.parse(sessionStorage.getItem(DRAFT) || 'null');
      if (dr) for (const [k, v] of Object.entries(dr)) { const i = f.elements[k]; if (i) { if (i.type === 'checkbox') i.checked = !!v; else i.value = v; } }
    } catch { /* nháp hỏng: bỏ qua */ }
  }, []);
  const saveDraft = () => {
    const b = {};
    for (const i of form.current.elements) { if (!i.name) continue; b[i.name] = i.type === 'checkbox' ? i.checked : i.value; }
    sessionStorage.setItem(DRAFT, JSON.stringify(b));
  };

  // TD-03: quét QR trên CCCD gắn chip (camera hoặc đầu đọc/dán chuỗi) rồi điền form; kiểm tra hợp lệ ở máy chủ
  const onScan = async (text) => {
    const r = await raw('/api/reception/cccd/parse', 'POST', { text });
    if (!r.ok) { setMsg({ text: r.data.error || 'Không đọc được mã', warn: true }); return; }
    const d = r.data;
    if (!d.ok) { setMsg({ text: 'QR CCCD không hợp lệ: ' + d.errors.join('; '), warn: true }); return; }
    const f = form.current;
    const fl = d.fields;
    const set = (n, v) => { if (f.elements[n] && v != null) f.elements[n].value = v; };
    set('full_name', fl.full_name); set('dob', fl.dob); set('gender', fl.gender); set('id_type', 'cccd');
    set('id_number', fl.id_number); set('address', fl.address); set('id_issued_date', fl.id_issued_date);
    saveDraft();
    const notes = [...d.warnings, d.duplicate_warning].filter(Boolean);
    setMsg({ text: 'Đã điền từ QR CCCD.' + (notes.length ? ' Lưu ý: ' + notes.join('; ') : ''), warn: notes.length > 0 });
  };

  const submit = async (e) => {
    e.preventDefault();
    const body = formData(form.current);
    setSaving(true);
    try {
      let r = await api('/api/reception/patients', 'POST', body);
      if (!r.created) {
        const list = r.duplicates.map((d) => `${d.code} ${d.full_name} (${d.reason})`).join('\n');
        if (!(await confirmBox('Có thể trùng hồ sơ:\n' + list + '\n\nBấm đồng ý nếu vẫn là người mới.', { okText: 'Vẫn tạo mới' }))) return;
        r = await api('/api/reception/patients', 'POST', { ...body, confirm_new: true });
      }
      sessionStorage.removeItem(DRAFT);
      if (photo) await api(`/api/reception/patients/${r.id}/photo`, 'PUT', { data_url: photo }, { quiet: true }).catch(() => toast('Chưa lưu được ảnh', true));
      if (r.warnings?.length) toast(r.warnings.join('; '), true); else toast('Đã tạo ' + r.code);
      onCreated(r.id);
    } catch { /* đã có toast */ } finally { setSaving(false); }
  };

  return (
    <form className="card" ref={form} onSubmit={submit} onInput={saveDraft}>
      <h3>Hồ sơ bệnh nhân mới</h3>
      <QrScan label="Quét QR CCCD (hoặc dán chuỗi QR)" placeholder="Số CCCD|CMND cũ|Họ tên|ngày sinh|giới tính|địa chỉ|ngày cấp" onText={onScan} />
      <div className={msg.warn ? 'warn' : 'muted'} role="status">{msg.text}</div>
      <input type="hidden" name="id_issued_date" />
      <FormGrid>
        <Field label="Họ tên *"><input name="full_name" required /></Field>
        <Field label="Năm/ngày sinh *"><input name="dob" placeholder="1990 hoặc 1990-05-20" required /></Field>
        <Field label="Giới tính *"><Select name="gender" options={{ female: 'Nữ', male: 'Nam', other: 'Khác' }} /></Field>
        <Field label="SĐT (hoặc Số giấy tờ) *"><input name="phone" inputMode="tel" /></Field>
        <Field label="Địa chỉ"><input name="address" /></Field>
        <Field label="Loại giấy tờ"><Select name="id_type" options={{ cccd: 'CCCD', cmnd: 'CMND', passport: 'Hộ chiếu' }} /></Field>
        <Field label="Số giấy tờ (hoặc SĐT) *"><input name="id_number" /></Field>
        <Field label="Dị ứng (bệnh nhân khai)"><input name="allergy" /></Field>
        <Field label="Người giám hộ (trẻ < 16)"><input name="guardian_name" /></Field>
        <Field label="SĐT giám hộ"><input name="guardian_phone" inputMode="tel" /></Field>
        <Field label="Quan hệ"><input name="guardian_relation" /></Field>
      </FormGrid>
      <Toolbar>
        <Button variant="ghost" icon="user" onClick={() => setCam(true)}>Chụp ảnh (webcam)</Button>
        <span className="muted">{photo ? 'Đã chụp ảnh' : ''}</span>
      </Toolbar>
      {cam && <Capture onDone={(i) => { setCam(false); if (i) setPhoto(i); }} />}
      <p>
        <label><input type="checkbox" name="consent" /> Đã ghi nhận đồng ý xử lý dữ liệu cá nhân *</label>{' '}
        <label><input type="checkbox" name="marketing_consent" /> Đồng ý nhận tin tiếp thị</label>
      </p>
      <Toolbar>
        <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu hồ sơ</Button>
        <Button variant="ghost" onClick={() => { sessionStorage.removeItem(DRAFT); onCancel(); }}>Bỏ nháp</Button>
        <span className="muted">Nháp tự lưu trong phiên làm việc này</span>
      </Toolbar>
    </form>
  );
}

function Duplicates({ onMerged }) {
  const st = useApi('/api/reception/patients/duplicates');
  const merge = async (x) => {
    if (!(await confirmBox('Gộp hồ sơ? Có thể hoàn tác trong 30 ngày.', { okText: 'Gộp' }))) return;
    const reason = await promptBox('Lý do gộp hồ sơ (bắt buộc):', { required: true });
    if (!reason) return;
    // cả hai hồ sơ đã có bệnh án: cần bác sĩ khác xác nhận trước (POST /patients/merge/approve)
    try {
      await api('/api/reception/patients/merge', 'POST', { primary_id: x.a.id, secondary_id: x.b.id, reason });
      toast('Đã gộp');
      onMerged(x.a.id);
    } catch { /* đã có toast */ }
  };
  return (
    <Card title="Hồ sơ nghi trùng">
      <Async state={st}>
        {(rows) => (
          <Table rows={rows} rowKey={(x) => `${x.a.id}-${x.b.id}`} empty={<Empty text="Không có hồ sơ nghi trùng" icon="check" />} columns={[
            { key: 'a', label: 'Hồ sơ A', render: (x) => `${x.a.code} ${x.a.full_name}` },
            { key: 'b', label: 'Hồ sơ B', render: (x) => `${x.b.code} ${x.b.full_name}` },
            { key: 'reason', label: 'Lý do', render: (x) => `${x.reason} (${x.score})` },
            { key: 'act', label: '', render: (x) => <Button onClick={() => merge(x)}>Gộp (giữ bên trái)</Button> },
          ]} />
        )}
      </Async>
    </Card>
  );
}
