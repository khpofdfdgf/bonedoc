// Quản lý & nạp firmware hệ thống Kiosk qua web:
// 1. Kiosk Studio: đa board, đa màn hình, cảm ứng + nút vật lý/MCP23017, chỉnh chân GPIO, server/WiFi/key/serial, sinh code sẵn.
// 2. Nạp qua USB & Serial: Web Serial nạp .bin + console Serial hai chiều đẩy cấu hình trực tiếp xuống ESP.
// 3. Thư viện & OTA: lưu .bin, bật/xoay mã OTA có token bảo mật.
// 4. Lịch sử nạp.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, clinic } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date } from '../lib/format.js';
import {
  Async, Button, Card, Field, FormGrid, Modal, Select, Stat, Stats, Table, Tabs, Tag, Toolbar, confirmBox, toast,
} from '../ui/index.js';
import {
  CHIP_INFO, EspFlasher, isWebSerialSupported, parseOffset, sha256Hex,
} from '../lib/esp-flasher.js';
import {
  BOARDS, DISPLAYS, MCP_PIN_OPTIONS, PIN_LABELS, TOUCHES,
  applyBoardPreset, buildSerialProvisionCommands, detectPinConflicts, makeDefaultConfig,
} from '../lib/kiosk-presets.js';
import { generateAllFiles } from '../lib/kiosk-codegen.js';
import { CodeEditor } from './admin/CodeEditor.jsx';
import './admin/firmware.css';

const BAUD_OPTIONS = [
  ['9600', '9600'],
  ['57600', '57600'],
  ['115200', '115200 (Mặc định, ổn định nhất)'],
  ['230400', '230400'],
  ['460800', '460800 (Nhanh)'],
  ['921600', '921600 (Rất nhanh)'],
];

const FLASH_BAUD_OPTIONS = [
  ['115200', '115200 (Ổn định nhất)'],
  ['230400', '230400'],
  ['460800', '460800 (Nhanh)'],
  ['921600', '921600 (Rất nhanh)'],
];

const CHIP_FILTER_OPTIONS = [
  ['auto', 'Tự nhận diện qua bootloader'],
  ...Object.entries(CHIP_INFO).map(([k, v]) => [k, v.label]),
];

const fmtBytes = (n) => {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
};

const fmtTime = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour12: false });

async function readFileAsBase64(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function fetchFirmwareBytes(id) {
  const h = { 'X-Requested-With': 'clinic' };
  const c = clinic();
  if (c) h['X-Clinic'] = c;
  const res = await fetch(`/api/adm/firmware/${id}/download`, { headers: h, credentials: 'same-origin' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Không tải được firmware (${res.status})`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Đã sao chép');
  } catch {
    toast('Không tự sao chép được, hãy chọn và nhấn Ctrl+C', true);
  }
}

function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

let nextSegId = 1;
const makeSeg = (overrides = {}) => ({
  id: nextSegId++,
  source: 'local',
  firmwareId: '',
  offset: '0x10000',
  filename: '',
  label: '',
  bytes: null,
  sha256: '',
  ...overrides,
});

export default function AdmFirmware() {
  const st = useApi('/api/adm/firmware');
  const profSt = useApi('/api/adm/firmware/profiles');
  const [tab, setTab] = useState('kiosk');
  const [kioskCfg, setKioskCfg] = useState(() => makeDefaultConfig({
    boardId: 'esp32s3_aizawa',
    serverUrl: typeof window !== 'undefined' ? window.location.origin : 'http://192.168.1.100:3000',
    clinicCode: clinic(),
  }));
  const [activeProfileId, setActiveProfileId] = useState('');
  const [codeOverrides, setCodeOverrides] = useState({});
  const [segments, setSegments] = useState(() => [makeSeg({ offset: '0x10000' })]);
  const [chipPreset, setChipPreset] = useState('esp32s3');
  const [otaModal, setOtaModal] = useState(null);
  const [editItem, setEditItem] = useState(null);

  const generatedFiles = useMemo(() => generateAllFiles(kioskCfg), [kioskCfg]);
  const activeFiles = useMemo(() => ({
    'bonedoc_kiosk.ino': codeOverrides['bonedoc_kiosk.ino'] ?? generatedFiles['bonedoc_kiosk.ino'],
    'config.h': codeOverrides['config.h'] ?? generatedFiles['config.h'],
    'platformio.ini': codeOverrides['platformio.ini'] ?? generatedFiles['platformio.ini'],
    'pins.json': codeOverrides['pins.json'] ?? generatedFiles['pins.json'],
  }), [codeOverrides, generatedFiles]);

  const setEditedFile = (fn, content) => {
    setCodeOverrides((prev) => {
      if (content === generatedFiles[fn]) {
        const next = { ...prev };
        delete next[fn];
        return next;
      }
      return { ...prev, [fn]: content };
    });
  };
  const resetFile = (fn) => setCodeOverrides((prev) => {
    const next = { ...prev };
    delete next[fn];
    return next;
  });
  const resetAllFiles = () => setCodeOverrides({});
  const modifiedCount = Object.keys(codeOverrides).length;

  // Trạng thái build dùng chung giữa Kiosk Studio và Trình soạn code
  const [buildName, setBuildName] = useState(kioskCfg.profile_name || 'Kiosk BoneDoc');
  const [buildVersion, setBuildVersion] = useState('1.0.0');
  const [buildOta, setBuildOta] = useState(false);
  const [buildStatus, setBuildStatus] = useState(null);
  const [startingBuild, setStartingBuild] = useState(false);
  const lastDoneJobRef = useRef(null);

  const fetchBuildStatus = async () => {
    try {
      const s = await api('/api/adm/firmware/build/status', 'GET', undefined, { quiet: true });
      setBuildStatus(s);
      const j = s?.job;
      if (j && j.status === 'ok' && lastDoneJobRef.current !== j.id && j.result?.item) {
        lastDoneJobRef.current = j.id;
        st.reload();
        toast(`Build xong "${j.result.item.name} v${j.result.item.version}" — đã tự lưu vào Thư viện!`);
        if (j.result.ota_token) setOtaModal(j.result);
      } else if (j && j.status === 'error' && lastDoneJobRef.current !== j.id) {
        lastDoneJobRef.current = j.id;
      }
    } catch { /* bỏ qua lỗi mạng tạm */ }
  };

  useEffect(() => { fetchBuildStatus(); }, []);

  useEffect(() => {
    if (buildStatus?.job?.status !== 'running') return;
    const id = setInterval(fetchBuildStatus, 1500);
    return () => clearInterval(id);
  }, [buildStatus?.job?.status]);

  const startBuild = async () => {
    const issues = detectPinConflicts(kioskCfg);
    const errors = issues.filter((x) => x.severity === 'error');
    if (errors.length) {
      const ok = await confirmBox(`Đang có ${errors.length} cảnh báo trùng chân GPIO. Bạn vẫn muốn tiếp tục build?`);
      if (!ok) return;
    }
    const board = BOARDS[kioskCfg.board_id] || BOARDS.custom;
    setStartingBuild(true);
    try {
      const res = await api('/api/adm/firmware/build', 'POST', {
        name: String(buildName || kioskCfg.profile_name || 'Kiosk BoneDoc').trim(),
        version: String(buildVersion || '1.0.0').trim(),
        board_id: kioskCfg.board_id,
        display_id: kioskCfg.display_id,
        touch_id: kioskCfg.touch_id,
        chip: board.chip,
        use_mcp23017: !!kioskCfg.use_mcp23017,
        serial_baud: Number(kioskCfg.serial_baud) || 115200,
        ota_enabled: buildOta,
        config_h: activeFiles['config.h'],
        main_cpp: activeFiles['bonedoc_kiosk.ino'],
        platformio_ini: codeOverrides['platformio.ini'] || '',
      });
      lastDoneJobRef.current = null;
      setBuildStatus((prev) => ({ toolchain: res.toolchain || prev?.toolchain, job: res.job }));
      toast('Đang biên dịch firmware trên máy chủ...');
    } catch {
      // api() đã hiển thị toast lỗi
    } finally {
      setStartingBuild(false);
    }
  };

  const cancelBuild = async () => {
    const res = await api('/api/adm/firmware/build/cancel', 'POST');
    setBuildStatus((prev) => ({ ...prev, job: res.job }));
  };

  const buildCtx = {
    buildName, setBuildName, buildVersion, setBuildVersion, buildOta, setBuildOta,
    buildStatus, startingBuild, fetchBuildStatus, startBuild, cancelBuild,
  };

  const loadLibraryIntoFlasher = async (item) => {
    try {
      toast('Đang tải tệp firmware vào bộ nạp...');
      const bytes = await fetchFirmwareBytes(item.id);
      const sha = await sha256Hex(bytes);
      if (item.sha256 && sha && sha !== item.sha256) {
        throw new Error('Mã SHA-256 không khớp với bản ghi trên máy chủ');
      }
      setSegments([makeSeg({
        source: 'library',
        firmwareId: String(item.id),
        offset: item.offset || '0x10000',
        filename: item.filename,
        label: `${item.name} v${item.version}`,
        bytes,
        sha256: sha,
      })]);
      if (item.chip && CHIP_INFO[item.chip]) setChipPreset(item.chip);
      setTab('flash');
      toast(`Đã nạp sẵn "${item.name} v${item.version}" (${fmtBytes(bytes.length)})`);
    } catch (e) {
      toast(e.message || 'Không tải được firmware', true);
    }
  };

  return (
    <Async state={st}>
      {(data) => (
        <>
          <Stats>
            <Stat label="Bản firmware lưu trữ" value={data.stats.count} />
            <Stat label="Hồ sơ Kiosk đã lưu" value={profSt.data?.length ?? 0} />
            <Stat label="Đang bật OTA" value={data.stats.ota_count} />
            <Stat label="Lượt nạp USB thành công" value={data.stats.flash_ok} />
          </Stats>

          <Toolbar>
            <Button variant="pri" icon="external" onClick={() => window.open('/ide', '_blank', 'noopener')}>
              Mở VS Code Sandbox độc lập (/ide)
            </Button>
          </Toolbar>

          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'kiosk', label: 'Kiosk Studio (Pinout)', icon: 'layout-template' },
              { key: 'code', label: 'Trình soạn code', icon: 'edit', badge: modifiedCount || undefined },
              { key: 'flash', label: 'Nạp USB & Serial', icon: 'cpu' },
              { key: 'library', label: 'Thư viện & OTA', icon: 'upload', badge: data.stats.count },
              { key: 'logs', label: 'Lịch sử nạp', icon: 'log', badge: data.logs.length },
            ]}
          />

          {tab === 'kiosk' && (
            <KioskStudioTab
              cfg={kioskCfg}
              setCfg={setKioskCfg}
              activeFiles={activeFiles}
              codeOverrides={codeOverrides}
              setCodeOverrides={setCodeOverrides}
              setEditedFile={setEditedFile}
              resetFile={resetFile}
              resetAllFiles={resetAllFiles}
              buildCtx={buildCtx}
              profiles={profSt.data || []}
              reloadProfiles={profSt.reload}
              onUseInFlasher={loadLibraryIntoFlasher}
              onShowOta={setOtaModal}
              onGoLibrary={() => setTab('library')}
              onGoCode={() => setTab('code')}
              activeProfileId={activeProfileId}
              setActiveProfileId={setActiveProfileId}
              onGoFlash={() => {
                const b = BOARDS[kioskCfg.board_id];
                if (b?.chip && CHIP_INFO[b.chip]) setChipPreset(b.chip);
                if (b?.flashOffset) setSegments((prev) => prev.map((s, i) => (i === 0 ? { ...s, offset: b.flashOffset } : s)));
                setTab('flash');
              }}
            />
          )}

          {tab === 'code' && (
            <CodeEditorTab
              cfg={kioskCfg}
              activeFiles={activeFiles}
              codeOverrides={codeOverrides}
              setEditedFile={setEditedFile}
              resetFile={resetFile}
              resetAllFiles={resetAllFiles}
              buildCtx={buildCtx}
              onUseInFlasher={loadLibraryIntoFlasher}
              onShowOta={setOtaModal}
              onGoLibrary={() => setTab('library')}
            />
          )}

          {tab === 'flash' && (
            <UsbFlashTab
              library={data.items}
              segments={segments}
              setSegments={setSegments}
              chipPreset={chipPreset}
              setChipPreset={setChipPreset}
              kioskCfg={kioskCfg}
              onFlashed={st.reload}
            />
          )}

          {tab === 'library' && (
            <LibraryTab
              items={data.items}
              chips={data.chips}
              maxBytes={data.max_bytes}
              reload={st.reload}
              onUseInFlasher={loadLibraryIntoFlasher}
              onShowOta={setOtaModal}
              onEdit={setEditItem}
            />
          )}

          {tab === 'logs' && <LogsTab logs={data.logs} />}

          <Modal open={Boolean(otaModal)} title="Thông tin OTA firmware" icon="key" onClose={() => setOtaModal(null)}>
            {otaModal && (
              <>
                <p className="muted">
                  Mã bí mật này chỉ hiển thị <strong>một lần</strong>. Hãy lưu vào cấu hình thiết bị hoặc dán vào ô <strong>OTA URL</strong> trong Kiosk Studio.
                </p>
                <Field label="Mã OTA (token)">
                  <div className="fw-url-box">
                    <input readOnly value={otaModal.ota_token} />
                    <Button variant="ghost" icon="check" onClick={() => copyText(otaModal.ota_token)}>Chép</Button>
                  </div>
                </Field>
                <Field label="URL tải firmware (.bin)">
                  <div className="fw-url-box">
                    <input readOnly value={otaModal.ota_url} />
                    <Button variant="ghost" icon="check" onClick={() => copyText(otaModal.ota_url)}>Chép</Button>
                    <Button variant="ghost" icon="link" onClick={() => { setKioskCfg((c) => ({ ...c, ota_url: otaModal.ota_url })); toast('Đã điền vào Kiosk Studio'); }}>Dùng cho Kiosk</Button>
                  </div>
                </Field>
                <Field label="URL kiểm tra phiên bản (JSON)">
                  <div className="fw-url-box">
                    <input readOnly value={otaModal.ota_check_url} />
                    <Button variant="ghost" icon="check" onClick={() => copyText(otaModal.ota_check_url)}>Chép</Button>
                  </div>
                </Field>
                <Toolbar>
                  <Button variant="pri" onClick={() => setOtaModal(null)}>Đã lưu</Button>
                </Toolbar>
              </>
            )}
          </Modal>

          {editItem && (
            <EditFirmwareModal
              item={editItem}
              chips={data.chips}
              onClose={() => setEditItem(null)}
              onSaved={() => { setEditItem(null); st.reload(); }}
            />
          )}
        </>
      )}
    </Async>
  );
}

// =========================================================================
// TAB 1: KIOSK STUDIO (đa board, đa màn hình, cảm ứng + nút vật lý, pinout, gen code)
// =========================================================================
function KioskStudioTab({
  cfg, setCfg, activeFiles, codeOverrides, setCodeOverrides, setEditedFile, resetFile, resetAllFiles,
  buildCtx, profiles, reloadProfiles, onUseInFlasher, onShowOta, onGoLibrary, onGoCode,
  activeProfileId, setActiveProfileId, onGoFlash,
}) {
  const [showPass, setShowPass] = useState(false);
  const [codeFile, setCodeFile] = useState('bonedoc_kiosk.ino');
  const buildLogRef = useRef(null);

  const board = BOARDS[cfg.board_id] || BOARDS.custom;
  const disp = DISPLAYS[cfg.display_id] || DISPLAYS.none;
  const touch = TOUCHES[cfg.touch_id] || TOUCHES.none;

  const issues = useMemo(() => detectPinConflicts(cfg), [cfg]);
  const {
    buildName, setBuildName, buildVersion, setBuildVersion, buildOta, setBuildOta,
    buildStatus, startingBuild, fetchBuildStatus, startBuild, cancelBuild,
  } = buildCtx;

  useEffect(() => {
    if (buildLogRef.current) buildLogRef.current.scrollTop = buildLogRef.current.scrollHeight;
  }, [buildStatus?.job?.logs?.length]);

  const downloadBuiltItem = async (item) => {
    try {
      const bytes = await fetchFirmwareBytes(item.id);
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.filename || 'firmware.bin';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e.message || 'Không tải được tệp .bin', true);
    }
  };

  const isBuilding = buildStatus?.job?.status === 'running';
  const tc = buildStatus?.toolchain;
  const lastJob = buildStatus?.job;

  const setField = (k, v) => setCfg((prev) => ({ ...prev, [k]: v }));
  const setPin = (k, v) => setCfg((prev) => ({
    ...prev,
    pins: { ...prev.pins, [k]: v === '' ? -1 : Number(v) },
  }));
  const setMcp = (k, v) => setCfg((prev) => ({
    ...prev,
    mcp: { ...prev.mcp, [k]: v },
  }));

  const [saveProfile, saving] = useAction(async () => {
    const name = String(cfg.profile_name || '').trim() || `Kiosk ${board.label.split(' ')[0]}`;
    const hasCustom = Object.keys(codeOverrides || {}).length > 0;
    const savedCfg = { ...cfg, profile_name: name, ...(hasCustom ? { custom_files: codeOverrides } : { custom_files: null }) };
    const body = { name, board: cfg.board_id, display: cfg.display_id, touch: cfg.touch_id, config: savedCfg };
    if (activeProfileId) {
      await api(`/api/adm/firmware/profiles/${activeProfileId}`, 'PUT', body);
      toast(hasCustom ? 'Đã cập nhật hồ sơ Kiosk (kèm code đã sửa tay)' : 'Đã cập nhật hồ sơ Kiosk');
    } else {
      const res = await api('/api/adm/firmware/profiles', 'POST', body);
      setActiveProfileId(String(res.item.id));
      toast(hasCustom ? 'Đã lưu hồ sơ Kiosk mới (kèm code đã sửa tay)' : 'Đã lưu hồ sơ Kiosk mới');
    }
    reloadProfiles();
  });

  const [delProfile, deleting] = useAction(async () => {
    if (!activeProfileId) return;
    if (!(await confirmBox('Xóa hồ sơ cấu hình Kiosk này?'))) return;
    await api(`/api/adm/firmware/profiles/${activeProfileId}`, 'DELETE');
    setActiveProfileId('');
    toast('Đã xóa hồ sơ');
    reloadProfiles();
  });

  const onLoadProfile = (id) => {
    setActiveProfileId(id);
    if (!id) return;
    const p = profiles.find((x) => String(x.id) === String(id));
    if (p?.config) {
      const { custom_files, ...rest } = p.config;
      setCfg((prev) => ({ ...prev, ...rest, pins: { ...prev.pins, ...(rest.pins || {}) }, mcp: { ...prev.mcp, ...(rest.mcp || {}) } }));
      setCodeOverrides(custom_files && typeof custom_files === 'object' ? custom_files : {});
      toast(`Đã nạp hồ sơ "${p.name}"${custom_files ? ' (kèm code sửa tay)' : ''}`);
    }
  };

  const renderPinInputs = (keys) => (
    <div className="fw-pin-grid">
      {keys.map((k) => (
        <div className="fw-pin-item" key={k}>
          <label>{PIN_LABELS[k] || k}</label>
          <input
            type="number"
            min={-1}
            max={48}
            value={cfg.pins?.[k] ?? -1}
            onChange={(e) => setPin(k, e.target.value)}
            placeholder="-1 (tắt)"
          />
        </div>
      ))}
    </div>
  );

  return (
    <>
      <Card title="Hồ sơ cấu hình Kiosk" icon="save">
        <div className="fw-profile-bar">
          <Select
            value={activeProfileId}
            onChange={(e) => onLoadProfile(e.target.value)}
            options={[['', '-- Chọn hồ sơ đã lưu --'], ...profiles.map((p) => [String(p.id), `${p.name} (${BOARDS[p.board]?.chip?.toUpperCase() || p.board})`])]}
          />
          <input
            style={{ minWidth: 200 }}
            value={cfg.profile_name}
            onChange={(e) => setField('profile_name', e.target.value)}
            placeholder="Tên hồ sơ (VD: Kiosk Sảnh Tầng 1)"
          />
          <Button variant="pri" icon="save" busy={saving} onClick={saveProfile}>
            {activeProfileId ? 'Cập nhật hồ sơ' : 'Lưu hồ sơ mới'}
          </Button>
          {activeProfileId && (
            <>
              <Button variant="ghost" icon="plus" onClick={() => setActiveProfileId('')}>Tạo bản mới</Button>
              <Button variant="ghost" icon="trash" disabled={deleting} onClick={delProfile}>Xóa</Button>
            </>
          )}
          <Button variant="ghost" icon="refresh" onClick={() => { setCfg((prev) => applyBoardPreset(prev, prev.board_id)); toast('Đã đặt lại chân mặc định theo board'); }}>
            Đặt lại pinout mặc định
          </Button>
        </div>
      </Card>

      <Card title="1. Chọn Board, Màn hình & Cảm ứng" icon="cpu">
        <FormGrid>
          <Field label="Board vi điều khiển">
            <Select
              value={cfg.board_id}
              onChange={(e) => setCfg((prev) => applyBoardPreset(prev, e.target.value))}
              options={Object.values(BOARDS).map((b) => [b.id, b.label])}
            />
          </Field>
          <Field label="Màn hình hiển thị">
            <Select
              value={cfg.display_id}
              onChange={(e) => {
                const next = e.target.value;
                const d = DISPLAYS[next] || DISPLAYS.none;
                setCfg((prev) => ({
                  ...prev,
                  display_id: next,
                  display_addr: d.defaultAddr || '',
                  display_invert: d.driver === 'ST7789',
                }));
              }}
              options={Object.values(DISPLAYS).map((d) => [d.id, d.label])}
            />
          </Field>
          <Field label="Cảm ứng (kết hợp cùng nút vật lý)">
            <Select
              value={cfg.touch_id}
              onChange={(e) => {
                const next = e.target.value;
                const t = TOUCHES[next] || TOUCHES.none;
                setCfg((prev) => ({ ...prev, touch_id: next, touch_addr: t.defaultAddr || '' }));
              }}
              options={Object.values(TOUCHES).map((t) => [t.id, t.label])}
            />
          </Field>
          <Field label="Xoay màn hình">
            <Select
              value={String(cfg.display_rotation)}
              onChange={(e) => setField('display_rotation', Number(e.target.value))}
              options={[['0', '0° (Dọc)'], ['1', '90° (Ngang)'], ['2', '180° (Dọc ngược)'], ['3', '270° (Ngang ngược)']]}
            />
          </Field>
          {disp.bus === 'i2c' && (
            <Field label="Địa chỉ I2C màn hình">
              <input value={cfg.display_addr} onChange={(e) => setField('display_addr', e.target.value)} placeholder="0x3C hoặc 0x27" />
            </Field>
          )}
          {touch.bus === 'i2c' && (
            <Field label="Địa chỉ I2C cảm ứng">
              <input value={cfg.touch_addr} onChange={(e) => setField('touch_addr', e.target.value)} placeholder={touch.defaultAddr || '0x38'} />
            </Field>
          )}
          {touch.id !== 'none' && (
            <Field label="Xoay trục cảm ứng">
              <Select
                value={String(cfg.touch_rotation)}
                onChange={(e) => setField('touch_rotation', Number(e.target.value))}
                options={[['0', '0°'], ['1', '90°'], ['2', '180°'], ['3', '270°']]}
              />
            </Field>
          )}
        </FormGrid>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 8 }}>
          {disp.driver === 'ST7789' && (
            <label className="inline">
              <input type="checkbox" style={{ width: 'auto' }} checked={cfg.display_invert} onChange={(e) => setField('display_invert', e.target.checked)} />
              Đảo màu màn hình (invertDisplay)
            </label>
          )}
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={cfg.use_mcp23017} onChange={(e) => setField('use_mcp23017', e.target.checked)} />
            Dùng mở rộng nút qua I2C MCP23017
          </label>
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={cfg.btn_active_low} onChange={(e) => setField('btn_active_low', e.target.checked)} />
            Nút nhấn nối GND (INPUT_PULLUP)
          </label>
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={cfg.enable_printer} onChange={(e) => setField('enable_printer', e.target.checked)} />
            Máy in nhiệt (UART ESC/POS)
          </label>
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={cfg.enable_scanner} onChange={(e) => setField('enable_scanner', e.target.checked)} />
            Đầu đọc QR/CCCD (UART)
          </label>
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={cfg.enable_audio} onChange={(e) => setField('enable_audio', e.target.checked)} />
            Loa I2S (MAX98357A)
          </label>
        </div>
        <div className="fw-notice ok" style={{ marginTop: 10, marginBottom: 0 }}>
          <strong>Ghi chú {board.label}:</strong> {board.note}
        </div>
      </Card>

      <Card title="2. Máy chủ, Wi-Fi, Kiosk Key & Serial" icon="globe">
        <FormGrid>
          <Field label="Địa chỉ Server BoneDoc" hint="Không có dấu / cuối. VD: http://192.168.1.10:3000">
            <div className="fw-url-box" style={{ marginTop: 0 }}>
              <input value={cfg.server_url} onChange={(e) => setField('server_url', e.target.value)} placeholder="http://192.168.1.10:3000" />
              <Button variant="ghost" onClick={() => setField('server_url', window.location.origin)}>Hiện tại</Button>
            </div>
          </Field>
          <Field label="Mã phòng khám (X-Clinic)" hint="Để trống nếu chạy 1 phòng khám.">
            <input value={cfg.clinic_code} onChange={(e) => setField('clinic_code', e.target.value)} placeholder="PK001" />
          </Field>
          <Field label="Tên thiết bị Kiosk">
            <input value={cfg.device_name} onChange={(e) => setField('device_name', e.target.value)} placeholder="KIOSK-01" />
          </Field>
          <Field label="Tên Wi-Fi (SSID)">
            <input value={cfg.wifi_ssid} onChange={(e) => setField('wifi_ssid', e.target.value)} placeholder="TenWiFi" />
          </Field>
          <Field label="Mật khẩu Wi-Fi">
            <div className="fw-url-box" style={{ marginTop: 0 }}>
              <input type={showPass ? 'text' : 'password'} value={cfg.wifi_pass} onChange={(e) => setField('wifi_pass', e.target.value)} placeholder="MatKhauWiFi" />
              <Button variant="ghost" icon={showPass ? 'eye-off' : 'eye'} onClick={() => setShowPass((v) => !v)} />
            </div>
          </Field>
          <Field label="Kiosk Key (mã K...)" hint="Tạo trong mục Tiếp đón → Kiosk & màn hình TV.">
            <input value={cfg.kiosk_key} onChange={(e) => setField('kiosk_key', e.target.value)} placeholder="Kxxxxxxxxxxxx..." />
          </Field>
          <Field label="URL OTA (tùy chọn)" hint="Lấy từ tab Thư viện & OTA.">
            <input value={cfg.ota_url} onChange={(e) => setField('ota_url', e.target.value)} placeholder="http://.../api/public/firmware/1/ota?token=..." />
          </Field>
          <Field label="Baudrate Serial Monitor / CLI">
            <Select value={String(cfg.serial_baud)} onChange={(e) => setField('serial_baud', Number(e.target.value))} options={BAUD_OPTIONS} />
          </Field>
          <Field label="Chu kỳ đồng bộ server (giây)">
            <input type="number" min={5} max={300} value={cfg.poll_interval_sec} onChange={(e) => setField('poll_interval_sec', Number(e.target.value) || 15)} />
          </Field>
        </FormGrid>
      </Card>

      <Card title="3. Điều chỉnh chân GPIO (nhập -1 nếu không dùng)" icon="settings">
        {issues.length > 0 && (
          <div className="fw-issues">
            {issues.map((it, idx) => (
              <div key={idx} className={`fw-notice ${it.severity === 'error' ? 'err' : ''}`} style={{ marginBottom: 0 }}>
                <strong>{it.severity === 'error' ? 'Xung đột chân:' : 'Lưu ý:'}</strong> {it.message}
              </div>
            ))}
          </div>
        )}

        {(disp.bus === 'spi' || disp.bus === 'i2c' || touch.bus === 'i2c' || cfg.use_mcp23017) && (
          <>
            <h4 style={{ margin: '6px 0 8px' }}>Màn hình &amp; Bus I2C</h4>
            {renderPinInputs([
              ...(disp.bus === 'spi' ? ['tft_sck', 'tft_mosi', 'tft_miso', 'tft_cs', 'tft_dc', 'tft_rst', 'tft_bl'] : []),
              ...(disp.bus === 'i2c' || touch.bus === 'i2c' || cfg.use_mcp23017 ? ['i2c_sda', 'i2c_scl'] : []),
            ])}
          </>
        )}

        {touch.id !== 'none' && (
          <>
            <h4 style={{ margin: '14px 0 8px' }}>Cảm ứng ({touch.label})</h4>
            {renderPinInputs(touch.bus === 'spi' ? ['touch_cs', 'touch_irq', 'touch_sck', 'touch_mosi', 'touch_miso'] : ['touch_irq', 'touch_rst'])}
          </>
        )}

        <h4 style={{ margin: '14px 0 8px' }}>Nút vật lý trực tiếp (GPIO)</h4>
        {renderPinInputs(['btn_up', 'btn_down', 'btn_ok', 'btn_back', 'btn_a', 'btn_b', 'btn_help'])}

        {cfg.use_mcp23017 && (
          <>
            <h4 style={{ margin: '14px 0 8px' }}>Nút vật lý qua MCP23017 (I2C)</h4>
            <div className="fw-pin-grid">
              <div className="fw-pin-item">
                <label>Địa chỉ I2C MCP23017</label>
                <input value={cfg.mcp?.addr || '0x20'} onChange={(e) => setMcp('addr', e.target.value)} />
              </div>
              <div className="fw-pin-item">
                <label>Chân ngắt MCP INTA (GPIO)</label>
                <input type="number" min={-1} max={48} value={cfg.pins?.mcp_int ?? -1} onChange={(e) => setPin('mcp_int', e.target.value)} />
              </div>
              {[['up', 'LÊN'], ['down', 'XUỐNG'], ['left', 'TRÁI'], ['right', 'PHẢI'], ['ok', 'OK / LẤY SỐ'], ['a', 'NÚT A'], ['b', 'NÚT B'], ['back', 'QUAY LẠI'], ['help', 'GỌI HỖ TRỢ']].map(([k, lbl]) => (
                <div className="fw-pin-item" key={k}>
                  <label>MCP — {lbl}</label>
                  <Select value={cfg.mcp?.[k] || ''} onChange={(e) => setMcp(k, e.target.value)} options={MCP_PIN_OPTIONS} />
                </div>
              ))}
            </div>
          </>
        )}

        <h4 style={{ margin: '14px 0 8px' }}>Ngoại vi Kiosk</h4>
        {renderPinInputs([
          'status_led', 'buzzer', 'paper_sensor', 'sd_cs',
          ...(cfg.enable_printer ? ['printer_tx', 'printer_rx'] : []),
          ...(cfg.enable_scanner ? ['scanner_tx', 'scanner_rx'] : []),
          ...(cfg.enable_audio ? ['amp_bclk', 'amp_lrc', 'amp_dout', 'amp_sd'] : []),
        ])}
      </Card>

      <Card title="4. Build .bin tại chỗ (tự đẩy vào Thư viện để nạp/tải lại)" icon="cpu">
        {tc?.found ? (
          <div className="fw-notice ok">
            <strong>Đã sẵn sàng build tại chỗ:</strong> {tc.version}{' '}
            {tc.platforms?.length > 0 && <>· Nền tảng đã cài: <code>{tc.platforms.join(', ')}</code></>}
            {!tc.platforms?.includes(board.platform) && (
              <> · <em>Lưu ý: nền tảng <code>{board.platform}</code> sẽ được PlatformIO tự tải ở lần build đầu tiên (cần Internet).</em></>
            )}
          </div>
        ) : tc && !tc.found ? (
          <div className="fw-notice err">
            Máy chủ chưa tìm thấy PlatformIO (<code>pio</code>). Bạn vẫn có thể tải mã nguồn ở mục 5 về biên dịch bằng Arduino IDE / PlatformIO, hoặc đặt biến môi trường <code>PIO_PATH</code> rồi khởi động lại máy chủ.
          </div>
        ) : null}

        <FormGrid>
          <Field label="Tên bản firmware (lưu trong Thư viện)">
            <input value={buildName} onChange={(e) => setBuildName(e.target.value)} maxLength={100} placeholder="VD: Kiosk Sảnh Tầng 1" disabled={isBuilding} />
          </Field>
          <Field label="Phiên bản">
            <input value={buildVersion} onChange={(e) => setBuildVersion(e.target.value)} maxLength={40} placeholder="1.0.0" disabled={isBuilding} />
          </Field>
        </FormGrid>
        {Object.keys(codeOverrides || {}).length > 0 && (
          <div className="fw-notice" style={{ marginTop: 8 }}>
            Đang dùng <strong>code sửa tay</strong> cho: <code>{Object.keys(codeOverrides).join(', ')}</code>.
            Khi bấm Build, máy chủ sẽ biên dịch đúng các tệp sửa tay này (bao gồm cả <code>platformio.ini</code> nếu đã sửa).
          </div>
        )}
        <label className="inline" style={{ marginTop: 8 }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={buildOta} onChange={(e) => setBuildOta(e.target.checked)} disabled={isBuilding} />
          Tự động bật OTA sau khi build (tạo mã bí mật để thiết bị tự cập nhật qua Wi-Fi)
        </label>
        <Toolbar>
          <Button variant="pri" icon="cpu" busy={isBuilding || startingBuild} disabled={!tc?.found || isBuilding} onClick={startBuild}>
            {isBuilding ? 'Đang biên dịch...' : 'Build .bin tại chỗ & Lưu thư viện'}
          </Button>
          {isBuilding && (
            <Button variant="ghost" icon="x" onClick={cancelBuild}>Hủy build</Button>
          )}
          <Button variant="ghost" icon="refresh" onClick={fetchBuildStatus}>Làm mới trạng thái</Button>
        </Toolbar>

        {lastJob?.status === 'ok' && lastJob.result?.item && (
          <div className="fw-notice ok" style={{ marginTop: 10 }}>
            <div>
              <strong>Build thành công:</strong> {lastJob.result.item.name} <code>v{lastJob.result.item.version}</code>{' '}
              ({fmtBytes(lastJob.result.item.size_bytes)}, offset <code>{lastJob.result.item.offset}</code>,{' '}
              {((lastJob.duration_ms || 0) / 1000).toFixed(1)}s) — đã tự động lưu vào Thư viện.
              {lastJob.result.merged_parts && (
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Đã gộp đủ: {lastJob.result.merged_parts.map((p) => `${p.name}@${p.offset}`).join(' + ')} (nạp 1 tệp duy nhất tại <code>0x0</code>).
                </div>
              )}
            </div>
            <div className="fw-actions" style={{ marginTop: 8 }}>
              <Button variant="pri" icon="cpu" onClick={() => onUseInFlasher(lastJob.result.item)}>Nạp USB ngay ({lastJob.result.item.offset})</Button>
              <Button variant="ghost" icon="download" onClick={() => downloadBuiltItem(lastJob.result.item)}>Tải Full .bin (0x0)</Button>
              {lastJob.result.app_item && lastJob.result.full_item && (
                <Button variant="ghost" icon="download" onClick={() => downloadBuiltItem(lastJob.result.app_item)}>Tải App/OTA (0x10000)</Button>
              )}
              <Button variant="ghost" icon="upload" onClick={onGoLibrary}>Xem trong Thư viện &amp; OTA</Button>
              {lastJob.result.ota_token && (
                <Button variant="ghost" icon="key" onClick={() => onShowOta(lastJob.result)}>Xem mã OTA</Button>
              )}
            </div>
          </div>
        )}

        {lastJob?.status === 'error' && (
          <div className="fw-notice err" style={{ marginTop: 10 }}>
            <strong>Build lỗi:</strong> {lastJob.error || 'Xem log biên dịch bên dưới.'}
          </div>
        )}

        {lastJob && (
          <div className="fw-console" ref={buildLogRef}>
            {(lastJob.logs || []).map((line, i) => (
              <div key={i} className={/LỖI|error|FAILED/i.test(line) ? 'lvl-err' : /THÀNH CÔNG|SUCCESS/i.test(line) ? 'lvl-ok' : ''}>
                {line}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="5. Mã nguồn firmware (sửa trực tiếp & build ngay)" icon="edit">
        <div className="fw-ide-filelist">
          {['bonedoc_kiosk.ino', 'config.h', 'platformio.ini', 'pins.json'].map((fn) => (
            <button
              key={fn}
              type="button"
              className={`fw-ide-filebtn ${codeFile === fn ? 'on' : ''}`}
              onClick={() => setCodeFile(fn)}
            >
              {fn}
              {codeOverrides[fn] !== undefined && <span className="fw-dot-mod" title="Đã sửa tay" />}
            </button>
          ))}
        </div>
        <Toolbar>
          <Button variant="pri" icon="edit" onClick={onGoCode}>Mở toàn màn hình (Trình soạn code)</Button>
          <Button variant="ghost" icon="check" onClick={() => copyText(activeFiles[codeFile])}>Chép {codeFile}</Button>
          <Button variant="ghost" icon="download" onClick={() => downloadTextFile(codeFile, activeFiles[codeFile])}>Tải {codeFile}</Button>
          <Button variant="ghost" icon="download" onClick={() => { Object.entries(activeFiles).forEach(([fn, c]) => downloadTextFile(fn, c)); toast('Đã tải 4 tệp mã nguồn'); }}>
            Tải tất cả (4 tệp)
          </Button>
          {Object.keys(codeOverrides).length > 0 && (
            <Button variant="ghost" icon="refresh" onClick={async () => { if (await confirmBox('Khôi phục toàn bộ 4 tệp về bản sinh tự động từ Kiosk Studio?')) resetAllFiles(); }}>
              Đặt lại tất cả code
            </Button>
          )}
          <Button variant="ghost" icon="cpu" onClick={onGoFlash}>Sang tab Nạp USB &amp; Serial →</Button>
        </Toolbar>
        <CodeEditor
          filename={codeFile}
          value={activeFiles[codeFile]}
          onChange={(val) => setEditedFile(codeFile, val)}
          modified={codeOverrides[codeFile] !== undefined}
          onReset={() => resetFile(codeFile)}
          height={420}
        />
      </Card>
    </>
  );
}

// =========================================================================
// TAB 2: TRÌNH SOẠN CODE (IDE trực tiếp cho bonedoc_kiosk.ino / config.h / platformio.ini / pins.json)
// =========================================================================
function CodeEditorTab({
  cfg, activeFiles, codeOverrides, setEditedFile, resetFile, resetAllFiles,
  buildCtx, onUseInFlasher, onShowOta, onGoLibrary,
}) {
  const [codeFile, setCodeFile] = useState('bonedoc_kiosk.ino');
  const logRef = useRef(null);
  const {
    buildName, setBuildName, buildVersion, setBuildVersion, buildOta, setBuildOta,
    buildStatus, startingBuild, startBuild, cancelBuild,
  } = buildCtx;
  const isBuilding = buildStatus?.job?.status === 'running';
  const tc = buildStatus?.toolchain;
  const lastJob = buildStatus?.job;
  const board = BOARDS[cfg.board_id] || BOARDS.custom;

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [buildStatus?.job?.logs?.length]);

  const downloadBuiltItem = async (item) => {
    try {
      const bytes = await fetchFirmwareBytes(item.id);
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.filename || 'firmware.bin';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e.message || 'Không tải được tệp .bin', true);
    }
  };

  return (
    <>
      <Card title="Trình soạn code firmware (sửa trực tiếp & build tại chỗ)" icon="edit">
        <p className="muted" style={{ marginTop: 0 }}>
          Chỉnh sửa trực tiếp mã nguồn <code>bonedoc_kiosk.ino</code> và <code>config.h</code> rồi bấm{' '}
          <strong>Build .bin từ code đang sửa</strong>. Khi bạn lưu hồ sơ ở tab <em>Kiosk Studio</em>, các thay đổi code cũng được lưu kèm.
          Board hiện tại: <strong>{board.label}</strong>.
        </p>

        <div className="fw-ide-filelist">
          {['bonedoc_kiosk.ino', 'config.h', 'platformio.ini', 'pins.json'].map((fn) => (
            <button
              key={fn}
              type="button"
              className={`fw-ide-filebtn ${codeFile === fn ? 'on' : ''}`}
              onClick={() => setCodeFile(fn)}
            >
              {fn}
              {codeOverrides[fn] !== undefined && <span className="fw-dot-mod" title="Đã sửa tay" />}
            </button>
          ))}
        </div>

        <CodeEditor
          filename={codeFile}
          value={activeFiles[codeFile]}
          onChange={(val) => setEditedFile(codeFile, val)}
          modified={codeOverrides[codeFile] !== undefined}
          onReset={() => resetFile(codeFile)}
          height={540}
        />

        <div className="fw-serial-bar" style={{ marginTop: 12 }}>
          <input value={buildName} onChange={(e) => setBuildName(e.target.value)} placeholder="Tên firmware lưu thư viện" style={{ maxWidth: 260 }} disabled={isBuilding} />
          <input value={buildVersion} onChange={(e) => setBuildVersion(e.target.value)} placeholder="1.0.0" style={{ maxWidth: 110 }} disabled={isBuilding} />
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={buildOta} onChange={(e) => setBuildOta(e.target.checked)} disabled={isBuilding} />
            Bật OTA
          </label>
          <Button variant="pri" icon="cpu" busy={isBuilding || startingBuild} disabled={!tc?.found || isBuilding} onClick={startBuild}>
            {isBuilding ? 'Đang biên dịch...' : 'Build .bin từ code đang sửa'}
          </Button>
          {isBuilding && <Button variant="ghost" icon="x" onClick={cancelBuild}>Hủy</Button>}
        </div>

        <Toolbar>
          <Button variant="ghost" icon="check" onClick={() => copyText(activeFiles[codeFile])}>Chép {codeFile}</Button>
          <Button variant="ghost" icon="download" onClick={() => downloadTextFile(codeFile, activeFiles[codeFile])}>Tải {codeFile}</Button>
          <Button variant="ghost" icon="download" onClick={() => { Object.entries(activeFiles).forEach(([fn, c]) => downloadTextFile(fn, c)); toast('Đã tải 4 tệp mã nguồn'); }}>
            Tải cả 4 tệp
          </Button>
          {Object.keys(codeOverrides).length > 0 && (
            <Button variant="ghost" icon="refresh" onClick={async () => { if (await confirmBox('Khôi phục toàn bộ về code sinh tự động?')) resetAllFiles(); }}>
              Đồng bộ lại từ Kiosk Studio
            </Button>
          )}
        </Toolbar>

        {lastJob?.status === 'ok' && lastJob.result?.item && (
          <div className="fw-notice ok" style={{ marginTop: 10 }}>
            <div>
              <strong>Build thành công:</strong> {lastJob.result.item.name} <code>v{lastJob.result.item.version}</code>{' '}
              ({fmtBytes(lastJob.result.item.size_bytes)}) — đã tự lưu vào Thư viện.
            </div>
            <div className="fw-actions" style={{ marginTop: 8 }}>
              <Button variant="pri" icon="cpu" onClick={() => onUseInFlasher(lastJob.result.item)}>Nạp USB ngay</Button>
              <Button variant="ghost" icon="download" onClick={() => downloadBuiltItem(lastJob.result.item)}>Tải .bin</Button>
              <Button variant="ghost" icon="upload" onClick={onGoLibrary}>Mở Thư viện</Button>
              {lastJob.result.ota_token && <Button variant="ghost" icon="key" onClick={() => onShowOta(lastJob.result)}>Xem mã OTA</Button>}
            </div>
          </div>
        )}

        {lastJob?.status === 'error' && (
          <div className="fw-notice err" style={{ marginTop: 10 }}>
            <strong>Build lỗi:</strong> {lastJob.error || 'Xem chi tiết trong log bên dưới.'}
          </div>
        )}

        {lastJob && (
          <div className="fw-console" ref={logRef}>
            {(lastJob.logs || []).map((line, i) => (
              <div key={i} className={/LỖI|error|FAILED/i.test(line) ? 'lvl-err' : /THÀNH CÔNG|SUCCESS/i.test(line) ? 'lvl-ok' : ''}>
                {line}
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

// =========================================================================
// TAB 2: NẠP FIRMWARE QUA USB (WEB SERIAL) + CONSOLE SERIAL HAI CHIỀU
// =========================================================================
function UsbFlashTab({ library, segments, setSegments, chipPreset, setChipPreset, kioskCfg, onFlashed }) {
  const supported = isWebSerialSupported();
  const isSecure = typeof window === 'undefined' || window.isSecureContext;
  const [baudRate, setBaudRate] = useState('460800');
  const [monBaud, setMonBaud] = useState(String(kioskCfg?.serial_baud || 115200));
  const [autoReset, setAutoReset] = useState(true);
  const [rebootAfter, setRebootAfter] = useState(true);
  const [flashing, setFlashing] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [serialInput, setSerialInput] = useState('');
  const [progress, setProgress] = useState(null);
  const [logs, setLogs] = useState([]);
  const consoleRef = useRef(null);
  const abortRef = useRef(null);
  const monStopRef = useRef(null);
  const monWriterRef = useRef(null);

  const pushLog = (msg, level = 'info') => {
    setLogs((prev) => [...prev.slice(-500), { at: Date.now(), msg, level }]);
  };

  useEffect(() => {
    if (consoleRef.current) consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
  }, [logs]);

  useEffect(() => () => {
    abortRef.current?.abort();
    monStopRef.current?.();
  }, []);

  const updateSeg = (id, patch) => setSegments((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const removeSeg = (id) => setSegments((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));

  const onPickLocalFile = async (segId, file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.bin')) {
      toast('Chỉ hỗ trợ tệp .bin', true);
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha = await sha256Hex(bytes);
    updateSeg(segId, {
      source: 'local', firmwareId: '', filename: file.name, label: file.name, bytes, sha256: sha,
    });
  };

  const onPickLibraryItem = async (segId, fwId) => {
    if (!fwId) {
      updateSeg(segId, { source: 'library', firmwareId: '', filename: '', label: '', bytes: null, sha256: '' });
      return;
    }
    const item = library.find((x) => String(x.id) === String(fwId));
    if (!item) return;
    try {
      const bytes = await fetchFirmwareBytes(item.id);
      const sha = await sha256Hex(bytes);
      if (item.sha256 && sha && sha !== item.sha256) throw new Error('Mã SHA-256 không khớp');
      updateSeg(segId, {
        source: 'library',
        firmwareId: String(item.id),
        offset: item.offset || '0x10000',
        filename: item.filename,
        label: `${item.name} v${item.version}`,
        bytes,
        sha256: sha,
      });
    } catch (e) {
      toast(e.message || 'Không tải được firmware', true);
    }
  };

  const startFlash = async () => {
    if (!supported) {
      return toast(
        !isSecure
          ? 'Chrome đang khóa Web Serial vì bạn mở qua HTTP IP LAN. Hãy mở qua http://localhost:3000 hoặc bật HTTPS.'
          : 'Trình duyệt này chưa hỗ trợ Web Serial API (dùng Chrome/Edge/Opera).',
        true,
      );
    }
    if (monitoring) return toast('Hãy đóng Serial Console trước khi nạp firmware.', true);

    const ready = segments.filter((s) => s.bytes && s.bytes.length > 0);
    if (!ready.length) return toast('Hãy chọn ít nhất 1 tệp firmware .bin trước khi nạp.', true);

    for (let i = 0; i < ready.length; i++) {
      if (parseOffset(ready[i].offset) === null) {
        return toast(`Địa chỉ offset không hợp lệ ở mục #${i + 1} (${ready[i].offset}).`, true);
      }
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let port = null;
    let flasher = null;
    let detectedChip = chipPreset;
    const t0 = Date.now();
    const totalBytes = ready.reduce((s, x) => s + x.bytes.length, 0);
    const primary = ready[0];

    setFlashing(true);
    setProgress({ pct: 0, written: 0, total: totalBytes, kbps: 0, label: primary.label });
    pushLog(`--- Bắt đầu phiên nạp (${ready.length} tệp, ${fmtBytes(totalBytes)}) ---`, 'dim');

    try {
      port = await navigator.serial.requestPort();
      flasher = new EspFlasher(port, { onLog: ({ msg, level }) => pushLog(msg, level) });
      await flasher.open(115200);
      await flasher.sync(12, { autoReset, signal: ctrl.signal });
      detectedChip = await flasher.detectChip(chipPreset);

      await flasher.flashSegments(ready, {
        baudRate: Number(baudRate),
        reboot: rebootAfter,
        signal: ctrl.signal,
        onProgress: ({ written, total, pct, segmentLabel }) => {
          const sec = Math.max(0.05, (Date.now() - t0) / 1000);
          setProgress({ pct, written, total, kbps: (written / 1024 / sec).toFixed(1), label: segmentLabel });
        },
      });

      const elapsed = Date.now() - t0;
      toast(`Nạp firmware thành công (${(elapsed / 1000).toFixed(1)} giây)!`);
      await api('/api/adm/firmware/logs', 'POST', {
        firmware_id: primary.source === 'library' && primary.firmwareId ? Number(primary.firmwareId) : null,
        firmware_name: ready.length === 1 ? primary.label : `${ready.length} tệp (${primary.label}...)`,
        chip: detectedChip,
        offset: ready.map((x) => x.offset).join(','),
        baudrate: Number(baudRate),
        source: ready.every((x) => x.source === 'library') ? 'library' : 'local',
        status: 'ok',
        size_bytes: totalBytes,
        sha256: primary.sha256 || undefined,
        duration_ms: elapsed,
        message: 'Nạp thành công qua Web Serial',
      }, { quiet: true });
      onFlashed?.();
    } catch (e) {
      const msg = e?.name === 'NotFoundError' ? 'Đã hủy chọn cổng COM' : (e?.message || 'Lỗi nạp firmware');
      pushLog(`LỖI: ${msg}`, 'err');
      if (e?.name !== 'NotFoundError') {
        toast(msg, true);
        await api('/api/adm/firmware/logs', 'POST', {
          firmware_id: primary.source === 'library' && primary.firmwareId ? Number(primary.firmwareId) : null,
          firmware_name: primary.label,
          chip: detectedChip,
          offset: primary.offset,
          baudrate: Number(baudRate),
          source: primary.source,
          status: 'error',
          size_bytes: totalBytes,
          sha256: primary.sha256 || undefined,
          duration_ms: Date.now() - t0,
          message: msg.slice(0, 480),
        }, { quiet: true }).catch(() => {});
        onFlashed?.();
      }
    } finally {
      if (flasher) await flasher.close();
      else if (port?.readable) { try { await port.close(); } catch { /* ignore */ } }
      abortRef.current = null;
      setFlashing(false);
    }
  };

  const toggleMonitor = async () => {
    if (monitoring) {
      monStopRef.current?.();
      return;
    }
    if (!supported) {
      return toast(
        !isSecure
          ? 'Chrome đang khóa Web Serial trên HTTP IP LAN. Hãy mở qua http://localhost:3000 hoặc HTTPS.'
          : 'Trình duyệt không hỗ trợ Web Serial API.',
        true,
      );
    }
    if (flashing) return;

    let port = null;
    let reader = null;
    let writer = null;
    let active = true;
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: Number(monBaud) || 115200 });
      writer = port.writable.getWriter();
      monWriterRef.current = writer;
      setMonitoring(true);
      pushLog(`--- Đã mở Serial Console (${monBaud} baud, UTF-8) ---`, 'ok');
      const decoder = new TextDecoder('utf-8');
      reader = port.readable.getReader();

      monStopRef.current = async () => {
        active = false;
        try { await reader?.cancel(); } catch { /* ignore */ }
      };

      while (active) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          const text = decoder.decode(value, { stream: true });
          if (text) pushLog(text.replace(/\r/g, '').trimEnd(), 'info');
        }
      }
    } catch (e) {
      if (e?.name !== 'NotFoundError') pushLog(`Serial lỗi: ${e?.message || e}`, 'err');
    } finally {
      try { writer?.releaseLock(); } catch { /* ignore */ }
      try { reader?.releaseLock(); } catch { /* ignore */ }
      try { await port?.close(); } catch { /* ignore */ }
      monWriterRef.current = null;
      monStopRef.current = null;
      setMonitoring(false);
      pushLog('--- Đã đóng Serial Console ---', 'dim');
    }
  };

  const sendSerialLine = async (line) => {
    const text = String(line ?? '').trim();
    if (!text) return;
    if (!monWriterRef.current) {
      toast('Hãy bấm "Mở Serial Console" trước khi gửi lệnh.', true);
      return;
    }
    try {
      const enc = new TextEncoder().encode(text + '\n');
      await monWriterRef.current.write(enc);
      pushLog(`> ${text.startsWith('SET KEY ') ? 'SET KEY ***' : text.startsWith('SET WIFI ') ? text.split(' ').slice(0, 3).join(' ') + ' ***' : text}`, 'ok');
    } catch (e) {
      pushLog(`Gửi lỗi: ${e?.message || e}`, 'err');
    }
  };

  const pushKioskConfigViaSerial = async () => {
    if (!monWriterRef.current) {
      toast('Hãy mở Serial Console trước rồi bấm đẩy cấu hình.', true);
      return;
    }
    const cmds = buildSerialProvisionCommands(kioskCfg);
    for (const c of cmds) {
      await sendSerialLine(c);
      await new Promise((r) => setTimeout(r, 120));
    }
    toast('Đã đẩy toàn bộ cấu hình Kiosk xuống thiết bị qua Serial!');
  };

  return (
    <>
      {!isSecure ? (
        <div className="fw-notice">
          <strong>Chrome đang khóa Web Serial vì trang đang mở qua HTTP không bảo mật</strong> (<code>{typeof window !== 'undefined' ? window.location.origin : ''}</code>).
          <div style={{ marginTop: 6 }}>
            • <strong>Cách 1 (trên máy chủ):</strong> Mở qua <code>http://localhost:{typeof window !== 'undefined' ? (window.location.port || '3000') : '3000'}/quan-ly#adm_firmware</code>.<br />
            • <strong>Cách 2 (mở qua IP LAN trên Chrome):</strong> Dán <code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code> vào thanh địa chỉ, thêm <code>{typeof window !== 'undefined' ? window.location.origin : ''}</code>, chọn <strong>Enabled</strong> rồi nhấn <strong>Relaunch</strong> (hoặc bật HTTPS cho máy chủ).
          </div>
          {typeof window !== 'undefined' && (
            <div className="fw-actions" style={{ marginTop: 8 }}>
              <Button variant="pri" icon="external" onClick={() => { window.location.href = `http://localhost:${window.location.port || '3000'}${window.location.pathname}${window.location.hash}`; }}>
                Chuyển sang http://localhost
              </Button>
              <Button variant="ghost" icon="check" onClick={() => copyText(window.location.origin)}>
                Chép origin ({window.location.origin})
              </Button>
            </div>
          )}
        </div>
      ) : !supported ? (
        <div className="fw-notice">
          Trình duyệt hiện tại không hỗ trợ <strong>Web Serial API</strong>.
          Hãy mở bằng <strong>Chrome</strong>, <strong>Edge</strong> hoặc <strong>Opera</strong> trên máy tính.
        </div>
      ) : null}

      <Card title="Cấu hình nạp USB" icon="cpu">
        <FormGrid>
          <Field label="Loại chip">
            <Select value={chipPreset} onChange={(e) => setChipPreset(e.target.value)} options={CHIP_FILTER_OPTIONS} disabled={flashing} />
          </Field>
          <Field label="Tốc độ nạp (baud)" hint="Nếu gặp lỗi khi nạp nhanh, hạ về 115200.">
            <Select value={baudRate} onChange={(e) => setBaudRate(e.target.value)} options={FLASH_BAUD_OPTIONS} disabled={flashing} />
          </Field>
        </FormGrid>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 8 }}>
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={autoReset} onChange={(e) => setAutoReset(e.target.checked)} disabled={flashing} />
            Tự đưa chip vào chế độ nạp (DTR/RTS)
          </label>
          <label className="inline">
            <input type="checkbox" style={{ width: 'auto' }} checked={rebootAfter} onChange={(e) => setRebootAfter(e.target.checked)} disabled={flashing} />
            Tự khởi động lại sau khi nạp xong
          </label>
        </div>
      </Card>

      <Card title="Danh sách tệp .bin cần nạp" icon="upload">
        <p className="muted" style={{ marginTop: 0 }}>
          Gợi ý offset: <code>0x0</code> (tệp merged / ESP8266), <code>0x1000</code> (bootloader ESP32),
          <code>0x8000</code> (partition table), <code>0x10000</code> (ứng dụng app).
        </p>
        <div className="fw-seg-list">
          {segments.map((seg, idx) => (
            <div className="fw-seg" key={seg.id}>
              <input
                value={seg.offset}
                onChange={(e) => updateSeg(seg.id, { offset: e.target.value })}
                placeholder="0x10000"
                disabled={flashing}
                aria-label={`Offset mục ${idx + 1}`}
              />
              <Select
                value={seg.source}
                disabled={flashing}
                onChange={(e) => updateSeg(seg.id, {
                  source: e.target.value, firmwareId: '', filename: '', label: '', bytes: null, sha256: '',
                })}
                options={[['local', 'Chọn tệp từ máy tính (.bin)'], ['library', 'Chọn từ thư viện trên web']]}
              />
              {seg.source === 'local' ? (
                <input
                  type="file"
                  accept=".bin,application/octet-stream"
                  disabled={flashing}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    onPickLocalFile(seg.id, f);
                  }}
                />
              ) : (
                <Select
                  value={seg.firmwareId}
                  disabled={flashing}
                  onChange={(e) => onPickLibraryItem(seg.id, e.target.value)}
                  options={[
                    ['', '-- Chọn bản firmware --'],
                    ...library.map((it) => [String(it.id), `${it.name} v${it.version} (${it.chip_label})`]),
                  ]}
                />
              )}
              <Button variant="ghost" icon="trash" disabled={flashing || segments.length <= 1} onClick={() => removeSeg(seg.id)}>
                Xóa
              </Button>
              {seg.bytes && (
                <div className="fw-seg-meta">
                  <span><strong>{seg.label || seg.filename}</strong></span>
                  <span>Dung lượng: {fmtBytes(seg.bytes.length)}</span>
                  {seg.sha256 && <span>SHA-256: <code>{seg.sha256.slice(0, 16)}…</code></span>}
                </div>
              )}
            </div>
          ))}
        </div>

        <Toolbar>
          <Button variant="ghost" icon="plus" disabled={flashing} onClick={() => setSegments((p) => [...p, makeSeg({ offset: '0x0' })])}>
            Thêm phân vùng
          </Button>
          <Button variant="pri" icon="cpu" busy={flashing} disabled={monitoring} onClick={startFlash}>
            {flashing ? 'Đang nạp...' : 'Kết nối & Nạp firmware'}
          </Button>
          {flashing && (
            <Button variant="ghost" icon="x" onClick={() => abortRef.current?.abort()}>
              Hủy
            </Button>
          )}
        </Toolbar>

        {progress && (
          <div className="fw-progress">
            <div className="fw-progress-bar">
              <div className="fw-progress-fill" style={{ width: `${progress.pct}%` }} />
            </div>
            <div className="fw-progress-meta">
              <span>{progress.label}: {progress.pct}% ({fmtBytes(progress.written)} / {fmtBytes(progress.total)})</span>
              <span>{progress.kbps > 0 ? `${progress.kbps} KB/s` : ''}</span>
            </div>
          </div>
        )}
      </Card>

      <Card title="Serial Console (điều khiển & đẩy cấu hình Kiosk qua USB)" icon="log">
        <div className="fw-serial-bar">
          <Select value={monBaud} onChange={(e) => setMonBaud(e.target.value)} options={BAUD_OPTIONS} disabled={monitoring || flashing} style={{ width: 170 }} />
          <Button variant={monitoring ? 'ghost' : 'pri'} icon="info" disabled={flashing} onClick={toggleMonitor}>
            {monitoring ? 'Đóng Serial Console' : 'Mở Serial Console'}
          </Button>
          <Button variant="ghost" icon="upload" disabled={!monitoring} onClick={pushKioskConfigViaSerial}>
            Đẩy cấu hình Kiosk qua Serial
          </Button>
          <Button variant="ghost" icon="trash" onClick={() => setLogs([])}>Xóa log</Button>
        </div>

        <div className="fw-quick-cmds">
          {['INFO', 'HELP', 'TEST_DISPLAY', 'TEST_BTN', 'SAVE', 'REBOOT'].map((cmd) => (
            <Button key={cmd} variant="ghost" disabled={!monitoring} onClick={() => sendSerialLine(cmd)}>{cmd}</Button>
          ))}
        </div>

        <form
          className="fw-serial-bar"
          onSubmit={(e) => {
            e.preventDefault();
            sendSerialLine(serialInput);
            setSerialInput('');
          }}
        >
          <input
            value={serialInput}
            onChange={(e) => setSerialInput(e.target.value)}
            placeholder="Nhập lệnh Serial (VD: SET SERVER http://192.168.1.10:3000 | SET PIN OK 6 | INFO)"
            disabled={!monitoring}
          />
          <Button type="submit" variant="pri" disabled={!monitoring}>Gửi</Button>
        </form>

        <div className="fw-console" ref={consoleRef}>
          {logs.length === 0 ? (
            <span className="lvl-dim">Chưa có log. Mở Serial Console hoặc nhấn &quot;Kết nối &amp; Nạp firmware&quot;.</span>
          ) : logs.map((l, i) => (
            <div key={i} className={`lvl-${l.level}`}>
              <span className="lvl-dim">[{fmtTime(l.at)}]</span> {l.msg}
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

// =========================================================================
// TAB 3: THƯ VIỆN .BIN & OTA
// =========================================================================
function LibraryTab({ items, chips, maxBytes, reload, onUseInFlasher, onShowOta, onEdit }) {
  const [form, setForm] = useState({ name: '', chip: 'esp32', version: '1.0.0', offset: '0x10000', notes: '', ota_enabled: false });
  const [file, setFile] = useState(null);
  const fileRef = useRef(null);

  const chipOptions = Object.entries(chips).map(([k, label]) => [k, label]);

  const [upload, uploading] = useAction(async () => {
    if (!file) throw new Error('Hãy chọn tệp firmware .bin');
    if (file.size > maxBytes) throw new Error(`Tệp vượt quá giới hạn ${fmtBytes(maxBytes)}`);
    const content_base64 = await readFileAsBase64(file);
    const res = await api('/api/adm/firmware', 'POST', {
      ...form,
      filename: file.name,
      content_base64,
    });
    toast('Đã tải firmware lên thư viện');
    setForm({ name: '', chip: form.chip, version: '1.0.0', offset: form.chip === 'esp8266' ? '0x0' : '0x10000', notes: '', ota_enabled: false });
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
    reload();
    if (res.ota_token) onShowOta(res);
  });

  const [rotateOta, rotating] = useAction(async (item) => {
    const ok = item.has_ota_token
      ? await confirmBox(`Xoay mã OTA cho "${item.name} v${item.version}"? Mã cũ sẽ ngừng hoạt động ngay.`)
      : true;
    if (!ok) return;
    const res = await api(`/api/adm/firmware/${item.id}/ota-token`, 'POST');
    reload();
    onShowOta(res);
  });

  const [remove, removing] = useAction(async (item) => {
    if (!(await confirmBox(`Xóa bản firmware "${item.name} v${item.version}"?`))) return;
    await api(`/api/adm/firmware/${item.id}`, 'DELETE');
    toast('Đã xóa firmware');
    reload();
  });

  const downloadItem = async (item) => {
    try {
      const bytes = await fetchFirmwareBytes(item.id);
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.filename || 'firmware.bin';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e.message || 'Không tải được tệp', true);
    }
  };

  return (
    <>
      <Card title="Tải firmware .bin lên thư viện" icon="upload">
        <form onSubmit={(e) => { e.preventDefault(); upload(); }}>
          <FormGrid>
            <Field label="Tên firmware">
              <input value={form.name} required maxLength={100} placeholder="VD: Kiosk Sảnh Tầng 1" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Phiên bản">
              <input value={form.version} required maxLength={40} placeholder="VD: 1.2.0" onChange={(e) => setForm({ ...form, version: e.target.value })} />
            </Field>
            <Field label="Loại chip">
              <Select
                value={form.chip}
                options={chipOptions}
                onChange={(e) => {
                  const nextChip = e.target.value;
                  setForm({ ...form, chip: nextChip, offset: nextChip === 'esp8266' ? '0x0' : form.offset });
                }}
              />
            </Field>
            <Field label="Offset mặc định" hint="VD: 0x0, 0x1000, 0x10000">
              <input value={form.offset} required placeholder="0x10000" onChange={(e) => setForm({ ...form, offset: e.target.value })} />
            </Field>
            <Field label="Tệp .bin" hint={`Tối đa ${fmtBytes(maxBytes)}`}>
              <input
                ref={fileRef}
                type="file"
                accept=".bin,application/octet-stream"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </Field>
            <Field label="Ghi chú">
              <input value={form.notes} maxLength={1000} placeholder="Màn hình, nút nhấn, thay đổi nổi bật..." onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </FormGrid>
          <label className="inline" style={{ marginTop: 8 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={form.ota_enabled} onChange={(e) => setForm({ ...form, ota_enabled: e.target.checked })} />
            Bật OTA ngay (tạo mã bí mật để thiết bị tự tải bản cập nhật)
          </label>
          <Toolbar>
            <Button type="submit" variant="pri" icon="upload" busy={uploading}>Tải lên</Button>
          </Toolbar>
        </form>
      </Card>

      <Card title="Danh sách firmware đã lưu" icon="cpu">
        <Table
          rows={items}
          empty="Chưa có bản firmware nào trong thư viện"
          emptyIcon="cpu"
          columns={[
            {
              key: 'name',
              label: 'Firmware',
              render: (r) => (
                <>
                  <strong>{r.name}</strong> <Tag>{r.chip_label}</Tag>
                  <div className="muted" style={{ fontSize: 12 }}>{r.filename}{r.notes ? ` · ${r.notes}` : ''}</div>
                </>
              ),
            },
            { key: 'version', label: 'Phiên bản', render: (r) => <code>v{r.version}</code> },
            { key: 'offset', label: 'Offset', render: (r) => <code>{r.offset}</code> },
            { key: 'size_bytes', label: 'Dung lượng', num: true, render: (r) => fmtBytes(r.size_bytes) },
            { key: 'sha256', label: 'SHA-256', render: (r) => <code>{r.sha256.slice(0, 12)}…</code> },
            {
              key: 'ota',
              label: 'OTA',
              render: (r) => (r.ota_enabled && r.has_ota_token
                ? <Tag tone="ok">Bật ({r.ota_token_prefix}… · {r.downloads} lượt)</Tag>
                : <Tag>Tắt</Tag>),
            },
            {
              key: 'act',
              label: '',
              render: (r) => (
                <div className="fw-actions">
                  <Button variant="pri" icon="cpu" onClick={() => onUseInFlasher(r)}>Nạp USB</Button>
                  <Button variant="ghost" icon="download" onClick={() => downloadItem(r)}>Tải</Button>
                  <Button variant="ghost" icon="key" disabled={rotating} onClick={() => rotateOta(r)}>
                    {r.has_ota_token ? 'Xoay OTA' : 'Bật OTA'}
                  </Button>
                  <Button variant="ghost" icon="edit" onClick={() => onEdit(r)}>Sửa</Button>
                  <Button variant="ghost" icon="trash" disabled={removing} onClick={() => remove(r)}>Xóa</Button>
                </div>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}

// =========================================================================
// TAB 4: LỊCH SỬ NẠP
// =========================================================================
function LogsTab({ logs }) {
  return (
    <Card title="Lịch sử nạp firmware qua USB" icon="log">
      <Table
        rows={logs}
        empty="Chưa có lịch sử nạp nào"
        emptyIcon="log"
        columns={[
          { key: 'created_at', label: 'Thời điểm', render: (l) => date(l.created_at) },
          { key: 'firmware_name', label: 'Firmware', render: (l) => l.firmware_name || '—' },
          { key: 'chip', label: 'Chip', render: (l) => (l.chip ? <Tag>{l.chip.toUpperCase()}</Tag> : '—') },
          { key: 'offset', label: 'Offset', render: (l) => <code>{l.offset || '—'}</code> },
          { key: 'baudrate', label: 'Baud', num: true, render: (l) => l.baudrate || '—' },
          { key: 'source', label: 'Nguồn', render: (l) => (l.source === 'library' ? 'Thư viện' : 'Tệp máy tính') },
          { key: 'status', label: 'Kết quả', render: (l) => (l.status === 'ok' ? <Tag tone="ok">Thành công</Tag> : <Tag tone="bad">Lỗi</Tag>) },
          { key: 'duration_ms', label: 'Thời gian', num: true, render: (l) => (l.duration_ms ? `${(l.duration_ms / 1000).toFixed(1)}s` : '—') },
          { key: 'created_by_name', label: 'Người nạp', render: (l) => l.created_by_name || '—' },
          { key: 'message', label: 'Ghi chú', className: 'muted' },
        ]}
      />
    </Card>
  );
}

function EditFirmwareModal({ item, chips, onClose, onSaved }) {
  const [f, setF] = useState({
    name: item.name,
    version: item.version,
    chip: item.chip,
    offset: item.offset,
    notes: item.notes || '',
    ota_enabled: !!item.ota_enabled,
  });
  const [save, saving] = useAction(async () => {
    await api(`/api/adm/firmware/${item.id}`, 'PUT', f);
    toast('Đã cập nhật thông tin firmware');
    onSaved();
  });
  return (
    <Modal open title="Sửa thông tin firmware" icon="edit" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <FormGrid>
          <Field label="Tên firmware">
            <input value={f.name} required maxLength={100} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Phiên bản">
            <input value={f.version} required maxLength={40} onChange={(e) => setF({ ...f, version: e.target.value })} />
          </Field>
          <Field label="Loại chip">
            <Select value={f.chip} options={Object.entries(chips)} onChange={(e) => setF({ ...f, chip: e.target.value })} />
          </Field>
          <Field label="Offset mặc định">
            <input value={f.offset} required onChange={(e) => setF({ ...f, offset: e.target.value })} />
          </Field>
        </FormGrid>
        <Field label="Ghi chú">
          <input value={f.notes} maxLength={1000} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        {item.has_ota_token && (
          <label className="inline" style={{ marginTop: 8 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={f.ota_enabled} onChange={(e) => setF({ ...f, ota_enabled: e.target.checked })} />
            Cho phép tải qua OTA
          </label>
        )}
        <Toolbar>
          <Button type="submit" variant="pri" icon="save" busy={saving}>Lưu</Button>
          <Button variant="ghost" onClick={onClose}>Đóng</Button>
        </Toolbar>
      </form>
    </Modal>
  );
}
