// KTV: danh sách chụp chiếu chờ làm (DICOM Modality Worklist, chỉ đọc). API: GET /api/clinical/imaging/mwl.
// Mở phiếu: ghép theo mã phiếu chỉ định (AccessionNumber = order_barcode của /lab/worklist).
import { useApi, useInterval, go, useStored } from '../lib.js';
import { Badge, Empty, Item, Load, Screen, Chips } from '../ui.js';
import { matchCode } from '../ktv/lab.js';
import '../ktv/ktv.css';

export const roles = ['technician'];
export const tab = 'ktv_work';

const SEX = { M: 'Nam', F: 'Nữ' };
const hm = (s) => (s && s.length >= 12 ? `${s.slice(8, 10)}:${s.slice(10, 12)}` : '');

export default function KtvImaging() {
  const [mine, setMine] = useStored('ktv.imaging.mine', false);
  const st = useApi('/api/clinical/imaging/mwl');
  const wl = useApi('/api/clinical/lab/worklist?category=imaging' + (mine ? '&mine=1' : ''));
  useInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) { st.reload(); wl.reload(); } }, 30000);
  return (
    <Screen title="Chờ chụp chiếu" back="ktv_work">
      <div data-ktv="mine-filter">
        <Chips label="Phạm vi" value={mine ? 'mine' : 'all'} onChange={(v) => setMine(v === 'mine')}
          options={[{ value: 'all', label: 'Cả chi nhánh' }, { value: 'mine', label: 'Của tôi' }]} />
      </div>
      <Load s={st}>
        {(d) => {
          const items = (d.items || []).filter((x) => !mine || matchCode(wl.data, x.AccessionNumber));
          return (
            <div className="pa-stack">
              {d.mode === 'mock' ? <p className="ktv-msg">Chế độ mô phỏng: chưa nối máy chụp thật.</p> : null}
              {!items.length ? <Empty icon="scan" title="Không có ca chờ chụp" text={mine ? 'Chưa có ca nào trong phần việc của bạn.' : undefined} /> : (
                <div className="pa-list" data-ktv="mwl">
                  {items.map((x, i) => {
                    const hit = matchCode(wl.data, x.AccessionNumber);
                    const year = String(x.PatientBirthDate || '').slice(0, 4);
                    return (
                      <Item key={x.AccessionNumber || i} icon="scan" title={`${x.PatientName} · ${year || '—'} · ${SEX[x.PatientSex] || ''}`}
                        sub={`${x.RequestedProcedureDescription} · ${x.PatientID}${hm(x.ScheduledProcedureStepStartDateTime) ? ' · ' + hm(x.ScheduledProcedureStepStartDateTime) : ''}`}
                        right={<Badge tone="info">{x.Modality}</Badge>} onClick={hit ? () => go('ktv_order', { id: hit.id }) : undefined} />
                    );
                  })}
                </div>
              )}
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}
