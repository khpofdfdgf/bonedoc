// Lộ trình bệnh nhân theo từng phòng khám: các mốc khám, xét nghiệm, đơn thuốc, lịch hẹn.
// Dữ liệu từ GET /api/patient/records/:code/journey; cursor nối tiếp bằng next_cursor.
import { useEffect, useMemo, useRef, useState } from 'react';
import { date, day, dmy, papi, qs, usePapi } from '../lib.js';
import { Badge, Btn, Card, Chips, Empty, Item, Load, Screen, Section } from '../ui.jsx';

export const tab = 'records';

const KIND = {
  appointment: { icon: 'calendar', label: 'Lịch hẹn' },
  visit_registered: { icon: 'file-medical', label: 'Tiếp nhận' },
  visit_started: { icon: 'stethoscope', label: 'Bắt đầu khám' },
  exam_completed: { icon: 'stethoscope', label: 'Hoàn tất khám' },
  visit_closed: { icon: 'check', label: 'Kết thúc lượt khám' },
  service_ordered: { icon: 'flask', label: 'Chỉ định' },
  sample_collected: { icon: 'flask', label: 'Lấy mẫu' },
  service_in_progress: { icon: 'clock', label: 'Đang thực hiện' },
  service_completed: { icon: 'check', label: 'Có kết quả' },
  prescription_issued: { icon: 'pill', label: 'Đơn thuốc' },
  medication_delivered: { icon: 'package', label: 'Giao thuốc' },
  followup_due: { icon: 'calendar-clock', label: 'Tái khám' },
};
const RESULT = {
  waiting: ['muted', 'Chưa thực hiện'],
  processing: ['warn', 'Đang xử lý'],
  ready: ['ok', 'Đã có kết quả'],
};
const APPT = {
  pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', arrived: 'Đã đến',
  in_progress: 'Đang khám', done: 'Đã khám', cancelled: 'Đã hủy', no_show: 'Không đến',
};
const fresh = () => ({ items: [], next: undefined, busy: false, error: null });

function groupsOf(items) {
  const out = [];
  for (const m of items) {
    const key = day(m.at);
    const last = out[out.length - 1];
    if (!last || last.key !== key) out.push({ key, items: [m] });
    else last.items.push(m);
  }
  return out;
}

function Milestone({ m, clinic }) {
  const meta = KIND[m.kind] || { icon: 'clock' };
  const badges = [];
  if (m.planned) badges.push(<Badge key="planned" tone="info">Dự kiến</Badge>);
  if (m.result_status && RESULT[m.result_status]) badges.push(<Badge key="result" tone={RESULT[m.result_status][0]}>{RESULT[m.result_status][1]}</Badge>);
  else if (m.kind === 'appointment' && !m.planned && APPT[m.status]) badges.push(<Badge key="status" tone="muted">{APPT[m.status]}</Badge>);
  const bits = [
    m.time_precision === 'minute' ? date(m.at).slice(11, 16) : '',
    m.doctor_name ? `Bác sĩ: ${m.doctor_name}` : '',
    m.visit_code ? `Lượt ${m.visit_code}` : '',
    m.diagnosis?.primary_text || '',
    m.prescription?.code ? `Đơn ${m.prescription.code}` : '',
  ].filter(Boolean);
  const href = m.result
    ? `#result?clinic=${encodeURIComponent(clinic)}&kind=${encodeURIComponent(m.result.kind)}&id=${encodeURIComponent(m.result.id)}`
    : undefined;
  return <Item icon={meta.icon} title={m.title} sub={bits.join(' · ')} href={href}
    right={badges.length ? <span className="pa-row">{badges}</span> : null} />;
}

function ClinicJourney({ rows, profile, requested }) {
  const initial = rows.some((r) => r.tenant_code === requested) ? requested : rows[0]?.tenant_code;
  const [clinic, setClinic] = useState(initial || '');
  useEffect(() => {
    if (!rows.some((r) => r.tenant_code === clinic)) setClinic(initial || '');
  }, [rows, clinic, initial]);
  const row = rows.find((r) => r.tenant_code === clinic);
  const base = clinic ? `/records/${encodeURIComponent(clinic)}/journey` + qs({ profile_id: profile.id, limit: 50 }) : null;
  const st = usePapi(base);
  const [more, setMore] = useState(fresh);
  const reqRef = useRef(0);
  const abortRef = useRef(null);
  const baseRef = useRef(base);
  baseRef.current = base;
  useEffect(() => {
    reqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setMore(fresh());
    return () => { reqRef.current += 1; abortRef.current?.abort(); };
  }, [base]);
  const reload = () => {
    reqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setMore(fresh());
    st.reload();
  };
  const items = useMemo(() => [...(st.data?.items || []), ...more.items], [st.data, more.items]);
  const groups = useMemo(() => groupsOf(items), [items]);
  const next = more.next !== undefined ? more.next : st.data?.next_cursor;
  const loadMore = async () => {
    if (!next || more.busy) return;
    const req = ++reqRef.current;
    const requestBase = base;
    const ac = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ac;
    setMore((m) => ({ ...m, busy: true, error: null }));
    try {
      const d = await papi(`${requestBase}&cursor=${encodeURIComponent(next)}`, 'GET', undefined, { quiet: true, signal: ac.signal });
      if (req !== reqRef.current || requestBase !== baseRef.current) return;
      setMore((m) => ({ items: [...m.items, ...d.items], next: d.next_cursor ?? null, busy: false, error: null }));
    } catch (e) {
      if (req !== reqRef.current || requestBase !== baseRef.current || e?.name === 'AbortError') return;
      setMore((m) => ({ ...m, busy: false, error: e }));
    }
  };
  return (
    <>
      {rows.length > 1 ? (
        <Chips label="Chọn phòng khám" value={clinic} onChange={setClinic}
          options={rows.map((r) => ({ value: r.tenant_code, label: r.tenant_name || r.tenant_code }))} />
      ) : null}
      <Card>
        <span className="pa-muted">{row?.tenant_name || row?.tenant_code || 'Phòng khám'}</span>
        <h3>Lộ trình bệnh nhân</h3>
        <p className="pa-muted">{st.data ? `Từ ${dmy(st.data.from)} đến ${dmy(st.data.to)}` : 'Các mốc khám, xét nghiệm, đơn thuốc và lịch hẹn.'}</p>
      </Card>
      <Load s={{ ...st, reload }}>
        {() => (
          <>
            {!groups.length ? (
              <Empty icon="route" title="Chưa có mốc nào" text="Khi có lịch hẹn hoặc lượt khám tại phòng khám này, lộ trình sẽ hiện ở đây." />
            ) : groups.map((g) => (
              <Section key={g.key} title={dmy(g.key)}>
                <div className="pa-list">
                  {g.items.map((m) => <Milestone key={m.id} m={m} clinic={clinic} />)}
                </div>
              </Section>
            ))}
            {more.error ? <p className="pa-error" role="alert">Không tải thêm được lộ trình. {more.error.message || ''}</p> : null}
            {next ? <Btn kind="secondary" block busy={more.busy} onClick={loadMore}>{more.error ? 'Thử tải thêm lại' : 'Tải thêm'}</Btn> : null}
          </>
        )}
      </Load>
    </>
  );
}

export default function Journey({ params, profile }) {
  const links = usePapi(profile ? '/links' + qs({ profile_id: profile.id }) : null);
  if (!profile) {
    return <Screen title="Lộ trình bệnh nhân" back="records"><Empty icon="user" title="Chưa có hồ sơ" text="Hoàn tất thông tin cá nhân để xem lộ trình." /></Screen>;
  }
  return (
    <Screen title="Lộ trình bệnh nhân" back="records">
      <Load s={links} empty={(rows) => !rows.length}
        emptyView={<Empty icon="link" title="Chưa liên kết phòng khám" text="Liên kết hồ sơ để xem lộ trình tại phòng khám." />}>
        {(rows) => <ClinicJourney rows={rows} profile={profile} requested={params.clinic} />}
      </Load>
    </Screen>
  );
}