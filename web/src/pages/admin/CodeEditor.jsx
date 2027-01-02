// Trình soạn thảo code nhẹ tích hợp ngay trong web (không dùng thư viện ngoài).
// Hỗ trợ: đánh số dòng đồng bộ cuộn, phím Tab thụt lề 2 khoảng trắng, vị trí dòng/cột, tìm kiếm nhanh & nhảy dòng.
import { useMemo, useRef, useState } from 'react';
import { Button, Tag } from '../../ui/index.js';

export function CodeEditor({
  filename,
  value,
  onChange,
  modified = false,
  readOnly = false,
  onReset,
  height = 500,
}) {
  const taRef = useRef(null);
  const gutterRef = useRef(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [wrap, setWrap] = useState(false);
  const [findText, setFindText] = useState('');

  const lineCount = useMemo(() => String(value ?? '').split('\n').length, [value]);
  const lineNumbers = useMemo(() => {
    const arr = [];
    for (let i = 1; i <= lineCount; i++) arr.push(i);
    return arr.join('\n');
  }, [lineCount]);

  const updateCursor = (el) => {
    if (!el) return;
    const pos = el.selectionStart || 0;
    const before = el.value.slice(0, pos);
    const lines = before.split('\n');
    setCursor({ line: lines.length, col: lines[lines.length - 1].length + 1 });
  };

  const handleScroll = () => {
    if (gutterRef.current && taRef.current) {
      gutterRef.current.scrollTop = taRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e) => {
    if (readOnly) return;
    const el = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const cur = el.value;
      if (e.shiftKey) {
        const lineStart = cur.lastIndexOf('\n', start - 1) + 1;
        if (cur.slice(lineStart, lineStart + 2) === '  ') {
          const next = cur.slice(0, lineStart) + cur.slice(lineStart + 2);
          onChange?.(next);
          requestAnimationFrame(() => {
            el.selectionStart = Math.max(lineStart, start - 2);
            el.selectionEnd = Math.max(lineStart, end - 2);
            updateCursor(el);
          });
        }
      } else {
        const next = cur.slice(0, start) + '  ' + cur.slice(end);
        onChange?.(next);
        requestAnimationFrame(() => {
          el.selectionStart = el.selectionEnd = start + 2;
          updateCursor(el);
        });
      }
    }
  };

  const findNext = () => {
    const el = taRef.current;
    const q = findText.trim();
    if (!el || !q) return;
    const text = el.value.toLowerCase();
    const needle = q.toLowerCase();
    let idx = text.indexOf(needle, el.selectionEnd || 0);
    if (idx === -1) idx = text.indexOf(needle, 0);
    if (idx !== -1) {
      el.focus();
      el.setSelectionRange(idx, idx + q.length);
      updateCursor(el);
      const lineIdx = el.value.slice(0, idx).split('\n').length;
      el.scrollTop = Math.max(0, (lineIdx - 6) * 19.2);
      handleScroll();
    }
  };

  return (
    <div className="fw-ide">
      <div className="fw-ide-bar">
        <div className="fw-ide-title">
          <code>{filename}</code>
          {modified ? <Tag tone="warn">Đã sửa tay</Tag> : <Tag tone="ok">Theo Kiosk Studio</Tag>}
          {readOnly && <Tag>Chỉ đọc</Tag>}
        </div>
        <div className="fw-ide-tools">
          <input
            className="fw-ide-find"
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); findNext(); } }}
            placeholder="Tìm trong code..."
            aria-label="Tìm trong code"
          />
          <Button variant="ghost" icon="search" onClick={findNext}>Tìm</Button>
          <Button variant="ghost" onClick={() => setWrap((w) => !w)}>{wrap ? 'Tắt ngắt dòng' : 'Ngắt dòng'}</Button>
          {modified && onReset && (
            <Button variant="ghost" icon="refresh" onClick={onReset}>Khôi phục bản sinh tự động</Button>
          )}
        </div>
      </div>

      <div className="fw-ide-body" style={{ height }}>
        <pre className="fw-ide-gutter" ref={gutterRef} aria-hidden="true">{lineNumbers}</pre>
        <textarea
          ref={taRef}
          className={`fw-ide-input ${wrap ? 'wrap' : ''}`}
          value={value}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          onChange={(e) => onChange?.(e.target.value)}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          onClick={(e) => updateCursor(e.currentTarget)}
          onKeyUp={(e) => updateCursor(e.currentTarget)}
          aria-label={`Trình soạn code ${filename}`}
        />
      </div>

      <div className="fw-ide-status">
        <span>Dòng {cursor.line}, Cột {cursor.col}</span>
        <span>{lineCount} dòng · {String(value ?? '').length.toLocaleString('vi-VN')} ký tự · UTF-8</span>
        <span>{readOnly ? 'Chế độ xem' : 'Tab: thụt 2 khoảng trắng · Shift+Tab: bỏ thụt'}</span>
      </div>
    </div>
  );
}
