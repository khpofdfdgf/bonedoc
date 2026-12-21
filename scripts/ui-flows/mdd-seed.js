// Dữ liệu cho kịch bản mdd.js (nhóm DD, app Điều dưỡng): 4 bệnh nhân đã check-in (chưa đo sinh hiệu), một người có thủ thuật "Tiêm bắp" do bác sĩ chỉ định.
// Dùng API thật (tiếp tân đăng ký, bác sĩ gọi khám + chỉ định). Kết quả cho kịch bản ở global.__dd.
module.exports = async ({ login }) => {
  const rec = await login('tieptan_kv1'), doc = await login('bacsi_kv1');
  const must = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const people = [
    { full_name: 'Nguyễn Thị Lan', dob: '1988-04-12', gender: 'female' },
    { full_name: 'Trần Văn Hùng', dob: '1962-09-30', gender: 'male' },
    { full_name: 'Lê Minh Châu', dob: '2001-01-20', gender: 'female' },
    { full_name: 'Phạm Quốc Đạt', dob: '1995-06-05', gender: 'male' },
  ];
  const out = [];
  for (const [i, p] of people.entries()) {
    const pr = must(await rec.post('/api/reception/patients', { ...p, phone: '09120007' + String(10 + i), consent: true }), 'tạo bệnh nhân');
    const pid = pr.id ?? pr.patient?.id;
    const v = must(await rec.post('/api/reception/visits', { patient_id: pid, reason: 'Khám tổng quát (kịch bản DD)', room: i % 2 ? 'PK2' : 'PK1' }), 'đăng ký khám');
    out.push({ ...p, patient_id: pid, visit_id: v.visit_id ?? v.id, code: v.patient_code, display_no: v.display_no });
  }
  // Bệnh nhân 3: bác sĩ gọi khám rồi chỉ định thủ thuật tiêm bắp cho điều dưỡng
  const st = must(await doc.post(`/api/clinical/visits/${out[2].visit_id}/start`), 'bác sĩ gọi khám');
  const svcs = must(await doc.get('/api/clinical/services?q=Tiêm'), 'dịch vụ');
  const tiem = svcs.find((s) => s.category === 'procedure');
  if (!tiem) throw new Error('không có dịch vụ thủ thuật mẫu');
  const od = must(await doc.post(`/api/clinical/encounters/${st.encounter_id}/orders`, { service_id: tiem.id, note: 'Tiêm bắp mông phải' }), 'chỉ định thủ thuật');
  out[2].order_id = od.id; out[2].service = tiem.name;
  global.__dd = { people: out };
};
