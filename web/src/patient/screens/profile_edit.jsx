// Thêm hồ sơ người nhà (không có ?id) hoặc sửa hồ sơ (?id=). Hồ sơ bản thân không đổi quan hệ và không xóa được.
import { useState } from 'react';
import { papi, today } from '../lib.js';
import { Btn, Check, Empty, Field, Input, Screen, Select, ask } from '../ui.jsx';
import '../lk/lk.css';

export const tab = 'account';

export default function ProfileEdit({ params, me, reloadMe }) {
  const cur = params.id ? (me.profiles || []).find((p) => String(p.id) === String(params.id)) : null;
  const adding = !params.id;
  const [f, setF] = useState({ full_name: cur?.full_name || '', dob: cur?.dob || '', gender: cur?.gender || '', relation: cur?.relation || '' });
  const [guardian, setGuardian] = useState(false);
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  if (!adding && !cur) return <Screen title="Hồ sơ" back="profiles"><Empty icon="alert-triangle" title="Không thấy hồ sơ" action={<Btn onClick={() => { location.hash = '#profiles'; }}>Về danh sách</Btn>} /></Screen>;

  const relations = Object.entries(me.relations || {}).filter(([k]) => k !== 'self');
  const submit = async (e) => {
    e.preventDefault();
    setErr({}); setBusy(true);
    try {
      if (adding) await papi('/profiles', 'POST', { ...f, confirm_guardian: guardian }, { quiet: true });
      else await papi(`/profiles/${cur.id}`, 'PUT', { full_name: f.full_name, dob: f.dob, gender: f.gender, ...(cur.is_self ? {} : { relation: f.relation }) }, { quiet: true });
      await reloadMe();
      location.hash = '#profiles';
    } catch (x) { setErr({ [x.data?.field || '_']: x.message }); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await ask(`Xóa hồ sơ "${cur.full_name}"? Hồ sơ đang liên kết phòng khám phải hủy liên kết trước.`, { ok: 'Xóa hồ sơ', danger: true, title: 'Xóa hồ sơ' }))) return;
    try { await papi(`/profiles/${cur.id}/delete`, 'POST', {}); await reloadMe(); location.hash = '#profiles'; } catch { /* đã có thông báo lỗi */ }
  };

  return (
    <Screen title={adding ? 'Thêm hồ sơ người nhà' : 'Sửa hồ sơ'} back="profiles">
      <form className="pa-form" onSubmit={submit}>
        {!cur?.is_self && (
          <Field label="Quan hệ với bạn" error={err.relation}>
            <Select value={f.relation} onChange={set('relation')} placeholder="Chọn quan hệ" options={relations.map(([k, v]) => [k, v])} />
          </Field>
        )}
        <Field label="Họ và tên" error={err.full_name}><Input value={f.full_name} onChange={set('full_name')} autoComplete="off" placeholder="Nguyễn Văn An" /></Field>
        <Field label="Ngày sinh" error={err.dob}><Input type="date" value={String(f.dob).length === 10 ? f.dob : ''} onChange={set('dob')} max={today()} /></Field>
        <Field label="Giới tính" error={err.gender}><Select value={f.gender} onChange={set('gender')} placeholder="Chọn" options={[['female', 'Nữ'], ['male', 'Nam'], ['other', 'Khác']]} /></Field>
        {adding && (
          <Field error={err.confirm_guardian}>
            <Check checked={guardian} onChange={setGuardian}>Tôi là cha mẹ, người giám hộ của người này hoặc được người này đồng ý cho quản lý hồ sơ</Check>
          </Field>
        )}
        {err._ ? <p className="lk-hint bad" role="alert">{err._}</p> : null}
        <Btn type="submit" block busy={busy} disabled={adding && !guardian}>{adding ? 'Thêm hồ sơ' : 'Lưu thay đổi'}</Btn>
        {!adding && !cur.is_self && <Btn kind="danger" icon="trash" block onClick={remove}>Xóa hồ sơ này</Btn>}
      </form>
    </Screen>
  );
}
