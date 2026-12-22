// Tab "Chiến dịch": tạo chiến dịch App/SMS/Zalo/Email, xem trước/gửi thử/chạy, hàng đợi tin nhắn (lịch gửi).
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox, toast } from '../../ui/index.js';

const noAccent = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const CH = { app: 'App', sms: 'SMS', zalo: 'Zalo', email: 'Email' };
const KIND = { recall: 'Nhắc tái khám (tin chăm sóc)', birthday: 'Sinh nhật (tiếp thị)', promo: 'Khuyến mãi (tiếp thị)' };

export default function Campaigns({ isMgr }) {
  const cs = useApi('/api/crm/campaigns');
  const segs = useApi('/api/crm/segments');
  const promos = useApi('/api/crm/promotions');
  const box = useApi('/api/crm/outbox');
  const info = useApi('/api/crm/sms-info');
  const reload = () => { cs.reload(); box.reload(); };
  const [dispatch, dispatching] = useAction(() => api('/api/crm/outbox/dispatch', 'POST'), {
    ok: (r) => `Gửi ${r.sent}, lỗi ${r.failed}, hủy ${r.cancelled}, hoãn ${r.deferred}`, after: reload,
  });

  return (
    <>
      {isMgr && <SmsUsage />}
      <NewCampaign segs={segs.data || []} promos={promos.data || []} info={info.data} onDone={reload} />
      <Async state={cs}>
        {(list) => (list.length
          ? list.map((c) => <CampaignCard key={c.id} c={c} isMgr={isMgr} onDone={reload} />)
          : <Empty text="Chưa có chiến dịch" icon="megaphone" />)}
      </Async>
      <Card
        title="Hàng đợi tin nhắn"
        icon="message"
        actions={isMgr && <Button variant="ghost" icon="refresh" onClick={dispatch} busy={dispatching}>Gửi các tin đến hạn</Button>}
      >
        <Async state={box}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Hàng đợi trống"
              emptyIcon="message"
              columns={[
                { key: 'patient_name', label: 'Khách' },
                { key: 'channel', label: 'Kênh', render: (m) => CH[m.channel] ?? m.channel },
                { key: 'category', label: 'Loại', render: (m) => (m.category === 'marketing' ? 'Tiếp thị' : 'Chăm sóc') },
                { key: 'scheduled_at', label: 'Giờ gửi', render: (m) => date(m.scheduled_at) },
                { key: 'status', label: 'Trạng thái', render: (m) => `${m.status ?? ''} ${m.error ?? ''}` },
                { key: 'body', label: 'Nội dung' },
              ]}
            />
          )}
        </Async>
      </Card>
    </>
  );
}

// Ô "Tin SMS tháng này" (chỉ chủ / quản lý): số tin, số đoạn, đã nhận của riêng phòng khám, từ cổng SMS dùng chung.
function SmsUsage() {
  const u = useApi('/api/crm/sms-usage');
  return (
    <Async state={u}>
      {(r) => (r.available ? (
        <Card title="Tin SMS tháng này" icon="message">
          <Stats>
            <Stat label="Số tin" value={r.messages} />
            <Stat label="Số đoạn tin" value={r.segments} />
            <Stat label="Đã nhận" value={r.delivered} />
            <Stat label="Lỗi" value={r.failed} />
          </Stats>
          <p className="muted">
            {r.live ? 'Tin gửi thật qua cổng SMS của hệ thống.' : 'Cổng SMS đang ở chế độ thử (mô phỏng), tin chưa gửi thật.'} Tháng {r.month}.
          </p>
        </Card>
      ) : null)}
    </Async>
  );
}

function NewCampaign({ segs, promos, info, onDone }) {
  const [kind, setKind] = useState('recall');
  const [channel, setChannel] = useState('sms');
  const [fallback, setFallback] = useState('');
  const [tpl, setTpl] = useState('');
  const [create, saving] = useAction(async (o) => {
    const c = await api('/api/crm/campaigns', 'POST', o);
    (c.warnings || []).forEach((w) => toast(w, true));
    return c;
  }, { ok: 'Đã tạo chiến dịch', after: onDone });
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const o = formData(f);
    for (const k of ['fallback_channel', 'promotion_id', 'voucher_days']) if (!o[k]) delete o[k];
    o.segment_id = o.segment_id ? Number(o.segment_id) : null;
    if (o.promotion_id) o.promotion_id = Number(o.promotion_id);
    if (await create(o)) { f.reset(); setKind('recall'); setChannel('sms'); setFallback(''); setTpl(''); }
  };
  return (
    <Card title="Tạo chiến dịch" icon="megaphone">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Tên"><input name="name" required /></Field>
          <Field label="Loại"><Select name="kind" options={KIND} value={kind} onChange={(e) => setKind(e.target.value)} /></Field>
          <Field label="Kênh"><Select name="channel" options={[['app', 'App người bệnh (miễn phí)'], ['sms', 'SMS'], ['zalo', 'Zalo'], ['email', 'Email']]} value={channel} onChange={(e) => setChannel(e.target.value)} /></Field>
          <Field label="Kênh dự phòng"><Select name="fallback_channel" options={[['sms', 'SMS'], ['email', 'Email']]} placeholder="Không" value={fallback} onChange={(e) => setFallback(e.target.value)} /></Field>
          <Field label="Nhóm khách (khuyến mãi)"><Select name="segment_id" options={segs.map((s) => [s.id, s.name])} placeholder="Tất cả" /></Field>
          <Field label="Ưu đãi kèm (sinh nhật)"><Select name="promotion_id" options={promos.map((p) => [p.id, p.name])} placeholder="Không" /></Field>
          <Field label="Hạn mã ưu đãi (ngày)"><input name="voucher_days" type="number" min="1" placeholder="30" /></Field>
          <Field label="Nội dung ({ten} {ngay_kham} {chi_nhanh} {ma_uu_dai} {han_dung})" style={{ gridColumn: 'span 2' }}><input name="template" required maxLength={600} value={tpl} onChange={(e) => setTpl(e.target.value)} /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={saving}>Tạo chiến dịch</Button></div>
        </FormGrid>
      </form>
      <SmsPreview kind={kind} channel={channel} fallback={fallback} tpl={tpl} info={info} />
      <p className="muted">
        Tin tiếp thị chỉ gửi cho khách đã đồng ý (Nghị định 13/2023/NĐ-CP; chống tin nhắn rác), trong khung giờ cho phép (mặc định 07:00-22:00),
        tối đa 3 tin/ngày/khách, bỏ qua khách trong danh sách không liên hệ (DNC), tự gắn nhãn [QC] và cách từ chối nhận tin.
        Nội dung chứa từ cấm (ví dụ "khỏi 100%", "tốt nhất") không được xác nhận. Kênh App gửi vào hộp thư trong app người bệnh (không tốn cước; khách chưa dùng app thì chuyển kênh dự phòng hoặc hủy). Kênh SMS gửi qua cổng SMS của hệ thống (chỉ gửi thật khi quản trị đã cấu hình); Zalo và email vẫn là mô phỏng.
      </p>
    </Card>
  );
}

// Xem trước tin SMS: tin chăm sóc dùng mẫu cố định của cổng; tin quảng cáo có giới hạn độ dài và dòng từ chối do cổng thêm vào cuối.
function SmsPreview({ kind, channel, fallback, tpl, info }) {
  const sms = channel === 'sms' || fallback === 'sms';
  if (!sms) return null;
  if (kind === 'recall') {
    return (
      <p className="muted" data-testid="sms-care-note">
        SMS dùng mẫu cố định cho tin chăm sóc (nhắc khám lại): &quot;... nhắc bạn đến khám lại theo hẹn của bác sĩ. Cần đặt lịch vui lòng gọi ...&quot;.
        Nội dung bạn soạn chỉ dùng cho Zalo / email và không được chứa từ quảng cáo (khuyến mãi, giảm giá, ưu đãi, quà tặng, miễn phí, combo, voucher, %).
      </p>
    );
  }
  const max = info?.ad_max_chars ?? 370, len = noAccent(tpl).length;
  const optout = info?.ads_optout
    ? `Dòng từ chối cổng sẽ thêm vào cuối tin: "${info.ads_optout}"`
    : info?.gateway ? 'Dòng từ chối: chưa cấu hình, gửi thật sẽ bị chặn' : 'Cổng SMS chưa nối: tin chỉ mô phỏng, cuối tin ghi cách từ chối nhận tin';
  return (
    <div data-testid="sms-ad-preview">
      <p className={len > max ? 'warn' : 'muted'} style={len > max ? { fontWeight: 400 } : undefined}>
        Độ dài sau khi bỏ dấu: {len}/{max} ký tự (chừa chỗ cho chữ QC và dòng từ chối do cổng thêm).
      </p>
      <p className="muted">{optout}</p>
    </div>
  );
}

function CampaignCard({ c, isMgr, onDone }) {
  const [run, busy] = useAction(async (mode) => {
    const r = await api(`/api/crm/campaigns/${c.id}/run`, 'POST', { dry_run: mode === 'dry', limit: mode === 'one' ? 1 : undefined });
    const x = r.excluded;
    toast(`${mode === 'dry' ? 'Sẽ gửi' : 'Đã xếp hàng'} ${r.queued}; loại: không đồng ý ${x.no_consent}, đã từ chối ${x.opted_out}, DNC ${x.dnc}, quá số tin/ngày ${x.daily_limit}, thiếu liên lạc ${x.no_contact}, trùng ${x.duplicate}, đã khám ${x.visited}`);
  }, { after: onDone });
  const [confirmAd, confirming] = useAction(() => api(`/api/crm/campaigns/${c.id}/confirm-ad`, 'POST', { confirm: true }), { ok: 'Đã xác nhận nội dung quảng cáo', after: onDone });
  const doConfirm = async () => {
    if (await confirmBox('Tôi xác nhận nội dung quảng cáo này phù hợp quy định về quảng cáo và khám chữa bệnh.', { okText: 'Xác nhận' })) confirmAd();
  };
  const s = c.summary;
  return (
    <Card>
      <div className="toolbar">
        <b>{c.name}</b> <Tag>{KIND[c.kind]}</Tag> <Tag>{CH[c.channel] ?? c.channel}</Tag>
        {c.needs_ad_confirmation && (c.ad_confirmed ? <Tag tone="ok">Đã xác nhận nội dung QC</Tag> : <Tag tone="warn">Chờ xác nhận nội dung QC</Tag>)}
      </div>
      <div className="muted">{c.template}</div>
      {c.warnings.map((w) => <div key={w} className="warn" style={{ fontWeight: 400 }}><Icon name="alert-triangle" size={14} /> {w}</div>)}
      <Stats>
        <Stat label="Đã gửi" value={s.sent} />
        <Stat label="Thành công" value={s.success} />
        <Stat label="Thất bại" value={s.failed} />
        <Stat label="Đã xem" value={s.read} />
        <Stat label="Chi phí (ước tính)" value={money(s.cost_vnd)} />
      </Stats>
      <Toolbar>
        {c.needs_ad_confirmation && isMgr && <Button variant="ghost" icon="check" onClick={doConfirm} busy={confirming}>Xác nhận nội dung quảng cáo</Button>}
        <Button variant="ghost" icon="eye" onClick={() => run('dry')} disabled={busy}>Xem trước người nhận</Button>
        <Button variant="ghost" icon="phone" onClick={() => run('one')} disabled={busy}>Gửi thử 1 khách</Button>
        <Button variant="pri" icon="megaphone" onClick={() => run('run')} disabled={busy}>Chạy chiến dịch</Button>
      </Toolbar>
    </Card>
  );
}
