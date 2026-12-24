// fin_services: tab Gói khám (bán gói, tạo gói) và tab Voucher (mã cũ + báo cáo giảm giá).
import { useState } from 'react';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { money, today } from '../../lib/format.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Table, Tag, promptBox, toast } from '../../ui/index.js';
import { fin } from './common.js';
import QrScan from '../reception/QrScan.jsx';
import { cleanScan, useScanner } from '../../lib/scanner.js';

const PK_STATUS = { active: 'Còn hạn', expired: 'Hết hạn', refunded: 'Đã hoàn' };

export function PackagesTab({ isBook }) {
  const { hasRole } = useSession();
  const pk = useApi('/api/finance/packages');
  const svc = useApi(isBook ? '/api/finance/services?active=1' : null);
  const [pq, setPq] = useState('');
  const [patients, setPatients] = useState([]);
  const [f, setF] = useState({ patient_id: '', package_id: '', method: 'cash', ref_code: '', card_last4: '', voucher_code: '' });
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const held = useApi(f.patient_id ? '/api/finance/package-sales?patient_id=' + f.patient_id : null);
  const firstPk = (pk.data || []).find((p) => p.active);
  const curPk = f.package_id || String(firstPk?.id || '');
  // giá sau voucher + gợi ý khuyến mãi tự áp dụng (CRM) cho gói đang chọn
  const [code, setCode] = useState('');
  // Quẹt mã voucher (đầu đọc mã vạch hoặc camera): điền ô mã giảm giá và tính giá ngay; chưa chọn bệnh nhân thì lấy khách của voucher (nếu voucher gắn riêng).
  const [cam, setCam] = useState(false);
  const applyScan = async (raw) => {
    const c = cleanScan(raw).toUpperCase();
    setF((o) => ({ ...o, voucher_code: c }));
    setCode(c);
    if (f.patient_id) return;
    try {
      const l = await fin('/vouchers/lookup?code=' + encodeURIComponent(c), 'GET', undefined, { quiet: true });
      if (l.patient) { setPatients([[l.patient.id, l.patient.full_name]]); setF((o) => ({ ...o, patient_id: String(l.patient.id) })); toast('Voucher của ' + l.patient.full_name); }
      else toast('Chọn bệnh nhân để áp dụng voucher', true);
    } catch (e) { toast(e.message, true); }
  };
  useScanner(applyScan);
  const quote = useApi(curPk && f.patient_id ? `/api/finance/packages/${curPk}/quote?patient_id=${f.patient_id}${code ? '&code=' + encodeURIComponent(code) : ''}` : null);
  const [find] = useAction(async () => {
    const r = await fin(`/visits?date=all&q=${encodeURIComponent(pq)}`);
    setPatients([...new Map(r.map((v) => [v.patient_id, v.patient_name]))]);
  });
  const [togglePk] = useAction(async (p) => { await fin('/packages/' + p.id, 'PUT', { active: !p.active }); }, { after: pk.reload });
  const [refund] = useAction(async (h) => {
    const reason = await promptBox('Lý do hoàn gói (≥ 5 ký tự)', { required: true, title: 'Hoàn gói' });
    if (!reason) return;
    const r = await fin(`/package-sales/${h.id}/refund`, 'POST', { reason });
    toast('Đã hoàn ' + money(r.amount));
    held.reload();
  });
  const [formKey, setFormKey] = useState(0);
  const [create, creating] = useAction(async (e) => {
    const form = e.currentTarget;
    const v = formData(form);
    const items = [...form.elements].filter((i) => i.dataset.sv && Number(i.value) > 0).map((i) => ({ service_id: Number(i.dataset.sv), qty: Number(i.value) }));
    await fin('/packages', 'POST', { code: v.code, name: v.name, price: v.price, valid_days: v.valid_days || 365, items });
    setFormKey((n) => n + 1);
  }, { ok: 'Đã tạo gói', after: pk.reload });

  return (
    <Async state={pk}>{(pkgs) => {
      const active = pkgs.filter((p) => p.active);
      const sell = async (e) => {
        e.preventDefault();
        if (!f.patient_id) { toast('Chọn bệnh nhân', true); return; }
        const pid = f.package_id || String(active[0]?.id || '');
        let r;
        try {
          r = await fin(`/packages/${pid}/sell`, 'POST', { patient_id: Number(f.patient_id), method: f.method, ref_code: f.ref_code || undefined, card_last4: f.card_last4 || undefined,
            card_auth: f.method === 'card' ? f.ref_code : undefined, voucher_code: code || undefined });
        } catch { return; }
        toast(`Đã bán gói, phiếu thu ${r.voucher_no}, hạn ${r.expires_at}${r.discount ? `, giảm ${money(r.discount)}` : ''}`);
        setCode(''); setF((o) => ({ ...o, voucher_code: '' }));
        held.reload();
      };
      const qd = quote.data;
      return (
        <>
          <Card title="Bán gói cho bệnh nhân" icon="package">
            <form className="toolbar" onSubmit={sell}>
              <input type="search" placeholder="Tìm bệnh nhân (tên/mã)" aria-label="Tìm bệnh nhân" value={pq} onChange={(e) => setPq(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
              <Button variant="ghost" icon="search" onClick={find}>Tìm</Button>
              <Select aria-label="Bệnh nhân" value={f.patient_id} onChange={set('patient_id')} placeholder="-- Chọn bệnh nhân --" options={patients} />
              <Select aria-label="Gói" value={f.package_id || String(active[0]?.id || '')} onChange={set('package_id')} options={active.map((p) => [p.id, `${p.name} · ${money(p.price)}`])} />
              <Select aria-label="Phương thức" value={f.method} onChange={set('method')}
                options={[['cash', 'Tiền mặt'], ['card', 'Thẻ (POS)'], ...(isBook ? [['transfer', 'Chuyển khoản']] : [])]} />
              <input placeholder="Mã GD / chuẩn chi" value={f.ref_code} onChange={set('ref_code')} />
              <input placeholder="4 số cuối" maxLength={4} value={f.card_last4} onChange={set('card_last4')} />
              <input placeholder="Mã giảm giá (có thể quẹt mã)" aria-label="Mã giảm giá" data-scan-target="voucher" autoComplete="off" value={f.voucher_code} onChange={set('voucher_code')} onBlur={() => setCode(f.voucher_code.trim())} />
              <Button variant="ghost" type="button" icon="qr" id="pkg-scan-cam" onClick={() => setCam((c) => !c)}>{cam ? 'Đóng camera' : 'Quét voucher'}</Button>
              <Button variant="pri" type="submit" icon="banknote">Bán gói</Button>
            </form>
            {cam && <QrScan label="Mã voucher" placeholder="Quét hoặc gõ mã voucher rồi Enter" formats={['qr_code', 'code_128']} onText={(t) => { setCam(false); applyScan(t); }} />}
            {f.patient_id && quote.error ? <p className="warn" role="alert">{quote.error.message}</p> : null}
            {qd && (
              <p data-pkg-quote="1">
                Giá gói {money(qd.list_price)}{qd.discount ? <> · giảm {money(qd.discount)} ({qd.name}) · <b>thu {money(qd.price)}</b></> : null}
                {!code && qd.auto ? <> · Khuyến mãi tự động: {qd.auto.promotion}, giảm {money(qd.auto.discount_vnd)}{' '}
                  <Button variant="ghost" id="pkg-apply-auto" onClick={() => { setCode(qd.auto.code); setF((o) => ({ ...o, voucher_code: qd.auto.code })); }}>Áp dụng</Button></> : null}
              </p>
            )}
            {held.data && (
              <Table rows={held.data} empty={<Empty text="Bệnh nhân chưa mua gói" icon="package" />} columns={[
                { key: 'package_name', label: 'Gói đã mua' },
                { key: 'expires_at', label: 'Hạn' },
                { key: 'status', label: 'Trạng thái', render: (h) => <Tag tone={h.status === 'active' ? 'ok' : 'bad'}>{PK_STATUS[h.status]}</Tag> },
                { key: 'items', label: 'Còn lại', render: (h) => h.items.map((i) => `${i.name}: ${i.left}/${i.qty}`).join('; ') },
                { key: 'act', label: '', render: (h) => hasRole('manager') && h.status === 'active' && <Button variant="danger" icon="repeat" onClick={() => refund(h)}>Hoàn gói</Button> },
              ]} />
            )}
          </Card>

          {isBook && (
            <form key={formKey} className="card" onSubmit={(e) => { e.preventDefault(); create(e); }}>
              <h3>Tạo gói mới</h3>
              <FormGrid>
                <Field label="Mã"><input name="code" required /></Field>
                <Field label="Tên"><input name="name" required /></Field>
                <Field label="Giá bán (₫)"><input type="number" name="price" min="1" required /></Field>
                <Field label="Hiệu lực (ngày)"><input type="number" name="valid_days" defaultValue={365} min="1" /></Field>
              </FormGrid>
              <p className="muted">Dịch vụ trong gói (số lượt):</p>
              <FormGrid>
                {(svc.data?.services || []).slice(0, 40).map((s) => (
                  <Field key={s.id} label={`${s.code} · ${s.name}`}><input type="number" min="0" data-sv={s.id} placeholder="0" /></Field>
                ))}
              </FormGrid>
              <div className="toolbar"><Button variant="pri" type="submit" icon="plus" busy={creating}>Tạo gói</Button></div>
            </form>
          )}

          <Card title="Danh sách gói">
            <Table rows={pkgs} empty={<Empty text="Chưa có gói khám" icon="package" />} rowClass={(p) => (p.active ? '' : 'muted')} columns={[
              { key: 'code', label: 'Mã' },
              { key: 'name', label: 'Gói' },
              { key: 'items', label: 'Dịch vụ', render: (p) => p.items.map((i) => `${i.name} ×${i.qty}`).join(', ') },
              { key: 'list_value', label: 'Giá trị lẻ', num: true, render: (p) => money(p.list_value) },
              { key: 'price', label: 'Giá bán', num: true, render: (p) => money(p.price) },
              { key: 'valid_days', label: 'Hạn', render: (p) => `${p.valid_days} ngày` },
              { key: 'act', label: '', render: (p) => isBook && <Button variant="ghost" onClick={() => togglePk(p)}>{p.active ? 'Ngừng bán' : 'Bán lại'}</Button> },
            ]} />
          </Card>
        </>
      );
    }}</Async>
  );
}

export function VouchersTab({ isBook }) {
  const st = useApi('/api/finance/vouchers');
  const [from, setFrom] = useState(today().slice(0, 8) + '01');
  const [to, setTo] = useState(today());
  const [rep, setRep] = useState(null);
  const [toggle] = useAction(async (v) => { await fin('/vouchers/' + v.id, 'PUT', { active: !v.active }); }, { after: st.reload });
  const [report] = useAction(async () => setRep(await fin(`/reports/discounts?from=${from}&to=${to}`)));
  return (
    <>
      <p className="tag warn"><Icon name="info" size={14} /> Voucher mới được tạo ở trang <b>Khuyến mãi</b> của CRM (nguồn voucher duy nhất). Thu ngân vẫn nhập mã CRM ở màn hình Thu ngân; các mã cũ bên dưới vẫn dùng được.</p>
      <Card title="Mã cũ (trước khi chuyển sang CRM)">
        <Async state={st}>{(list) => (
          <Table rows={list} empty={<Empty text="Chưa có voucher" icon="megaphone" />} rowClass={(v) => (v.active ? '' : 'muted')} columns={[
            { key: 'code', label: 'Mã' },
            { key: 'name', label: 'Tên' },
            { key: 'value', label: 'Giá trị', num: true, render: (v) => (v.kind === 'pct' ? v.value + '%' : money(v.value)) },
            { key: 'valid', label: 'Hiệu lực', render: (v) => `${v.valid_from || '...'} → ${v.valid_to || '...'}` },
            { key: 'used_count', label: 'Đã dùng', num: true, render: (v) => `${v.used_count}/${v.max_uses}` },
            { key: 'act', label: '', render: (v) => isBook && <Button variant="ghost" onClick={() => toggle(v)}>{v.active ? 'Ngừng' : 'Bật lại'}</Button> },
          ]} />
        )}</Async>
      </Card>
      {isBook && (
        <Card title="Báo cáo giảm giá">
          <div className="toolbar">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Từ ngày" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Đến ngày" />
            <Button icon="chart" onClick={report}>Xem</Button>
          </div>
          {rep && (
            <>
              <Table rows={rep.rows} empty={<Empty text="Không có giảm giá trong kỳ" icon="chart" />} rowKey={(x, i) => i} columns={[
                { key: 'reason', label: 'Lý do' },
                { key: 'applied_by', label: 'Người áp dụng', render: (x) => x.applied_by || '' },
                { key: 'receipts', label: 'Số phiếu', num: true },
                { key: 'total', label: 'Tổng giảm', num: true, render: (x) => money(x.total) },
              ]} />
              {rep.rows.length > 0 && <p><b>Tổng giảm: {money(rep.total)}</b></p>}
            </>
          )}
        </Card>
      )}
    </>
  );
}
