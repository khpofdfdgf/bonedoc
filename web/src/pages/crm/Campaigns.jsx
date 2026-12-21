// Tab "Chiến dịch": tạo chiến dịch SMS/Zalo/Email, xem trước/gửi thử/chạy, hàng đợi tin nhắn (lịch gửi).
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { date, money } from '../../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox, toast } from '../../ui/index.js';

const KIND = { recall: 'Nhắc tái khám (tin chăm sóc)', birthday: 'Sinh nhật (tiếp thị)', promo: 'Khuyến mãi (tiếp thị)' };

export default function Campaigns({ isMgr }) {
  const cs = useApi('/api/crm/campaigns');
  const segs = useApi('/api/crm/segments');
  const promos = useApi('/api/crm/promotions');
  const box = useApi('/api/crm/outbox');
  const reload = () => { cs.reload(); box.reload(); };
  const [dispatch, dispatching] = useAction(() => api('/api/crm/outbox/dispatch', 'POST'), {
    ok: (r) => `Gửi ${r.sent}, lỗi ${r.failed}, hủy ${r.cancelled}, hoãn ${r.deferred}`, after: reload,
  });

  return (
    <>
      <NewCampaign segs={segs.data || []} promos={promos.data || []} onDone={reload} />
      <Async state={cs}>
        {(list) => (list.length
          ? list.map((c) => <CampaignCard key={c.id} c={c} isMgr={isMgr} onDone={reload} />)
          : <Empty text="Chưa có chiến dịch" icon="megaphone" />)}
      </Async>
      <Card
        title="Hàng đợi tin nhắn"
        icon="message"
        actions={isMgr && <Button variant="ghost" icon="refresh" onClick={dispatch} busy={dispatching}>Gửi các tin đến hạn (mock)</Button>}
      >
        <Async state={box}>
          {(rows) => (
            <Table
              rows={rows}
              empty="Hàng đợi trống"
              emptyIcon="message"
              columns={[
                { key: 'patient_name', label: 'Khách' },
                { key: 'channel', label: 'Kênh' },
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

function NewCampaign({ segs, promos, onDone }) {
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
    if (await create(o)) f.reset();
  };
  return (
    <Card title="Tạo chiến dịch" icon="megaphone">
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Tên"><input name="name" required /></Field>
          <Field label="Loại"><Select name="kind" options={KIND} /></Field>
          <Field label="Kênh"><Select name="channel" options={[['sms', 'SMS'], ['zalo', 'Zalo'], ['email', 'Email']]} /></Field>
          <Field label="Kênh dự phòng"><Select name="fallback_channel" options={[['sms', 'SMS'], ['email', 'Email']]} placeholder="Không" /></Field>
          <Field label="Nhóm khách (khuyến mãi)"><Select name="segment_id" options={segs.map((s) => [s.id, s.name])} placeholder="Tất cả" /></Field>
          <Field label="Ưu đãi kèm (sinh nhật)"><Select name="promotion_id" options={promos.map((p) => [p.id, p.name])} placeholder="Không" /></Field>
          <Field label="Hạn mã ưu đãi (ngày)"><input name="voucher_days" type="number" min="1" placeholder="30" /></Field>
          <Field label="Nội dung ({ten} {ngay_kham} {chi_nhanh} {ma_uu_dai} {han_dung})" style={{ gridColumn: 'span 2' }}><input name="template" required /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={saving}>Tạo chiến dịch</Button></div>
        </FormGrid>
      </form>
      <p className="muted">
        Tin tiếp thị chỉ gửi cho khách đã đồng ý (Nghị định 13/2023/NĐ-CP; chống tin nhắn rác), trong khung giờ cho phép (mặc định 07:00-22:00),
        tối đa 3 tin/ngày/khách, bỏ qua khách trong danh sách không liên hệ (DNC), tự gắn nhãn [QC] và "Soạn HUY để từ chối nhận tin".
        Nội dung chứa từ cấm (ví dụ "khỏi 100%", "tốt nhất") không được xác nhận. Kênh hiện là mô phỏng (mock): cần đăng ký SMS brandname/Zalo OA/email thật.
      </p>
    </Card>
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
        <b>{c.name}</b> <Tag>{KIND[c.kind]}</Tag> <Tag>{c.channel}</Tag>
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
