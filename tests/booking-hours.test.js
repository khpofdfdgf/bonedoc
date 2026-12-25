// Giờ đặt lịch: chặn ngoài giờ mở/đóng cửa và giờ nghỉ trưa, kể cả nghỉ trưa riêng từng bộ phận.
const test = require('node:test');
const assert = require('node:assert');
const { startPA } = require('./pa_helper');

const localDay = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const tomorrow = () => { const d = new Date(Date.now() + 864e5); return localDay(d); };

test('booking hours: slots and bookings respect open/close, lunch, department lunch', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const mgr = await s.staff('PKA', 'quanly');
    const doc = await s.staff('PKA', 'bacsi');
    const date = tomorrow();
    for (let wd = 0; wd < 7; wd++) {
      const r = await mgr.post('/api/reception/schedules', { doctor_id: doc.me.id, weekday: wd, start_time: '08:00', end_time: '18:00', slot_min: 15 });
      assert.equal(r.status, 200, JSON.stringify(r.data));
    }
    const save = await mgr.put('/api/reception/booking-hours', { open_time: '08:00', close_time: '17:00', lunch_start: '11:30', lunch_end: '13:00', departments: [] });
    assert.equal(save.status, 200, JSON.stringify(save.data));
    const get = await mgr.get('/api/reception/booking-hours');
    assert.equal(get.status, 200);
    assert.equal(get.data.open_time, '08:00');
    assert.equal(get.data.lunch_start, '11:30');

    const slots = await doc.get(`/api/reception/slots?doctor_id=${doc.me.id}&date=${date}`);
    assert.equal(slots.status, 200, JSON.stringify(slots.data));
    const has = (t) => slots.data.slots.includes(`${date}T${t}`);
    assert.ok(has('08:00'));
    assert.ok(!has('07:45'));
    assert.ok(!has('17:00'));
    assert.ok(!has('11:30') && !has('12:45'));
    assert.ok(has('13:00'));

    const bookAt = (time) => s.inClinic('PKA', (svc, db) => {
      db.run("INSERT INTO settings(key, value) VALUES ('patientapp.booking_choose_doctor', '1') ON CONFLICT(key) DO UPDATE SET value = '1'");
      const cv = svc.booking.consent().version;
      return svc.booking.book({ doctor_id: doc.me.id, start_at: `${date}T${time}`, full_name: 'Nguyen Test', phone: '0900000001', dob: '1990-01-01', consent_version: cv }, { source: 'app' });
    });
    assert.throws(() => bookAt('12:00'), (e) => e.status === 409 && /nghỉ trưa/.test(e.message));
    assert.throws(() => bookAt('18:00'), (e) => e.status === 409 && /08:00 đến 17:00/.test(e.message));

    // Bộ phận có giờ nghỉ trưa riêng: đè giờ chung.
    s.inClinic('PKA', (svc, db) => {
      db.run("INSERT OR IGNORE INTO hr_departments(name, active) VALUES ('Khoa Nội', 1)");
      let emp = db.get('SELECT id FROM hr_employees WHERE user_id = ?', doc.me.id);
      if (emp) db.run("UPDATE hr_employees SET department = 'Khoa Nội' WHERE id = ?", emp.id);
      else {
        db.run("INSERT INTO hr_employees(code, user_id, full_name, dob, national_id_enc, national_id_hash, position, department, join_date) VALUES (?,?,?,?,?,?,?,?,?)",
          'NVTEST' + doc.me.id, doc.me.id, 'BS Thử', '1980-01-01', 'x', 'hash-test-' + doc.me.id, 'Bác sĩ', 'Khoa Nội', '2020-01-01');
        emp = db.get('SELECT id FROM hr_employees WHERE user_id = ?', doc.me.id);
      }
      db.run("INSERT OR IGNORE INTO hr_licenses(employee_id, type, number, expires_at) VALUES (?,?,?,?)", emp.id, 'practice', 'TEST-LIC-' + doc.me.id, '2040-01-01');
      db.run("INSERT INTO hr_shifts(employee_id, work_date, start_time, end_time, kind, status, published) VALUES (?,?,?,?,?, 'active', 1)", emp.id, date, '08:00', '18:00', 'doctor');
    });
    const saveDept = await mgr.put('/api/reception/booking-hours', { open_time: '08:00', close_time: '17:00', lunch_start: '11:30', lunch_end: '13:00', departments: [{ name: 'Khoa Nội', lunch_start: '12:00', lunch_end: '13:30' }] });
    assert.equal(saveDept.status, 200, JSON.stringify(saveDept.data));
    const slots2 = await doc.get(`/api/reception/slots?doctor_id=${doc.me.id}&date=${date}`);
    const has2 = (t) => slots2.data.slots.includes(`${date}T${t}`);
    assert.ok(has2('11:45'), 'bộ phận nghỉ 12:00-13:30 nên 11:45 vẫn trống');
    assert.ok(!has2('12:00') && !has2('13:15'));
    assert.ok(has2('13:30'));
    assert.throws(() => bookAt('13:00'), (e) => e.status === 409 && /Khoa Nội/.test(e.message));
  } finally { await s.stop(); }
});

test('booking hours: invalid ranges rejected', async () => {
  const s = await startPA({ clinics: ['PKA'] });
  try {
    const mgr = await s.staff('PKA', 'quanly');
    const bad1 = await mgr.put('/api/reception/booking-hours', { open_time: '08:00', close_time: '07:00' });
    assert.equal(bad1.status, 400);
    const bad2 = await mgr.put('/api/reception/booking-hours', { lunch_start: '12:00', lunch_end: '11:00' });
    assert.equal(bad2.status, 400);
    const bad3 = await mgr.put('/api/reception/booking-hours', { lunch_start: '12:00' });
    assert.equal(bad3.status, 400);
  } finally { await s.stop(); }
});