// Ví voucher: voucher của bạn ở từng phòng khám đã liên kết, nhập mã mới, đổi điểm lấy voucher (khi phòng khám bật), khuyến mãi đang chạy.
// Bấm một voucher để hiện mã (QR + mã vạch) cho thu ngân quẹt. Dữ liệu do phòng khám giữ; app chỉ hiện voucher của hồ sơ đang chọn.
import { useState } from 'react';
import { href, money, papi, toast, useAct, usePapi } from '../lib.js';
import { Badge, Btn, Empty, Field, Icon, Input, Load, Screen, Section, Select, Sheet } from '../ui.jsx';
import QrCam from '../lk/QrCam.jsx';
import '../lk/lk.css';
import '../vc/vc.css';

export const tab = 'account';

const TONE = { active: 'ok', paused: 'warn', used: 'muted', expired: 'bad' };
const dmy = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');

function VoucherCard({ v, tenant }) {
  const off = v.state === 'used' || v.state === 'expired';
  return (
    <a className={'vc-card tap' + (off ? ' off' : '') + (v.state === 'paused' ? ' paused' : '')} href={href('voucher_show', { t: tenant, c: v.code })} data-voucher={v.code} data-state={v.state}>
      <span className="vc-top"><span className="vc-prog">{v.program}</span><Badge tone={TONE[v.state]}>{v.state_label}</Badge></span>
      <span className="vc-disc">{v.discount_text}</span>
      <span className="vc-meta"><span>{v.source_label}</span>{v.expires_at ? <span>Hạn {dmy(v.expires_at)}</span> : null}<span className="vc-code">{v.code}</span></span>
      {v.note ? <span className="vc-meta">{v.note}</span> : null}
      <ul className="vc-conds">{v.conditions.map((x) => <li key={x}>{x}</li>)}</ul>
      {!off ? <span className="vc-show-go"><Icon name="qr" size={18} />Hiện mã cho thu ngân</span> : null}
    </a>
  );
}

function EnterCode({ data, profile, onDone }) {
  const [code, setCode] = useState('');
  const [tenant, setTenant] = useState('');
  const [err, setErr] = useState('');
  const clinics = data.clinics || [];
  const [save, busy] = useAct(async () => {
    setErr('');
    try {
      const r = await papi('/vouchers/claim', 'POST', { code, tenant_code: tenant || undefined, profile_id: profile?.id }, { quiet: true });
      toast(r.already ? 'Voucher này đã có trong ví' : r.bound ? `Đã lưu vào ví (${r.tenant_name}). Mã này chỉ dùng được cho bạn.` : `Đã lưu vào ví (${r.tenant_name})`);
      setCode('');
      onDone();
    } catch (e) { setErr(e.message); }
  });
  return (
    <form className="vc-enter" onSubmit={(e) => { e.preventDefault(); if (code.trim()) save(); }} data-form="claim">
      <Field label="Nhập mã voucher" hint="Mã gồm chữ và số, ví dụ VC1A2B3C4D5E">
        <Input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={40} placeholder="Nhập hoặc quét mã" aria-label="Mã voucher" />
      </Field>
      {clinics.length > 1 && (
        <Field label="Phòng khám">
          <Select value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder="Tự tìm ở các phòng khám đã liên kết" options={clinics.map((c) => [c.tenant_code, c.tenant_name])} />
        </Field>
      )}
      {err ? <p className="lk-hint bad" role="alert">{err}</p> : null}
      <Btn type="submit" icon="plus" block busy={busy} disabled={!code.trim()}>Lưu vào ví</Btn>
      <QrCam label="Quét mã QR hoặc mã vạch bằng camera" formats={['qr_code', 'code_128']} onText={(t) => { setCode(String(t).trim().toUpperCase()); setErr(''); }} />
    </form>
  );
}

function ConvertPoints({ c, profile, onDone }) {
  const cv = c.points.convert, bal = c.points.balance;
  const [open, setOpen] = useState(false);
  const opts = [];
  for (let p = cv.min_points; p <= bal && opts.length < 12; p += cv.step_points) if (p % cv.step_points === 0) opts.push(p);
  const [pts, setPts] = useState('');
  const [go, busy] = useAct(async () => papi('/vouchers/points', 'POST', { tenant_code: c.tenant_code, points: Number(pts), profile_id: profile?.id }),
    { ok: (r) => `Đã đổi ${r.points} điểm lấy voucher ${money(r.amount_vnd)}`, after: () => { setOpen(false); setPts(''); onDone(); } });
  const worth = (p) => money(p / cv.step_points * cv.step_vnd);
  return (
    <>
      <div className="pa-card vc-points">
        <div><span className="pa-muted">Điểm tích lũy</span><br /><b>{bal.toLocaleString('vi-VN')}</b> điểm</div>
        <Btn kind="secondary" icon="coins" onClick={() => setOpen(true)} disabled={bal < cv.min_points} data-convert={c.tenant_code}>Đổi lấy voucher</Btn>
      </div>
      {bal < cv.min_points ? <p className="pa-fine">Cần ít nhất {cv.min_points.toLocaleString('vi-VN')} điểm để đổi (mỗi {cv.step_points.toLocaleString('vi-VN')} điểm được {money(cv.step_vnd)}).</p> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title="Đổi điểm lấy voucher"
        footer={<Btn block busy={busy} disabled={!pts} onClick={go}>Đổi {pts ? Number(pts).toLocaleString('vi-VN') + ' điểm' : ''}</Btn>}>
        <p className="pa-muted">Voucher đổi được chỉ dùng cho bạn, dùng một lần, hạn {cv.voucher_days} ngày. Điểm đã đổi không hoàn lại.</p>
        <Field label="Số điểm muốn đổi">
          <Select value={pts} onChange={(e) => setPts(e.target.value)} placeholder="Chọn số điểm" options={opts.map((p) => [p, `${p.toLocaleString('vi-VN')} điểm = giảm ${worth(p)}`])} />
        </Field>
      </Sheet>
    </>
  );
}

export default function Vouchers({ profile }) {
  const st = usePapi(profile ? `/vouchers?profile_id=${profile.id}` : null);
  return (
    <Screen title="Ví voucher" back="account">
      <Load s={st}>{(d) => (
        <div className="pa-stack">
          {d.linked === 0 ? (
            <Empty icon="link" title="Chưa liên kết phòng khám" text={d.notice}
              action={<Btn icon="qr" onClick={() => { location.hash = '#link_claim'; }}>Nhận hồ sơ của phòng khám</Btn>} />
          ) : (
            <Section title="Nhập mã"><EnterCode data={d} profile={profile} onDone={st.reload} /></Section>
          )}
          {(d.errors || []).map((e) => <p key={e.tenant_code} className="lk-hint warn" role="alert">{e.tenant_name}: {e.error}</p>)}
          {d.clinics.map((c) => (
            <Section key={c.tenant_code} title={c.tenant_name}>
              <div className="vc-list" data-clinic={c.tenant_code}>
                {c.points?.convert?.enabled ? <ConvertPoints c={c} profile={profile} onDone={st.reload} /> : null}
                {c.vouchers.length ? c.vouchers.map((v) => <VoucherCard key={v.code} v={v} tenant={c.tenant_code} />)
                  : <p className="pa-muted">Chưa có voucher nào ở phòng khám này. Nhập mã bạn nhận được ở trên.</p>}
              </div>
              {c.promotions.length > 0 && (
                <div className="vc-list" data-promos={c.tenant_code}>
                  <h3 className="pa-sec-sub">Khuyến mãi đang có (không cần nhập mã)</h3>
                  {c.promotions.map((p) => (
                    <div key={p.program} className="vc-card off" style={{ opacity: 1, borderLeftColor: 'var(--brand)', cursor: 'default' }}>
                      <span className="vc-prog">{p.program}</span>
                      <span className="vc-disc">{p.discount_text}</span>
                      {p.until ? <span className="vc-meta">Đến hết {dmy(p.until)}</span> : null}
                      <ul className="vc-conds">{p.conditions.map((x) => <li key={x}>{x}</li>)}</ul>
                      <span className="vc-meta">Thu ngân tự áp dụng khi tính tiền nếu đủ điều kiện.</span>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          ))}
        </div>
      )}</Load>
    </Screen>
  );
}
