// Popup liên kết hồ sơ bệnh nhân khi khách đặt lịch online check-in tại kiosk nhưng chưa có patient_id.
// Tự hỏi máy chủ mỗi 8 giây khi đang mở trang tiếp đón; im lặng nếu không đủ quyền (403) hoặc chưa có API (404).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { date, dmy } from '../../lib/format.js';
import { useDebounced, useInterval } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { Button, Card, Empty, Field, Icon, Modal, Muted, Tag, toast } from '../../ui/index.js';

const POLL_MS = 8000;

export default function KioskLinkPopup({ onLinked }) {
  const { go } = useSession();
  const [alerts, setAlerts] = useState([]);
  const [hiddenIds, setHiddenIds] = useState(() => new Set());
  const [disabled, setDisabled] = useState(false);

  const [busyKey, setBusyKey] = useState('');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 300);
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  const mountedRef = useRef(true);
  const searchSeqRef = useRef(0);

  const loadAlerts = useCallback(async () => {
    if (disabled) return;
    try {
      const r = await api('/api/reception/kiosk-link-alerts', 'GET', undefined, { quiet: true });
      if (!mountedRef.current) return;
      const items = Array.isArray(r) ? r : (r?.items || []);
      setAlerts(items);
    } catch (e) {
      if (!mountedRef.current) return;
      // Non-reception users or missing endpoint: fail silently
      if (e?.status === 403 || e?.status === 404) {
        if (e.status === 403) setDisabled(true);
        setAlerts([]);
      }
    }
  }, [disabled]);

  useEffect(() => {
    mountedRef.current = true;
    loadAlerts();
    return () => { mountedRef.current = false; };
  }, [loadAlerts]);

  useInterval(() => {
    if (!disabled) loadAlerts();
  }, disabled ? null : POLL_MS);

  const visibleAlerts = alerts.filter((a) => !hiddenIds.has(a.id));
  const current = visibleAlerts[0] || null;
  const currentId = current?.id;

  // Reset ô tìm kiếm khi chuyển sang cảnh báo khác
  useEffect(() => {
    setQuery('');
    setResults([]);
    setSearched(false);
    setSearching(false);
    searchSeqRef.current += 1;
  }, [currentId]);

  const runSearch = useCallback(async (text) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) {
      setResults([]);
      setSearched(false);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    try {
      const r = await api('/api/reception/patients?q=' + encodeURIComponent(trimmed), 'GET', undefined, { quiet: true });
      if (!mountedRef.current || seq !== searchSeqRef.current) return;
      setResults(Array.isArray(r) ? r : (r?.items || []));
      setSearched(true);
    } catch {
      if (!mountedRef.current || seq !== searchSeqRef.current) return;
      setResults([]);
      setSearched(true);
    } finally {
      if (mountedRef.current && seq === searchSeqRef.current) setSearching(false);
    }
  }, []);

  useEffect(() => {
    if (!currentId) return;
    const t = debouncedQuery.trim();
    if (t.length >= 2) runSearch(t);
    else if (!t) {
      setResults([]);
      setSearched(false);
    }
  }, [debouncedQuery, currentId, runSearch]);

  const handleLink = async (patientId, key) => {
    if (!current || !patientId || busyKey) return;
    setBusyKey(key || `link-${patientId}`);
    try {
      const r = await api(`/api/reception/kiosk-link-alerts/${current.id}/link`, 'POST', { patient_id: patientId });
      toast(r?.patient_code ? `Đã liên kết hồ sơ ${r.patient_code}` : 'Đã liên kết hồ sơ bệnh nhân');
      setAlerts((prev) => prev.filter((a) => a.id !== current.id));
      onLinked?.(r, current);
      loadAlerts();
    } catch {
      // Lỗi đã có toast từ api()
    } finally {
      if (mountedRef.current) setBusyKey('');
    }
  };

  const handleDismiss = async () => {
    if (!current || busyKey) return;
    setBusyKey('dismiss');
    try {
      await api(`/api/reception/kiosk-link-alerts/${current.id}/dismiss`, 'POST', {});
      toast('Đã bỏ qua cảnh báo kiosk');
      setAlerts((prev) => prev.filter((a) => a.id !== current.id));
      loadAlerts();
    } catch {
      // Lỗi đã có toast từ api()
    } finally {
      if (mountedRef.current) setBusyKey('');
    }
  };

  const handleHide = () => {
    if (!current) return;
    setHiddenIds((prev) => {
      const next = new Set(prev);
      next.add(current.id);
      return next;
    });
  };

  const handleCreatePatient = () => {
    handleHide();
    go('patients');
  };

  if (!current) return null;

  const candidates = Array.isArray(current.suggested_patients)
    ? current.suggested_patients
    : (Array.isArray(current.candidates) ? current.candidates : []);

  return (
    <Modal
      open={Boolean(current)}
      size="wide"
      icon="alert-triangle"
      title={
        <span className="inline" style={{ gap: 8 }}>
          <span>Cần liên kết hồ sơ từ Kiosk</span>
          {visibleAlerts.length > 1 && <Tag tone="warn">+{visibleAlerts.length - 1} đang chờ</Tag>}
        </span>
      }
      onClose={handleHide}
      footer={
        <>
          <Button variant="ghost" icon="user-plus" onClick={handleCreatePatient} disabled={Boolean(busyKey)}>
            Tạo hồ sơ mới
          </Button>
          <span className="grow" />
          <Button variant="ghost" icon="x" busy={busyKey === 'dismiss'} disabled={Boolean(busyKey) && busyKey !== 'dismiss'} onClick={handleDismiss}>
            Đóng / Bỏ qua
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }} data-kiosk-link-alert={current.id}>
        <Card title="Thông tin khách check-in tại kiosk" icon="id-card">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px 16px' }}>
            <div><span className="muted">Mã hẹn:</span> <b>{current.appointment_code || '—'}</b></div>
            <div><span className="muted">Họ tên:</span> <b>{current.guest_name || '—'}</b></div>
            <div><span className="muted">Ngày sinh:</span> <b>{current.guest_dob ? dmy(current.guest_dob) : '—'}</b></div>
            <div><span className="muted">SĐT:</span> <b>{current.guest_phone || '—'}</b></div>
            <div><span className="muted">Giờ hẹn:</span> <b>{current.start_at ? date(current.start_at) : '—'}</b></div>
            <div><span className="muted">Kiosk:</span> <b>{current.kiosk_name || '—'}</b>{current.room ? <> · Phòng <b>{current.room}</b></> : null}</div>
          </div>
          {current.created_at && (
            <Muted style={{ marginTop: 8, marginBottom: 0 }}>
              Báo lúc {date(current.created_at)}
            </Muted>
          )}
        </Card>

        {candidates.length > 0 && (
          <Card title={`Hồ sơ gợi ý trùng khớp (${candidates.length})`} icon="user-check">
            <div className="stack" style={{ gap: 8 }}>
              {candidates.map((p) => {
                const key = `cand-${p.id}`;
                return (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      border: '1px solid var(--line, #e2e8f0)',
                      borderRadius: 8,
                    }}
                  >
                    <div>
                      <div className="inline" style={{ gap: 6 }}>
                        <Tag tone="ok">{p.code}</Tag>
                        <b>{p.full_name}</b>
                      </div>
                      <div className="muted" style={{ fontSize: 13 }}>
                        Ngày sinh: {p.dob ? dmy(p.dob) : '—'} · SĐT: {p.phone || '—'}
                      </div>
                    </div>
                    <Button
                      variant="pri"
                      icon="link"
                      busy={busyKey === key}
                      disabled={Boolean(busyKey) && busyKey !== key}
                      onClick={() => handleLink(p.id, key)}
                    >
                      Liên kết hồ sơ này
                    </Button>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        <Card title="Tìm hồ sơ bệnh nhân để liên kết" icon="search">
          <form
            className="toolbar"
            style={{ marginBottom: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              runSearch(query);
            }}
          >
            <Field label="Tìm theo tên, SĐT, mã BN, CCCD" className="grow">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nhập ít nhất 2 ký tự rồi nhấn Tìm"
                aria-label="Tìm hồ sơ bệnh nhân để liên kết"
              />
            </Field>
            <Button type="submit" icon="search" busy={searching} style={{ alignSelf: 'end' }}>
              Tìm
            </Button>
          </form>

          {searching && <Muted>Đang tìm hồ sơ…</Muted>}

          {!searching && results.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              {results.map((p) => {
                const key = `srch-${p.id}`;
                return (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      border: '1px solid var(--line, #e2e8f0)',
                      borderRadius: 8,
                    }}
                  >
                    <div>
                      <div className="inline" style={{ gap: 6 }}>
                        <Tag>{p.code}</Tag>
                        <b>{p.full_name}</b>
                      </div>
                      <div className="muted" style={{ fontSize: 13 }}>
                        Ngày sinh: {p.dob ? dmy(p.dob) : '—'} · SĐT: {p.phone || '—'}
                      </div>
                    </div>
                    <Button
                      icon="link"
                      busy={busyKey === key}
                      disabled={Boolean(busyKey) && busyKey !== key}
                      onClick={() => handleLink(p.id, key)}
                    >
                      Liên kết
                    </Button>
                  </div>
                );
              })}
            </div>
          )}

          {!searching && searched && results.length === 0 && (
            <Empty icon="users" text="Không tìm thấy hồ sơ phù hợp. Bạn có thể bấm “Tạo hồ sơ mới”." />
          )}

          {!searching && !searched && (
            <div className="muted inline" style={{ gap: 6, fontSize: 13 }}>
              <Icon name="info" size={14} />
              <span>Nhập tên, số điện thoại hoặc mã bệnh nhân để tìm hồ sơ hiện có.</span>
            </div>
          )}
        </Card>
      </div>
    </Modal>
  );
}
