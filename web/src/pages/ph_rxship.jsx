// Đơn thuốc giao tận nơi: danh sách yêu cầu từ bác sĩ, dược sĩ soạn, đóng gói, niêm phong, tạo đơn giao.
// Thuốc kê đơn chỉ giao sau khi bác sĩ ký và dược sĩ phát/đóng gói; không đóng gói đơn có thuốc kiểm soát đặc biệt.
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { money } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Table, Tag, Toolbar } from '../ui/index.js';

const DL = { packed: 'Đã đóng gói', assigned: 'Đã gán người giao', in_transit: 'Đang giao', delivered: 'Đã giao', failed: 'Giao thất bại', returned: 'Hoàn về kho', cancelled: 'Hủy', pending: 'Chờ' };

export default function PhRxship() {
  const { hasRole } = useSession();
  const canPack = hasRole('pharmacist');
  const st = useApi('/api/ph/rx-delivery/pending');
  return (
    <div data-page="ph_rxship">
      <Async state={st}>
        {(r) => (!r.available
          ? <Card><Empty text="Chưa có yêu cầu giao thuốc từ module khám bệnh" icon="map-pin" /></Card>
          : (
            <>
              <Toolbar>
                <span className="muted grow">Chỉ đóng gói đơn đã được bác sĩ ký. Hệ thống phát thuốc theo FEFO, không đóng gói đơn có thuốc kiểm soát đặc biệt (gây nghiện, hướng thần, tiền chất, phóng xạ, độc).</span>
                <Button icon="refresh" onClick={st.reload}>Làm mới</Button>
              </Toolbar>
              {r.items.length
                ? r.items.map((p) => <PackCard key={p.prescription_id} p={p} canPack={canPack} onDone={st.reload} />)
                : <Card><Empty text="Không có đơn chờ đóng gói" icon="truck" /></Card>}
              <Card title="Đơn đã đóng gói">
                <Table rows={r.packs} empty={<Empty text="Chưa có" icon="package" />} columns={[
                  { key: 'code', label: 'Phiếu' },
                  { key: 'rx_code', label: 'Đơn thuốc' },
                  { key: 'patient_name', label: 'Bệnh nhân' },
                  { key: 'seal_code', label: 'Niêm phong', render: (k) => <>{k.seal_code}{k.requires_cold && <> <Tag tone="warn">Lạnh</Tag></>}</> },
                  { key: 'cod_amount', label: 'Thu hộ', num: true, render: (k) => money(k.cod_amount) },
                  { key: 'delivery_status', label: 'Giao hàng', render: (k) => <Tag>{DL[k.delivery_status] || k.delivery_status}</Tag> },
                ]} />
              </Card>
            </>
          ))}
      </Async>
    </div>
  );
}

function PackCard({ p, canPack, onDone }) {
  const [pack, busy] = useAction(async (body) => api(`/api/ph/rx-delivery/${p.prescription_id}/pack`, 'POST', body), {
    ok: (x) => 'Đã đóng gói, mã niêm phong ' + x.seal_code,
    after: onDone,
  });
  const submit = (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    pack({ recipient_name: f.recipient_name, recipient_phone: f.recipient_phone, address: f.address, cod_amount: Number(f.cod_amount) || 0, courier_note: String(f.courier_note || '').trim() || undefined });
  };
  return (
    <form className="card" onSubmit={submit} data-rx={p.prescription_id}>
      <Toolbar>
        <h3 style={{ margin: 0 }}>{p.code} · {p.patient_name}</h3>
        {p.signed ? <Tag tone="ok">Đã ký</Tag> : <Tag tone="bad">Chưa ký</Tag>}
        {p.has_controlled && <Tag tone="bad">Có thuốc kiểm soát đặc biệt</Tag>}
        {p.has_cold && <Tag tone="warn">Thuốc lạnh</Tag>}
        {p.short && <Tag tone="warn">Thiếu tồn</Tag>}
        {p.expired && <Tag tone="bad">Quá hạn đơn</Tag>}
      </Toolbar>
      <Table rows={p.items} rowKey={(i, k) => i.id ?? k} columns={[
        { key: 'drug_name', label: 'Thuốc', render: (i) => <>{i.drug_name} {i.controlled && <Tag tone="bad">Chặn</Tag>}{i.cold && <> <Tag tone="warn">Lạnh</Tag></>}</> },
        { key: 'remaining', label: 'Cần giao', num: true, render: (i) => `${i.remaining} ${i.unit || ''}` },
        { key: 'in_stock', label: 'Tồn bán được', num: true },
      ]} />
      {canPack && (
        <>
          <FormGrid style={{ marginTop: 10 }}>
            <Field label="Người nhận"><input name="recipient_name" defaultValue={p.request?.recipient_name || p.patient_name} /></Field>
            <Field label="Điện thoại"><input name="recipient_phone" defaultValue={p.request?.phone || ''} /></Field>
            <Field label="Địa chỉ giao"><input name="address" defaultValue={p.request?.address || ''} /></Field>
            <Field label="Tiền thu hộ (₫)"><input name="cod_amount" type="number" min="0" step="1" defaultValue={0} /></Field>
            <Field label="Ghi chú cho người giao"><input name="courier_note" maxLength={200} placeholder="Ghi chú cho người giao. Không ghi bệnh, tên thuốc." /></Field>
          </FormGrid>
          <Toolbar style={{ margin: '10px 0 0' }}>
            <Button variant="pri" type="submit" icon="package" busy={busy} disabled={p.has_controlled || !p.signed || p.short || p.expired}>Đóng gói &amp; niêm phong</Button>
          </Toolbar>
        </>
      )}
    </form>
  );
}
