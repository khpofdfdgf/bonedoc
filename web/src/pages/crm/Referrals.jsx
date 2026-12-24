// CRM - Người giới thiệu: CHỈ cho khách hàng (không bác sĩ, nhân viên, đối tác). Quản lý bật chương trình, chọn cách thưởng
// (voucher giảm giá lần sau / tiền mặt) và %; lễ tân ghi "khách mới do ai giới thiệu"; thưởng tự tính khi khách mới trả đủ lần đầu.
// Máy chủ: modules/crm/referral.js. Thưởng tiền mặt do thu ngân chi ở trang Thu ngân.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { date, money } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Icon, Muted, Select, Stat, Stats, Table, Tag, confirmBox, toast } from '../../ui/index.js';

const STATUS = { waiting: ['Chờ khách mới thanh toán', undefined], rewarded: ['Đã có thưởng', 'ok'], paid: ['Đã chi tiền', 'ok'] };
const ONLY_CUSTOMERS = 'Chỉ dành cho khách hàng (người thường). Không áp dụng cho bác sĩ, nhân viên, đối tác.';

export default function Referrals({ isMgr }) {
  const data = useApi('/api/crm/referrals');
  const [n, setN] = useState(0);   // dựng lại form ghi nhận (xóa các ô) sau khi lưu
  return (
    <Async state={data}>{(d) => (
      <>
        {isMgr ? <Config cfg={d.config} onSaved={data.reload} /> : <Muted>{ONLY_CUSTOMERS}</Muted>}
        {d.config.enabled
          ? <AddForm key={n} cfg={d.config} onDone={() => { setN((x) => x + 1); data.reload(); }} />
          : <div className="card warn" data-ref="off">Chương trình giới thiệu đang tắt.{isMgr ? ' Bật ở thẻ cài đặt bên trên.' : ' Quản lý bật ở tab này.'}</div>}
        <List d={d} isMgr={isMgr} reload={data.reload} />
      </>
    )}</Async>
  );
}

function Config({ cfg, onSaved }) {
  const [save, busy] = useAction(async (e) => {
    const b = formData(e.currentTarget);
    return api('/api/crm/referral-config', 'PUT', { enabled: b.enabled, mode: b.mode, pct: b.pct, max_vnd: b.max_vnd, min_amount: b.min_amount, voucher_days: b.voucher_days });
  }, { ok: 'Đã lưu cài đặt giới thiệu', after: onSaved });
  return (
    <Card title="Cài đặt chương trình giới thiệu" icon="settings">
      <form id="ref-config" onSubmit={(e) => { e.preventDefault(); save(e); }}>
        <label className="inline"><input type="checkbox" name="enabled" defaultChecked={cfg.enabled} /> Bật chương trình giới thiệu</label>
        <FormGrid>
          <Field label="Cách thưởng"><Select name="mode" defaultValue={cfg.mode} options={cfg.modes} /></Field>
          <Field label="Thưởng (% số tiền khách mới trả lần đầu)"><input name="pct" type="number" min="1" max="50" step="1" required defaultValue={cfg.pct} /></Field>
          <Field label="Thưởng tối đa (đ)" hint="Để trống = không giới hạn"><input name="max_vnd" type="number" min="1000" step="1000" defaultValue={cfg.max_vnd ?? ''} /></Field>
          <Field label="Khách mới trả từ (đ)" hint="Lần thanh toán nhỏ hơn số này không tính thưởng"><input name="min_amount" type="number" min="0" step="1000" defaultValue={cfg.min_amount || ''} placeholder="0" /></Field>
          <Field label="Hạn voucher (ngày)"><input name="voucher_days" type="number" min="7" max="365" step="1" required defaultValue={cfg.voucher_days} /></Field>
        </FormGrid>
        <Muted>{ONLY_CUSTOMERS} Voucher do hệ thống tự tạo, dùng một lần; thu ngân thấy gợi ý khi người giới thiệu đến khám. Tiền mặt: thu ngân chi ở trang Thu ngân.</Muted>
        <Button variant="pri" type="submit" icon="save" busy={busy}>Lưu cài đặt</Button>
      </form>
    </Card>
  );
}

function AddForm({ cfg, onDone }) {
  const [add, busy] = useAction(async (e) => {
    const b = formData(e.currentTarget);
    const r = await api('/api/crm/referrals', 'POST', { referee: b.referee, referrer: b.referrer, note: b.note });
    toast(`Đã ghi: ${r.referee_name} do ${r.referrer_name} giới thiệu`);
    return r;
  }, { after: onDone });
  return (
    <Card title="Ghi người giới thiệu cho khách mới" icon="user-plus">
      <form id="ref-form" onSubmit={(e) => { e.preventDefault(); add(e); }}>
        <FormGrid>
          <Field label="Khách mới (mã khách hàng hoặc SĐT)"><input name="referee" required autoComplete="off" /></Field>
          <Field label="Người giới thiệu (mã khách hàng hoặc SĐT)"><input name="referrer" required autoComplete="off" /></Field>
          <Field label="Ghi chú"><input name="note" maxLength={200} /></Field>
        </FormGrid>
        <Muted>Khách mới là khách chưa thanh toán ở phòng khám (thanh toán hôm nay vẫn ghi được). Khi khách mới trả đủ lần đầu, người giới thiệu được {cfg.pct}% ({cfg.modes[cfg.mode]}).</Muted>
        <Button variant="pri" type="submit" icon="plus" busy={busy}>Ghi nhận</Button>
      </form>
    </Card>
  );
}

const howText = (x) => {
  if (x.mode === 'voucher') return <>Voucher <code>{x.voucher_code}</code>{x.voucher_used ? ' · đã dùng' : x.voucher_status === 'cancelled' ? ' · đã hủy' : ` · hạn ${(x.voucher_expires || '').slice(0, 10)}`}</>;
  if (x.mode === 'cash') return x.status === 'paid' ? `Tiền mặt · phiếu ${x.paid_voucher_no}` : 'Tiền mặt · chờ thu ngân chi';
  return '';
};

function List({ d, isMgr, reload }) {
  const [del] = useAction(async (x) => {
    if (!(await confirmBox(`Xóa ghi nhận: ${x.referee_name} do ${x.referrer_name} giới thiệu?`, { danger: true, okText: 'Xóa' }))) return;
    await api(`/api/crm/referrals/${x.id}`, 'DELETE');
    toast('Đã xóa');
  }, { after: reload });
  return (
    <Card title="Danh sách giới thiệu" icon="handshake">
      <Stats>
        <Stat label="Lượt giới thiệu" value={d.totals.count} />
        <Stat label="Chờ khách thanh toán" value={d.totals.waiting} />
        <Stat label="Voucher đã tặng" value={money(d.totals.voucher_vnd)} />
        <Stat label="Tiền chờ chi" value={money(d.totals.cash_due_vnd)} />
        <Stat label="Tiền đã chi" value={money(d.totals.cash_paid_vnd)} />
      </Stats>
      <Table rows={d.rows} empty="Chưa có giới thiệu nào" emptyIcon="handshake" columns={[
        { key: 'referee', label: 'Khách mới', render: (x) => <span data-referee={x.referee_code}>{x.referee_name} <span className="muted">{x.referee_code}</span></span> },
        { key: 'referrer', label: 'Người giới thiệu', render: (x) => <>{x.referrer_name} <span className="muted">{x.referrer_code}</span></> },
        {
          key: 'status', label: 'Trạng thái', render: (x) => (
            <>
              <Tag tone={STATUS[x.status]?.[1]}>{STATUS[x.status]?.[0] || x.status}</Tag>
              {x.flag && <div className="muted" data-flag><Icon name="alert-triangle" size={14} /> {x.flag}</div>}
            </>
          ),
        },
        { key: 'reward', label: 'Thưởng', num: true, render: (x) => (x.reward_vnd ? <>{money(x.reward_vnd)}<div className="muted">{x.pct}% của {money(x.base_vnd)}</div></> : '') },
        { key: 'how', label: 'Cách thưởng', render: howText },
        { key: 'created_at', label: 'Ngày ghi', render: (x) => date(x.created_at) },
        ...(isMgr ? [{ key: 'act', label: '', render: (x) => (x.status === 'waiting' ? <Button variant="ghost" icon="trash" onClick={() => del(x)}>Xóa</Button> : null) }] : []),
      ]} />
    </Card>
  );
}
