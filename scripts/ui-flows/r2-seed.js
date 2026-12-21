// Dữ liệu cho kiểm tra 4 trang công khai nhóm R2 (kiosk, theo dõi lượt, TV, đặt lịch).
//   node scripts/ui-check.js --build --entries kiosk,track,tv,booking --users none --seed scripts/ui-flows/r2-seed.js --flow scripts/ui-flows/r2.js
// Tạo: kiosk, bệnh nhân (CCCD + SĐT) và một lượt khám đang chờ, ca làm việc của bác sĩ (để đặt lịch có giờ trống).
// Kết quả để kịch bản r2.js dùng nằm ở global.__r2.
module.exports = async ({ login, log }) => {
  const mgr = await login('quanly_kv1'), rec = await login('tieptan_kv1');
  const out = { kioskToken: '', trackToken: '', cccd: '079090001234', phone: '0912000777' };

  const k = await mgr.post('/api/reception/kiosks', { name: 'Kiosk R2' });
  if (k.status !== 200) throw new Error('tạo kiosk: ' + k.status + ' ' + JSON.stringify(k.data));
  out.kioskToken = k.data.token;

  const room = 'P1';
  const rm = await mgr.post('/api/reception/rooms', { code: room, name: 'Phòng khám 1', active: true });
  if (rm.status !== 200) throw new Error('tạo phòng: ' + rm.status + ' ' + JSON.stringify(rm.data));
  out.room = room;

  const p = await rec.post('/api/reception/patients', { full_name: 'Nguyễn Văn Kiểm', dob: '1990-05-12', gender: 'male', phone: out.phone, national_id: out.cccd, consent: true });
  if (p.status !== 200) throw new Error('tạo bệnh nhân: ' + p.status + ' ' + JSON.stringify(p.data));
  // lượt thứ hai để kiosk còn lấy số (bệnh nhân kiosk dùng là người khác)
  const p2 = await rec.post('/api/reception/patients', { full_name: 'Trần Thị Theo Dõi', dob: '1985-01-02', gender: 'female', phone: '0912000778', consent: true });
  const v = await rec.post('/api/reception/visits', { patient_id: (p2.data.id ?? p2.data.patient?.id), room, reason: 'Đau họng' });
  if (v.status !== 200) throw new Error('đăng ký khám: ' + v.status + ' ' + JSON.stringify(v.data));
  out.trackToken = new URL(v.data.qr_url, 'http://x').searchParams.get('t') || '';
  out.display_no = v.data.display_no;

  // Đặt lịch online cần bác sĩ còn giờ trống: bác sĩ đã có hồ sơ nhân sự mà chưa xếp ca bị module nhân sự chặn,
  // nên thử từng bác sĩ (công khai) và lấy người đầu tiên có giờ trống trong 3 ngày tới.
  const day = (n) => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const docs = (await mgr.get('/api/public/booking/doctors')).data || [];
  for (const d of docs) {
    for (let n = 1; n <= 3 && !out.doctorId; n++) {
      const s = await mgr.get(`/api/public/booking/slots?doctor_id=${d.id}&date=${day(n)}`);
      if (s.data?.slots?.length) { out.doctorId = d.id; out.branchId = d.branch_id; out.bookDate = day(n); }
    }
  }
  if (!out.doctorId) log('  (r2-seed) CẢNH BÁO: không bác sĩ nào còn giờ trống để thử đặt lịch');
  global.__r2 = out;
  log(`  (r2-seed) kiosk, lượt ${out.display_no} phòng ${room}, bác sĩ #${out.doctorId}`);
  return { urls: [`/modules/queue_kiosk.html?k=${encodeURIComponent(out.kioskToken)}&clinic=PK001`, `/modules/queue_track.html?t=${encodeURIComponent(out.trackToken)}&clinic=PK001`] };
};
