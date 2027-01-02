// Màn hình code độc lập (/ide) kiểu VS Code — đăng nhập tài khoản phòng khám, cô lập theo sandbox từng phòng khám.
import { useEffect, useMemo, useRef, useState } from 'react';
import { detectLang, highlightText, langLabel } from './highlight.js';

function getClinic() {
  try {
    const q = new URLSearchParams(location.search).get('clinic');
    if (q) { localStorage.setItem('clinic', q.toUpperCase()); return q.toUpperCase(); }
    return localStorage.getItem('clinic') || '';
  } catch { return ''; }
}

function setClinic(code) {
  try { if (code) localStorage.setItem('clinic', code.toUpperCase()); else localStorage.removeItem('clinic'); } catch { /* ignore */ }
}

async function ideFetch(url, method = 'GET', body, clinicOverride) {
  const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' };
  const c = clinicOverride !== undefined ? clinicOverride : getClinic();
  if (c) headers['X-Clinic'] = c;
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json().catch(() => ({})) : await res.text();
  return { ok: res.ok, status: res.status, data };
}

const fmtBytes = (n) => {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
};

const fileBadge = (name) => {
  const ext = String(name || '').split('.').pop()?.toLowerCase();
  if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) return 'JS';
  if (['ts', 'tsx'].includes(ext)) return 'TS';
  if (['ino', 'cpp', 'c', 'h', 'hpp'].includes(ext)) return 'C+';
  if (ext === 'json') return '{}';
  if (ext === 'md') return 'MD';
  if (ext === 'ini') return '⚙';
  return '📄';
};

export function IdeApp() {
  const [auth, setAuth] = useState({ state: 'loading', error: '' }); // loading | login | forbidden | ready
  const [info, setInfo] = useState(null);
  const [tree, setTree] = useState([]);
  const [stats, setStats] = useState({ file_count: 0, total_bytes: 0 });
  const [expanded, setExpanded] = useState(() => new Set(['scripts', 'tests', 'kiosk']));
  const [sideView, setSideView] = useState('explorer'); // explorer | search | run | ''
  const [showTerm, setShowTerm] = useState(true);

  const [tabs, setTabs] = useState([]); // [{ path, content, savedContent, mtime }]
  const [activePath, setActivePath] = useState('');
  const [cursor, setCursor] = useState({ line: 1, col: 1 });

  const [searchQ, setSearchQ] = useState('');
  const [searchHits, setSearchHits] = useState([]);

  const [termLines, setTermLines] = useState([
    { type: 'dim', text: 'BoneDoc Safe Sandbox Terminal — gõ "help" để xem các lệnh an toàn được phép.' },
  ]);
  const [cmdInput, setCmdInput] = useState('');
  const [termCwd, setTermCwd] = useState('');
  const [cmdHist, setCmdHist] = useState([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [running, setRunning] = useState(false);

  const [toastMsg, setToastMsg] = useState(null);
  const [inlineCreate, setInlineCreate] = useState(null); // { type: 'file'|'folder', value: string, baseDir: string }
  const [inlineRename, setInlineRename] = useState(null); // { from: string, value: string }
  const [inlineDelete, setInlineDelete] = useState(null); // string (path)
  const [inlineCloseTab, setInlineCloseTab] = useState(null); // string (path)
  const [showBuildBar, setShowBuildBar] = useState(false);
  const [buildForm, setBuildForm] = useState({ project_dir: '.', name: 'Kiosk Sandbox', version: '1.0.0', ota_enabled: false });
  const [espBuild, setEspBuild] = useState(null); // { toolchain, job }
  const lastEspLogLenRef = useRef(0);
  const lastEspDoneIdRef = useRef(null);
  const toastTimerRef = useRef(null);
  const termOutRef = useRef(null);
  const taRef = useRef(null);
  const hlRef = useRef(null);
  const gutterRef = useRef(null);

  const notify = (msg, isErr = false) => {
    setToastMsg({ msg, isErr });
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2600);
  };

  const loadWorkspace = async () => {
    const inf = await ideFetch('/api/ide/info');
    if (inf.status === 401) { setAuth({ state: 'login', error: '' }); return; }
    if (inf.status === 403) {
      setAuth({ state: 'forbidden', error: inf.data?.error || 'Tài khoản không có quyền truy cập VS Code Sandbox (ide.access).' });
      return;
    }
    if (!inf.ok) { setAuth({ state: 'login', error: inf.data?.error || 'Không kết nối được máy chủ.' }); return; }
    setInfo(inf.data);
    const tr = await ideFetch('/api/ide/tree');
    if (tr.ok) { setTree(tr.data.tree || []); setStats(tr.data.stats || inf.data.stats); }
    setAuth({ state: 'ready', error: '' });
  };

  useEffect(() => { loadWorkspace(); }, []);

  useEffect(() => {
    if (termOutRef.current) termOutRef.current.scrollTop = termOutRef.current.scrollHeight;
  }, [termLines]);

  const activeTab = useMemo(() => tabs.find((t) => t.path === activePath) || null, [tabs, activePath]);
  const lang = activeTab ? detectLang(activeTab.path) : 'text';
  const highlighted = useMemo(() => (activeTab ? highlightText(activeTab.content, lang) : ''), [activeTab?.content, lang]);
  const lineCount = useMemo(() => (activeTab ? activeTab.content.split('\n').length : 1), [activeTab?.content]);
  const lineNumbers = useMemo(() => Array.from({ length: lineCount }, (_, i) => i + 1).join('\n'), [lineCount]);

  const refreshTree = async () => {
    const tr = await ideFetch('/api/ide/tree');
    if (tr.ok) { setTree(tr.data.tree || []); setStats(tr.data.stats || { file_count: 0, total_bytes: 0 }); }
  };

  const openFile = async (relPath) => {
    const existing = tabs.find((t) => t.path === relPath);
    if (existing) { setActivePath(relPath); return; }
    const res = await ideFetch(`/api/ide/file?path=${encodeURIComponent(relPath)}`);
    if (!res.ok) return notify(res.data?.error || 'Không mở được tệp', true);
    setTabs((prev) => [...prev, { path: res.data.path, content: res.data.content, savedContent: res.data.content, mtime: res.data.mtime }]);
    setActivePath(res.data.path);
  };

  const saveActiveFile = async (targetPath = activePath) => {
    const t = tabs.find((x) => x.path === targetPath);
    if (!t) return;
    const res = await ideFetch('/api/ide/file', 'PUT', { path: t.path, content: t.content });
    if (!res.ok) return notify(res.data?.error || 'Không lưu được tệp', true);
    setTabs((prev) => prev.map((x) => (x.path === t.path ? { ...x, savedContent: x.content, mtime: res.data.mtime } : x)));
    notify(`Đã lưu ${t.path}`);
    refreshTree();
  };

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activePath) saveActiveFile(activePath);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        setShowTerm((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePath, tabs]);

  const closeTab = (relPath, force = false) => {
    const t = tabs.find((x) => x.path === relPath);
    if (!force && t && t.content !== t.savedContent) {
      setActivePath(relPath);
      setInlineCloseTab(relPath);
      return;
    }
    setInlineCloseTab(null);
    setTabs((prev) => {
      const next = prev.filter((x) => x.path !== relPath);
      if (activePath === relPath) setActivePath(next.length ? next[next.length - 1].path : '');
      return next;
    });
  };

  const openCreateForm = (type, baseDir = '') => {
    setInlineRename(null);
    setInlineDelete(null);
    setSideView('explorer');
    setInlineCreate({
      type,
      baseDir,
      value: baseDir ? `${baseDir}/` : (type === 'file' ? 'scripts/new.js' : 'src'),
    });
  };

  const submitCreateEntry = async (e) => {
    e?.preventDefault();
    if (!inlineCreate) return;
    const raw = inlineCreate.value.trim();
    const { type } = inlineCreate;
    if (!raw) return;
    const label = type === 'folder' ? 'thư mục' : 'tệp';
    const res = await ideFetch('/api/ide/file', 'POST', { path: raw, type, content: '' });
    if (!res.ok) return notify(res.data?.error || `Không tạo được ${label}`, true);
    setInlineCreate(null);
    notify(`Đã tạo ${label}: ${res.data.path}`);
    await refreshTree();
    if (type === 'folder') {
      setExpanded((s) => new Set([...s, res.data.path]));
    } else {
      openFile(res.data.path);
    }
  };

  const openRenameForm = (relPath) => {
    setInlineCreate(null);
    setInlineDelete(null);
    setInlineRename({ from: relPath, value: relPath });
  };

  const submitRenameEntry = async (e) => {
    e?.preventDefault();
    if (!inlineRename) return;
    const { from, value } = inlineRename;
    const next = value.trim();
    if (!next || next === from) { setInlineRename(null); return; }
    const res = await ideFetch('/api/ide/rename', 'POST', { from, to: next });
    if (!res.ok) return notify(res.data?.error || 'Không đổi tên được', true);
    setInlineRename(null);
    notify(`Đã đổi tên thành ${res.data.path}`);
    setTabs((prev) => prev.map((t) => (t.path === from ? { ...t, path: res.data.path } : t)));
    if (activePath === from) setActivePath(res.data.path);
    refreshTree();
  };

  const confirmDeleteEntry = async (relPath) => {
    const res = await ideFetch(`/api/ide/file?path=${encodeURIComponent(relPath)}`, 'DELETE');
    setInlineDelete(null);
    if (!res.ok) return notify(res.data?.error || 'Không xóa được', true);
    notify(`Đã xóa ${relPath}`);
    setTabs((prev) => {
      const next = prev.filter((t) => t.path !== relPath && !t.path.startsWith(relPath + '/'));
      if (activePath === relPath || activePath.startsWith(relPath + '/')) setActivePath(next.length ? next[next.length - 1].path : '');
      return next;
    });
    refreshTree();
  };

  const runSearch = async (e) => {
    e?.preventDefault();
    const q = searchQ.trim();
    if (!q) { setSearchHits([]); return; }
    const res = await ideFetch(`/api/ide/search?q=${encodeURIComponent(q)}`);
    if (res.ok) setSearchHits(res.data.results || []);
  };

  const runCommand = async (raw) => {
    const cmd = String(raw || '').trim();
    if (!cmd) return;
    setShowTerm(true);
    setCmdHist((h) => [cmd, ...h.slice(0, 30)]);
    setHistIdx(-1);
    if (cmd.toLowerCase() === 'clear') {
      setTermLines([]);
      return;
    }
    setTermLines((prev) => [...prev, { type: 'cmd', text: `${info?.clinic_code || 'SB'}${termCwd ? '/' + termCwd : ''}> ${cmd}` }]);
    setRunning(true);
    try {
      const res = await ideFetch('/api/ide/run', 'POST', { command: cmd });
      if (!res.ok) {
        setTermLines((prev) => [...prev, { type: 'err', text: res.data?.error || `Lỗi (${res.status})` }]);
        return;
      }
      const d = res.data;
      if (d.cwd !== undefined) setTermCwd(d.cwd || '');
      if (d.clear) {
        setTermLines([]);
      } else {
        if (d.stdout) setTermLines((prev) => [...prev, { type: 'out', text: d.stdout }]);
        if (d.stderr) setTermLines((prev) => [...prev, { type: d.blocked ? 'warn' : 'err', text: d.stderr }]);
        setTermLines((prev) => [...prev, { type: 'dim', text: `↳ exit ${d.code} · ${d.duration_ms} ms` }]);
      }
      if (d.mutated) refreshTree();
    } finally {
      setRunning(false);
    }
  };

  const saveAllDirtyTabs = async () => {
    const dirty = tabs.filter((t) => t.content !== t.savedContent);
    for (const t of dirty) {
      const res = await ideFetch('/api/ide/file', 'PUT', { path: t.path, content: t.content });
      if (!res.ok) throw new Error(res.data?.error || `Không lưu được ${t.path}`);
      setTabs((prev) => prev.map((x) => (x.path === t.path ? { ...x, savedContent: x.content, mtime: res.data.mtime } : x)));
    }
    if (dirty.length) refreshTree();
  };

  const pollEspBuild = async () => {
    const res = await ideFetch('/api/ide/build-esp/status');
    if (!res.ok) return;
    setEspBuild(res.data);
    const j = res.data?.job;
    if (!j) return;
    const logs = j.logs || [];
    if (logs.length > lastEspLogLenRef.current) {
      const added = logs.slice(lastEspLogLenRef.current);
      lastEspLogLenRef.current = logs.length;
      setTermLines((prev) => [
        ...prev,
        ...added.map((line) => ({
          type: /LỖI|error|FAILED/i.test(line) ? 'err' : /THÀNH CÔNG|SUCCESS/i.test(line) ? 'cmd' : 'out',
          text: line,
        })),
      ]);
    }
    if (j.status === 'ok' && lastEspDoneIdRef.current !== j.id && j.result?.item) {
      lastEspDoneIdRef.current = j.id;
      notify(`Build thành công "${j.result.item.name} v${j.result.item.version}" — đã lưu vào Thư viện!`);
    } else if (j.status === 'error' && lastEspDoneIdRef.current !== j.id) {
      lastEspDoneIdRef.current = j.id;
      notify(j.error || 'Build ESP thất bại', true);
    }
  };

  useEffect(() => {
    if (espBuild?.job?.status !== 'running') return;
    const id = setInterval(pollEspBuild, 1500);
    return () => clearInterval(id);
  }, [espBuild?.job?.status]);

  const startEspBuild = async (e) => {
    e?.preventDefault();
    setShowTerm(true);
    try {
      await saveAllDirtyTabs();
    } catch (err) {
      return notify(err.message, true);
    }
    lastEspLogLenRef.current = 0;
    lastEspDoneIdRef.current = null;
    const res = await ideFetch('/api/ide/build-esp', 'POST', {
      project_dir: buildForm.project_dir.trim() === '.' ? '' : buildForm.project_dir.trim(),
      name: buildForm.name.trim() || 'Kiosk Sandbox',
      version: buildForm.version.trim() || '1.0.0',
      ota_enabled: !!buildForm.ota_enabled,
    });
    if (!res.ok) {
      notify(res.data?.error || 'Không bắt đầu được build ESP', true);
      setTermLines((prev) => [...prev, { type: 'err', text: `[BUILD] ${res.data?.error || 'Lỗi không xác định'}` }]);
      return;
    }
    setEspBuild((prev) => ({ ...prev, toolchain: res.data.toolchain, job: res.data.job }));
    const s = res.data.sources;
    setTermLines((prev) => [
      ...prev,
      { type: 'cmd', text: `[BUILD] Đã lưu toàn bộ tab đang sửa & bắt đầu build ESP từ: ${[s?.project_dir, s?.main].filter(Boolean).join('/')}${s?.config ? ` + ${s.config}` : ''}${s?.platformio_ini ? ` + ${s.platformio_ini}` : ''}` },
    ]);
    lastEspLogLenRef.current = (res.data.job?.logs || []).length;
  };

  const cancelEspBuild = async () => {
    const res = await ideFetch('/api/ide/build-esp/cancel', 'POST');
    if (res.ok) setEspBuild((prev) => ({ ...prev, job: res.data.job }));
  };

  const downloadEspBin = async (item) => {
    const headers = { 'X-Requested-With': 'clinic' };
    const c = getClinic();
    if (c) headers['X-Clinic'] = c;
    const res = await fetch(`/api/ide/build-esp/download/${item.id}`, { headers, credentials: 'same-origin' });
    if (!res.ok) return notify('Không tải được tệp .bin', true);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.filename || 'firmware.bin';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const espBuilding = espBuild?.job?.status === 'running';

  const logout = async () => {
    await ideFetch('/api/auth/logout', 'POST');
    setTabs([]);
    setActivePath('');
    setInfo(null);
    setAuth({ state: 'login', error: '' });
  };

  const syncScroll = () => {
    if (!taRef.current) return;
    if (hlRef.current) {
      hlRef.current.scrollTop = taRef.current.scrollTop;
      hlRef.current.scrollLeft = taRef.current.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = taRef.current.scrollTop;
    }
  };

  const updateCursor = (el) => {
    const pos = el.selectionStart || 0;
    const before = el.value.slice(0, pos).split('\n');
    setCursor({ line: before.length, col: before[before.length - 1].length + 1 });
  };

  const handleEditorKeyDown = (e) => {
    const el = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = el.selectionStart;
      const end = el.selectionEnd;
      const val = el.value;
      const next = e.shiftKey
        ? (() => {
            const ls = val.lastIndexOf('\n', s - 1) + 1;
            return val.slice(ls, ls + 2) === '  ' ? val.slice(0, ls) + val.slice(ls + 2) : val;
          })()
        : val.slice(0, s) + '  ' + val.slice(end);
      setTabs((prev) => prev.map((t) => (t.path === activePath ? { ...t, content: next } : t)));
      requestAnimationFrame(() => {
        if (!e.shiftKey) el.selectionStart = el.selectionEnd = s + 2;
        updateCursor(el);
      });
    }
  };

  const toggleFolder = (p) => {
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(p)) n.delete(p); else n.add(p);
      return n;
    });
  };

  const renderTreeNodes = (nodes, depth = 0) => nodes.map((n) => {
    const isFolder = n.type === 'folder';
    const isOpen = expanded.has(n.path);
    const isActive = activePath === n.path;
    const isRenaming = inlineRename?.from === n.path;
    const isDeleting = inlineDelete === n.path;
    return (
      <div key={n.path}>
        {isRenaming ? (
          <form className="ide-inline-form" onSubmit={submitRenameEntry}>
            <span className="ide-inline-label">Đổi tên / di chuyển</span>
            <input
              autoFocus
              value={inlineRename.value}
              onChange={(e) => setInlineRename((r) => ({ ...r, value: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Escape') setInlineRename(null); }}
            />
            <div className="ide-inline-btns">
              <button type="submit" className="ide-btn">Lưu</button>
              <button type="button" className="ide-btn ghost" onClick={() => setInlineRename(null)}>Hủy</button>
            </div>
          </form>
        ) : (
          <div
            className={`ide-tree-row ${isActive ? 'on' : ''}`}
            style={{ paddingLeft: 10 + depth * 14 }}
            onClick={() => (isFolder ? toggleFolder(n.path) : openFile(n.path))}
          >
            <span className="ide-tree-label">
              <span>{isFolder ? (isOpen ? '▾' : '▸') : fileBadge(n.name)}</span>
              <span>{n.name}</span>
            </span>
            <span className="ide-tree-btns" onClick={(e) => e.stopPropagation()}>
              {isFolder && (
                <button type="button" className="ide-icon-btn" title="Tạo tệp trong thư mục" onClick={() => openCreateForm('file', n.path)}>+</button>
              )}
              <button type="button" className="ide-icon-btn" title="Đổi tên" onClick={() => openRenameForm(n.path)}>✎</button>
              <button type="button" className="ide-icon-btn" title="Xóa" onClick={() => { setInlineCreate(null); setInlineRename(null); setInlineDelete(n.path); }}>×</button>
            </span>
          </div>
        )}
        {isDeleting && (
          <div className="ide-inline-confirm">
            <span>Xóa <strong>{n.name}</strong> khỏi sandbox?</span>
            <div className="ide-inline-btns">
              <button type="button" className="ide-btn danger" onClick={() => confirmDeleteEntry(n.path)}>Xóa</button>
              <button type="button" className="ide-btn ghost" onClick={() => setInlineDelete(null)}>Hủy</button>
            </div>
          </div>
        )}
        {isFolder && isOpen && n.children && renderTreeNodes(n.children, depth + 1)}
      </div>
    );
  });

  if (auth.state === 'loading') {
    return <div className="ide-login-wrap"><div className="ide-login-card"><p className="ide-login-sub">Đang kiểm tra phiên đăng nhập phòng khám...</p></div></div>;
  }

  if (auth.state === 'login') {
    return <LoginScreen initialError={auth.error} onLoggedIn={loadWorkspace} />;
  }

  if (auth.state === 'forbidden') {
    return (
      <div className="ide-login-wrap">
        <div className="ide-login-card">
          <h1>Không có quyền truy cập</h1>
          <p className="ide-login-sub">{auth.error}</p>
          <p className="ide-login-sub">Hãy nhờ Chủ phòng khám cấp vai trò <strong>Quản trị kỹ thuật</strong> hoặc quyền <code>ide.access</code>.</p>
          <button type="button" className="ide-btn full" onClick={logout}>Đăng xuất / Đổi tài khoản</button>
          <div className="ide-login-foot"><a href="/quan-ly">← Về trang quản lý</a></div>
        </div>
      </div>
    );
  }

  return (
    <div className="ide-shell">
      <header className="ide-titlebar">
        <div className="ide-title-left">
          <strong style={{ color: '#fff' }}>BoneDoc Code</strong>
          <span className="ide-pill">SANDBOX: {info?.clinic_code}</span>
          <span>{info?.clinic_name}</span>
        </div>
        <div className="ide-title-right">
          <span>{info?.user?.full_name} ({(info?.user?.roles || []).join(', ')})</span>
          <button
            type="button"
            className="ide-btn"
            onClick={() => { setShowBuildBar((v) => !v); pollEspBuild(); }}
            disabled={espBuilding && showBuildBar}
          >
            {espBuilding ? '⏳ Đang build ESP...' : '⚡ Build ESP (.bin)'}
          </button>
          <a href="/quan-ly#adm_firmware" className="ide-btn ghost" style={{ textDecoration: 'none' }}>Nạp USB / Thư viện</a>
          <button type="button" className="ide-btn ghost" onClick={() => setShowTerm((v) => !v)}>Terminal</button>
          <button type="button" className="ide-btn ghost" onClick={logout}>Đăng xuất</button>
        </div>
      </header>

      <div className={`ide-main ${sideView ? '' : 'no-sidebar'}`}>
        <nav className="ide-activity" aria-label="Thanh công cụ">
          <button type="button" className={`ide-act-btn ${sideView === 'explorer' ? 'on' : ''}`} title="Explorer (tệp)" onClick={() => setSideView((s) => (s === 'explorer' ? '' : 'explorer'))}>📁</button>
          <button type="button" className={`ide-act-btn ${sideView === 'search' ? 'on' : ''}`} title="Tìm kiếm" onClick={() => setSideView((s) => (s === 'search' ? '' : 'search'))}>🔍</button>
          <button type="button" className={`ide-act-btn ${sideView === 'run' ? 'on' : ''}`} title="Chạy Test & Lệnh an toàn" onClick={() => setSideView((s) => (s === 'run' ? '' : 'run'))}>▶</button>
        </nav>

        {sideView && (
          <aside className="ide-sidebar">
            {sideView === 'explorer' && (
              <>
                <div className="ide-side-head">
                  <span>Explorer</span>
                  <div className="ide-side-actions">
                    <button type="button" className="ide-icon-btn" title="Tạo tệp mới" onClick={() => openCreateForm('file')}>+F</button>
                    <button type="button" className="ide-icon-btn" title="Tạo thư mục mới" onClick={() => openCreateForm('folder')}>+D</button>
                    <button type="button" className="ide-icon-btn" title="Làm mới" onClick={refreshTree}>↻</button>
                  </div>
                </div>
                {inlineCreate && (
                  <form className="ide-inline-form" onSubmit={submitCreateEntry}>
                    <span className="ide-inline-label">
                      {inlineCreate.type === 'folder' ? 'Tạo thư mục mới' : 'Tạo tệp mới'}
                    </span>
                    <input
                      autoFocus
                      value={inlineCreate.value}
                      onChange={(e) => setInlineCreate((c) => ({ ...c, value: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === 'Escape') setInlineCreate(null); }}
                      placeholder={inlineCreate.type === 'folder' ? 'src/helpers' : 'scripts/app.js'}
                    />
                    <div className="ide-inline-btns">
                      <button type="submit" className="ide-btn">Tạo</button>
                      <button type="button" className="ide-btn ghost" onClick={() => setInlineCreate(null)}>Hủy</button>
                    </div>
                  </form>
                )}
                <div className="ide-tree">{renderTreeNodes(tree)}</div>
              </>
            )}

            {sideView === 'search' && (
              <>
                <div className="ide-side-head"><span>Tìm kiếm trong sandbox</span></div>
                <form className="ide-search-box" onSubmit={runSearch}>
                  <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Từ khóa..." />
                  <button type="submit" className="ide-btn">Tìm</button>
                </form>
                <div className="ide-tree">
                  {searchHits.map((h, i) => (
                    <div key={i} className="ide-search-hit" onClick={() => openFile(h.path)}>
                      <div className="ide-search-path">{h.path}:{h.line}</div>
                      <div className="ide-search-line">{h.text}</div>
                    </div>
                  ))}
                  {searchQ && searchHits.length === 0 && <div style={{ padding: 10, color: '#858585', fontSize: 12 }}>Không tìm thấy kết quả.</div>}
                </div>
              </>
            )}

            {sideView === 'run' && (
              <>
                <div className="ide-side-head"><span>Lệnh an toàn</span></div>
                <div className="ide-help-list">
                  <div className="ide-cmd-card">
                    <code>node --test</code>
                    <small>Chạy toàn bộ test trong sandbox (cô lập --permission).</small>
                    <button type="button" className="ide-btn" disabled={running} onClick={() => runCommand('node --test tests/sample.test.js')}>Chạy test mẫu</button>
                  </div>
                  <div className="ide-cmd-card">
                    <code>node scripts/hello.js</code>
                    <small>Chạy JS bị khóa đọc/ghi ngoài sandbox.</small>
                    <button type="button" className="ide-btn" disabled={running} onClick={() => runCommand('node scripts/hello.js')}>Chạy hello.js</button>
                  </div>
                  <div className="ide-cmd-card">
                    <code>ls</code>
                    <small>Liệt kê tệp trong thư mục sandbox.</small>
                    <button type="button" className="ide-btn" disabled={running} onClick={() => runCommand('ls')}>Liệt kê tệp</button>
                  </div>
                  {activeTab && /\.(js|mjs|cjs)$/i.test(activeTab.path) && (
                    <div className="ide-cmd-card">
                      <code>node --check {activeTab.path}</code>
                      <small>Kiểm tra cú pháp tệp đang mở.</small>
                      <button type="button" className="ide-btn" disabled={running} onClick={() => runCommand(`node --check ${activeTab.path}`)}>Kiểm tra</button>
                    </div>
                  )}
                  <div className="ide-cmd-card">
                    <code>Build ESP (.bin) tại chỗ</code>
                    <small>{info?.toolchain?.found ? `Tự lưu tab & build bằng ${info.toolchain.version}, đẩy thẳng .bin vào Thư viện.` : 'Máy chủ chưa cài PlatformIO.'}</small>
                    <button
                      type="button"
                      className="ide-btn"
                      disabled={espBuilding || !info?.toolchain?.found}
                      onClick={() => { setShowBuildBar(true); startEspBuild(); }}
                    >
                      {espBuilding ? 'Đang build...' : '⚡ Build & Lưu Thư viện'}
                    </button>
                  </div>
                  <div className="ide-cmd-card">
                    <code>pio run kiosk</code>
                    <small>{info?.toolchain?.found ? `PlatformIO sẵn sàng (${info.toolchain.version}).` : 'Máy chủ chưa cài PlatformIO.'}</small>
                    <button type="button" className="ide-btn" disabled={running || !info?.toolchain?.found} onClick={() => runCommand('pio run kiosk')}>Build PIO</button>
                  </div>
                  <p style={{ fontSize: 11.5, color: '#9da5b4', lineHeight: 1.45, margin: 0 }}>
                    Chặn mọi lệnh nguy hiểm: <code>rm</code>, <code>del</code>, <code>powershell</code>, <code>cmd</code>, <code>curl</code>, <code>npm</code>, <code>git</code>, <code>&&</code>, <code>|</code>, <code>..</code>.
                  </p>
                </div>
              </>
            )}
          </aside>
        )}

        <main className={`ide-work ${showTerm ? '' : 'no-term'}`}>
          <section className="ide-editor-col">
            <div className="ide-tabs">
              {tabs.map((t) => {
                const dirty = t.content !== t.savedContent;
                return (
                  <div key={t.path} className={`ide-tab ${t.path === activePath ? 'on' : ''}`} onClick={() => setActivePath(t.path)}>
                    <span>{fileBadge(t.path)}</span>
                    <span>{t.path.split('/').pop()}</span>
                    {dirty && <span className="ide-tab-dirty" title="Chưa lưu" />}
                    <button type="button" className="ide-tab-x" onClick={(e) => { e.stopPropagation(); closeTab(t.path); }}>×</button>
                  </div>
                );
              })}
            </div>

            {showBuildBar && (
              <form className="ide-build-bar" onSubmit={startEspBuild}>
                <strong style={{ color: '#9cdcfe' }}>Build ESP:</strong>
                <label>Thư mục
                  <input type="text" style={{ width: 90 }} value={buildForm.project_dir} onChange={(e) => setBuildForm((f) => ({ ...f, project_dir: e.target.value }))} placeholder=". hoặc kiosk" disabled={espBuilding} />
                </label>
                <label>Tên
                  <input type="text" style={{ width: 140 }} value={buildForm.name} onChange={(e) => setBuildForm((f) => ({ ...f, name: e.target.value }))} disabled={espBuilding} />
                </label>
                <label>Bản
                  <input type="text" style={{ width: 68 }} value={buildForm.version} onChange={(e) => setBuildForm((f) => ({ ...f, version: e.target.value }))} disabled={espBuilding} />
                </label>
                <label>
                  <input type="checkbox" checked={buildForm.ota_enabled} onChange={(e) => setBuildForm((f) => ({ ...f, ota_enabled: e.target.checked }))} disabled={espBuilding} />
                  OTA
                </label>
                <button type="submit" className="ide-btn" disabled={espBuilding}>
                  {espBuilding ? 'Đang biên dịch...' : 'Build & Lưu Thư viện'}
                </button>
                {espBuilding && <button type="button" className="ide-btn danger" onClick={cancelEspBuild}>Hủy</button>}
                <button type="button" className="ide-btn ghost" onClick={() => setShowBuildBar(false)}>×</button>
              </form>
            )}

            {espBuild?.job?.status === 'ok' && espBuild.job.result?.item && showBuildBar && (
              <div className="ide-build-ok">
                <span>
                  ✓ Build xong <strong>{espBuild.job.result.item.name} v{espBuild.job.result.item.version}</strong> ({fmtBytes(espBuild.job.result.item.size_bytes)}) — đã tự lưu vào Thư viện!
                  {espBuild.job.result.ota_token ? ` · OTA token: ${espBuild.job.result.ota_token}` : ''}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="ide-btn ghost" onClick={() => downloadEspBin(espBuild.job.result.item)}>Tải .bin</button>
                  <a href="/quan-ly#adm_firmware" className="ide-btn" style={{ textDecoration: 'none' }}>Mở Nạp USB</a>
                </div>
              </div>
            )}

            {inlineCloseTab && (
              <div className="ide-inline-bar">
                <span>Tệp <strong>{inlineCloseTab}</strong> có thay đổi chưa lưu.</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="ide-btn" onClick={async () => { const p = inlineCloseTab; await saveActiveFile(p); closeTab(p, true); }}>Lưu &amp; Đóng</button>
                  <button type="button" className="ide-btn danger" onClick={() => closeTab(inlineCloseTab, true)}>Bỏ thay đổi &amp; Đóng</button>
                  <button type="button" className="ide-btn ghost" onClick={() => setInlineCloseTab(null)}>Hủy</button>
                </div>
              </div>
            )}

            {activeTab ? (
              <>
                <div className="ide-breadcrumb">
                  <span>{activeTab.path.replace(/\//g, ' › ')}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {/\.(js|mjs|cjs)$/i.test(activeTab.path) && (
                      <button type="button" className="ide-btn ghost" disabled={running} onClick={() => runCommand(`node --check ${activeTab.path}`)}>Check cú pháp</button>
                    )}
                    <button type="button" className="ide-btn" onClick={() => saveActiveFile(activeTab.path)}>Lưu (Ctrl+S)</button>
                  </div>
                </div>
                <div className="ide-code-wrap">
                  <pre className="ide-gutter" ref={gutterRef} aria-hidden="true">{lineNumbers}</pre>
                  <div className="ide-code-stage">
                    <pre className="ide-hl" ref={hlRef} aria-hidden="true" dangerouslySetInnerHTML={{ __html: highlighted }} />
                    <textarea
                      ref={taRef}
                      className="ide-ta"
                      value={activeTab.content}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      autoComplete="off"
                      onChange={(e) => setTabs((prev) => prev.map((t) => (t.path === activeTab.path ? { ...t, content: e.target.value } : t)))}
                      onScroll={syncScroll}
                      onKeyDown={handleEditorKeyDown}
                      onClick={(e) => updateCursor(e.currentTarget)}
                      onKeyUp={(e) => updateCursor(e.currentTarget)}
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="ide-empty">
                <div>
                  <h2 style={{ color: '#cccccc', marginBottom: 6 }}>BoneDoc Code Sandbox</h2>
                  <p style={{ margin: '0 0 12px' }}>Chọn tệp ở Explorer bên trái để bắt đầu chỉnh sửa hoặc chạy lệnh test.</p>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                    <button type="button" className="ide-btn" onClick={() => openCreateForm('file')}>Tạo tệp mới</button>
                    <button type="button" className="ide-btn ghost" onClick={() => openFile('README.md')}>Mở README.md</button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {showTerm && (
            <section className="ide-term">
              <div className="ide-term-head">
                <span>Terminal (Sandbox an toàn — không cho lệnh nguy hiểm)</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="ide-btn ghost" disabled={running} onClick={() => runCommand('node --test')}>node --test</button>
                  <button type="button" className="ide-btn ghost" onClick={() => setTermLines([])}>Xóa</button>
                  <button type="button" className="ide-btn ghost" onClick={() => setShowTerm(false)}>×</button>
                </div>
              </div>
              <div className="ide-term-out" ref={termOutRef}>
                {termLines.map((l, i) => (
                  <div key={i} className={`term-${l.type}`}>{l.text}</div>
                ))}
              </div>
              <form
                className="ide-term-in"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (running) return;
                  const c = cmdInput;
                  setCmdInput('');
                  runCommand(c);
                }}
              >
                <span className="ide-term-prompt">{info?.clinic_code}{termCwd ? `/${termCwd}` : ''}&gt;</span>
                <input
                  value={cmdInput}
                  disabled={running}
                  onChange={(e) => setCmdInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' && cmdHist.length) {
                      const next = Math.min(histIdx + 1, cmdHist.length - 1);
                      setHistIdx(next);
                      setCmdInput(cmdHist[next]);
                    } else if (e.key === 'ArrowDown') {
                      const next = Math.max(histIdx - 1, -1);
                      setHistIdx(next);
                      setCmdInput(next === -1 ? '' : cmdHist[next]);
                    }
                  }}
                  placeholder='PowerShell/CMD/POSIX sandbox: dir | ls | cd | cat | Get-Content | Set-Content | node --test | pipe | && | >'
                />
                <button type="submit" className="ide-btn" disabled={running}>{running ? 'Đang chạy...' : 'Chạy'}</button>
              </form>
            </section>
          )}
        </main>
      </div>

      <footer className="ide-status">
        <div className="ide-status-group">
          <span>🔒 Sandbox: {info?.clinic_code}</span>
          <span>{stats.file_count} tệp · {fmtBytes(stats.total_bytes)} / {fmtBytes(info?.limits?.max_total_bytes || 20 * 1024 * 1024)}</span>
        </div>
        <div className="ide-status-group">
          <span>Ln {cursor.line}, Col {cursor.col}</span>
          <span>UTF-8</span>
          <span>{langLabel(lang)}</span>
        </div>
      </footer>

      {toastMsg && <div className={`ide-toast ${toastMsg.isErr ? 'err' : ''}`}>{toastMsg.msg}</div>}
    </div>
  );
}

function LoginScreen({ initialError, onLoggedIn }) {
  const [clinicCode, setClinicCode] = useState(getClinic());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [err, setErr] = useState(initialError || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const code = clinicCode.trim().toUpperCase();
      if (code) setClinic(code);
      if (challenge) {
        const res = await ideFetch('/api/auth/login/otp', 'POST', { challenge, code: otp.trim() }, code);
        if (!res.ok) { setErr(res.data?.error || 'Mã 2FA không đúng'); return; }
      } else {
        const res = await ideFetch('/api/auth/login', 'POST', { username: username.trim(), password }, code);
        if (!res.ok) { setErr(res.data?.error || 'Đăng nhập thất bại'); return; }
        if (res.data?.need_otp && res.data?.challenge) {
          setChallenge(res.data.challenge);
          return;
        }
      }
      await onLoggedIn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ide-login-wrap">
      <form className="ide-login-card" onSubmit={submit}>
        <div className="ide-login-brand">
          <div className="ide-login-badge">&lt;/&gt;</div>
          <div>
            <h1>BoneDoc Code Sandbox</h1>
          </div>
        </div>
        <p className="ide-login-sub">
          Đăng nhập bằng tài khoản phòng khám có quyền <strong>Quản trị kỹ thuật</strong> (<code>owner</code>, <code>admin</code>, <code>tech_admin</code>).
        </p>

        {err && <div className="ide-err">{err}</div>}

        {!challenge ? (
          <>
            <div className="ide-field">
              <label>Mã phòng khám (để trống nếu chạy 1 phòng khám)</label>
              <input value={clinicCode} onChange={(e) => setClinicCode(e.target.value)} placeholder="VD: PK001" autoComplete="organization" />
            </div>
            <div className="ide-field">
              <label>Tên đăng nhập</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus autoComplete="username" />
            </div>
            <div className="ide-field">
              <label>Mật khẩu</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </div>
          </>
        ) : (
          <div className="ide-field">
            <label>Mã xác thực 2 lớp (2FA)</label>
            <input value={otp} onChange={(e) => setOtp(e.target.value)} required autoFocus placeholder="6 chữ số" inputMode="numeric" />
          </div>
        )}

        <button type="submit" className="ide-btn full" disabled={busy}>
          {busy ? 'Đang đăng nhập...' : (challenge ? 'Xác nhận 2FA' : 'Đăng nhập vào Sandbox')}
        </button>

        <div className="ide-login-foot">
          <a href="/quan-ly">← Về phần mềm phòng khám</a>
          <span>Cô lập theo phòng khám</span>
        </div>
      </form>
    </div>
  );
}
