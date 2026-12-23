// Cài đặt app bệnh nhân của phòng khám (mọi khóa patientapp.*). Lưu một lần, máy chủ kiểm tra từng giá trị.
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useApi, useAction } from '../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Muted, Select } from '../ui/index.js';

const K = 'patientapp.';
const GROUPS = [
  ['Chung', [
    ['enabled', 'bool', 'Bật app bệnh nhân', 'Tắt thì phòng khám không hiện trên app, không nhận đặt lịch và liên kết mới.'],
  ]],
  ['Kết quả xét nghiệm, chẩn đoán hình ảnh', [
    ['results_policy', 'policy', 'Cách hiện kết quả', 'Tự hiện: kết quả đã duyệt hiện cho bệnh nhân. Nhân viên phát hành: chỉ hiện khi nhân viên bấm cho hiện ở trang "Kết quả trên app bệnh nhân".'],
    ['results_delay_hours', 'int:0:168', 'Chờ trước khi hiện (giờ)', 'Chỉ áp dụng khi chọn "tự hiện". Để bác sĩ báo trực tiếp trước. 0 = hiện ngay sau khi duyệt, tối đa 168 giờ.'],
    ['critical_hold', 'bool', 'Giữ kết quả nguy kịch', 'Kết quả có chỉ số nguy kịch chỉ hiện sau khi bác sĩ bấm "Đã báo bệnh nhân, cho hiện". Nên để bật.'],
  ]],
  ['Thông tin hiện trong hồ sơ khám', [
    ['show_diagnosis', 'bool', 'Hiện chẩn đoán', 'Chỉ hiện chẩn đoán của lượt khám đã hoàn tất.'],
    ['show_prescriptions', 'bool', 'Hiện đơn thuốc và thuốc đang dùng', ''],
    ['show_invoices', 'bool', 'Hiện phiếu thu', ''],
  ]],
  ['Đặt lịch', [
    ['booking_enabled', 'bool', 'Cho đặt lịch qua app', ''],
    ['booking_auto_confirm', 'bool', 'Xác nhận lịch ngay', 'Lịch đặt từ app (số điện thoại đã xác minh) được xác nhận ngay, trừ người vắng nhiều lần.'],
    ['booking_days_ahead', 'int:1:365', 'Cho đặt trước tối đa (ngày)', ''],
    ['booking_choose_doctor', 'bool', 'Cho bệnh nhân chọn bác sĩ', 'Tắt (mặc định): bệnh nhân chỉ chọn ngày giờ, phòng khám tự xếp bác sĩ còn trống. Bật: bệnh nhân chọn bác sĩ; bác sĩ bận thì chọn người khác. Áp dụng cho app, trang đặt lịch trên web và Zalo.'],
  ]],
  ['Liên kết hồ sơ và chia sẻ', [
    ['claim_days', 'int:1:365', 'Mã nhận hồ sơ có hiệu lực (ngày)', 'Mã QR "nhận hồ sơ trên app" in trên phiếu, đơn thuốc.'],
    ['claim_on_prescription', 'bool', 'In mã nhận hồ sơ trên đơn thuốc', 'Chỉ in khi bệnh nhân chưa liên kết app.'],
    ['share_enabled', 'bool', 'Tham gia chia sẻ tóm tắt liên phòng khám', 'Chỉ có tác dụng khi bệnh nhân tự đồng ý. Tắt thì phòng khám không cho và không xem được dữ liệu của phòng khám khác.'],
  ]],
];

export default function PaSettings() {
  const st = useApi('/api/pa-records/settings');
  const [v, setV] = useState(null);
  useEffect(() => { if (st.data) setV(st.data.settings); }, [st.data]);
  const [save, saving] = useAction(() => api('/api/pa-records/settings', 'PUT', { settings: v }), { ok: 'Đã lưu cài đặt app bệnh nhân', after: st.reload });
  const set = (k, val) => setV((o) => ({ ...o, [K + k]: val }));
  return (
    <Async state={st}>
      {() => (v ? (
        <form onSubmit={(e) => { e.preventDefault(); save(); }}>
          {GROUPS.map(([title, rows]) => (
            <Card key={title} title={title}>
              <FormGrid>
                {rows.map(([k, type, label, hint]) => (
                  <Field key={k} label={label} hint={hint}>
                    {type === 'bool' ? (
                      <Select value={v[K + k]} onChange={(e) => set(k, e.target.value)} options={[['1', 'Bật'], ['0', 'Tắt']]} />
                    ) : type === 'policy' ? (
                      <Select value={v[K + k]} onChange={(e) => set(k, e.target.value)} options={[['after_approval', 'Tự hiện sau khi duyệt'], ['manual', 'Nhân viên phát hành từng kết quả']]} />
                    ) : (
                      <input type="number" inputMode="numeric" min={type.split(':')[1]} max={type.split(':')[2]} value={v[K + k]} onChange={(e) => set(k, e.target.value)} />
                    )}
                  </Field>
                ))}
              </FormGrid>
            </Card>
          ))}
          <p><Muted>Tin nhắn ngoài app (SMS, Zalo) không bao giờ ghi chẩn đoán, kết quả hay tên thuốc.</Muted></p>
          <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cài đặt</Button>
        </form>
      ) : null)}
    </Async>
  );
}
