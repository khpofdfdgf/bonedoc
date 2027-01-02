// Trợ lý AI Voice Scribe: ghi âm giọng nói tiếng Việt (Web Speech API) hoặc nhập tay,
// gửi bản chép lời lên POST /api/clinical/voice-scribe để trích xuất cấu trúc bệnh án,
// xem trước và áp dụng/ghép vào phiếu khám hiện tại.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, Card, Field, Icon, Tag, confirmBox, toast } from '../../ui/index.js';
import { A } from './common.js';
import s from './exam.module.css';

const FIELD_META = [
  ['symptoms', 'Triệu chứng'],
  ['history', 'Bệnh sử'],
  ['exam_notes', 'Khám lâm sàng'],
  ['diagnosis_hint', 'Chẩn đoán gợi ý'],
  ['advice', 'Lời dặn bác sĩ'],
];

const getSpeechRecognition = () => {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

const combineText = (current, incoming, sep = '\n') => {
  const cur = String(current || '').trim();
  const next = String(incoming || '').trim();
  if (!next) return cur;
  if (!cur) return next;
  if (cur.toLowerCase().includes(next.toLowerCase())) return cur;
  return `${cur}${sep}${next}`;
};

export default function VoiceScribe({ lock, patient, doc, vit, sys, patch, onApplyAdvice }) {
  const SpeechCtor = getSpeechRecognition();
  const speechSupported = !!SpeechCtor;

  const [listening, setListening] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [speechErr, setSpeechErr] = useState('');
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const [busy, setBusy] = useState(false);
  const [apiErr, setApiErr] = useState('');
  const [result, setResult] = useState(null);

  const recRef = useRef(null);
  const wantListenRef = useRef(false);

  const stopListening = () => {
    wantListenRef.current = false;
    setListening(false);
    setInterim('');
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      try { rec.onend = null; rec.stop(); } catch { /* bỏ qua */ }
    }
  };

  useEffect(() => () => stopListening(), []);

  if (lock) return null;

  const startListening = () => {
    if (!SpeechCtor) {
      setSpeechErr('Trình duyệt hiện tại không hỗ trợ nhận diện giọng nói (Web Speech API). Bạn vẫn có thể nhập hoặc dán nội dung vào ô bên dưới.');
      return;
    }
    setSpeechErr('');
    setMicDenied(false);
    setApiErr('');

    try {
      const rec = new SpeechCtor();
      rec.lang = 'vi-VN';
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (ev) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          const text = item[0]?.transcript || '';
          if (item.isFinal) finalChunk += `${text} `;
          else interimChunk += text;
        }
        if (finalChunk.trim()) {
          setTranscript((prev) => {
            const p = prev.trim();
            return p ? `${p} ${finalChunk.trim()}` : finalChunk.trim();
          });
        }
        setInterim(interimChunk);
      };

      rec.onerror = (ev) => {
        const code = ev?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setMicDenied(true);
          setSpeechErr('Chưa được cấp quyền microphone. Hãy cho phép quyền micro trong trình duyệt hoặc nhập/dán nội dung trực tiếp vào ô văn bản.');
          stopListening();
        } else if (code === 'audio-capture') {
          setSpeechErr('Không tìm thấy thiết bị microphone. Bạn có thể nhập hoặc dán nội dung khám vào ô văn bản.');
          stopListening();
        } else if (code === 'network') {
          setSpeechErr('Lỗi mạng khi nhận diện giọng nói. Bạn có thể kiểm tra kết nối hoặc nhập trực tiếp.');
        } else if (code !== 'no-speech' && code !== 'aborted') {
          setSpeechErr(`Không thể tiếp tục nghe (${code}). Bạn có thể thử lại hoặc nhập thủ công.`);
        }
      };

      rec.onend = () => {
        setInterim('');
        if (wantListenRef.current && recRef.current === rec) {
          try { rec.start(); } catch { stopListening(); }
        } else {
          setListening(false);
        }
      };

      recRef.current = rec;
      wantListenRef.current = true;
      rec.start();
      setListening(true);
    } catch {
      wantListenRef.current = false;
      setListening(false);
      setSpeechErr('Không thể khởi động microphone. Vui lòng nhập hoặc dán nội dung khám vào ô bên dưới.');
    }
  };

  const toggleListening = () => {
    if (listening) stopListening();
    else startListening();
  };

  const analyze = async () => {
    const clean = `${transcript} ${interim}`.trim();
    if (!clean) {
      toast('Vui lòng nói hoặc nhập nội dung khám trước khi phân tích', true);
      return;
    }
    if (listening) stopListening();
    setBusy(true);
    setApiErr('');
    try {
      const currentExamNotes = Object.entries(doc.exam || {})
        .map(([k, v]) => (v?.text ? `${k}: ${v.text}` : ''))
        .filter(Boolean)
        .join('; ');
      const payload = {
        transcript: clean,
        patient_context: {
          name: patient?.full_name || '',
          gender: patient?.gender || '',
          age_months: patient?.age_months ?? null,
          allergy: patient?.allergy || '',
          medical_history: patient?.medical_history || '',
          vitals: vit || {},
        },
        current_fields: {
          reason: doc.reason || '',
          history: doc.history || '',
          exam_notes: currentExamNotes,
          diagnosis_hint: doc.dx?.text || doc.dx?.icd || '',
          conclusion: doc.conclusion || '',
        },
      };
      const res = await api(`${A}/voice-scribe`, 'POST', payload);
      if (!res?.ok || !res?.fields) {
        setApiErr('Không nhận được kết quả phân tích hợp lệ từ máy chủ.');
        return;
      }
      setResult(res);
      toast(res.mode === 'ai' ? 'AI đã phân tích xong bản ghi' : 'Đã trích xuất nhanh bản ghi');
    } catch (err) {
      setApiErr(err?.message || 'Không thể phân tích nội dung lúc này.');
    } finally {
      setBusy(false);
    }
  };

  const applyToExam = async () => {
    if (!result?.fields) return;
    const f = result.fields;
    const updates = {};

    const hasExistingNotes = Boolean(
      (f.symptoms && String(doc.reason || '').trim()) ||
      (f.history && String(doc.history || '').trim()) ||
      (f.advice && String(doc.conclusion || '').trim())
    );

    if (hasExistingNotes) {
      const ok = await confirmBox(
        'Phiếu khám đã có ghi chú hiện tại. Hệ thống sẽ GHÉP THÊM nội dung mới (không xóa ghi chú cũ của bác sĩ). Tiếp tục?'
      );
      if (!ok) return;
    }

    if (f.symptoms) updates.reason = combineText(doc.reason, f.symptoms, '; ');
    if (f.history) updates.history = combineText(doc.history, f.history, '\n');

    if (f.exam_notes && Array.isArray(sys) && sys.length > 0) {
      const target = sys.find((x) => /general|toan_than|tong_quat/i.test(x.key)) || sys[0];
      const existingText = doc.exam?.[target.key]?.text || '';
      const merged = combineText(existingText, f.exam_notes, '; ');
      updates.exam = {
        ...(doc.exam || {}),
        [target.key]: { normal: false, text: merged },
      };
    }

    const conclusionParts = [];
    if (f.diagnosis_hint && !doc.dx?.icd) {
      conclusionParts.push(`Chẩn đoán gợi ý: ${f.diagnosis_hint}`);
    }
    if (f.advice) {
      conclusionParts.push(f.advice);
    }
    if (conclusionParts.length) {
      updates.conclusion = combineText(doc.conclusion, conclusionParts.join('\n'), '\n');
    }

    if (f.advice && typeof onApplyAdvice === 'function') {
      onApplyAdvice(f.advice);
    }

    if (Object.keys(updates).length) {
      patch(updates);
      toast('Đã áp dụng nội dung vào phiếu khám (chưa lưu máy chủ — nhớ bấm Lưu bệnh án)');
    } else {
      toast('Không có trường dữ liệu mới để điền vào phiếu khám');
    }
  };

  const clearAll = () => {
    stopListening();
    setTranscript('');
    setInterim('');
    setResult(null);
    setApiErr('');
    setSpeechErr('');
  };

  const hasText = Boolean(`${transcript} ${interim}`.trim());
  const extracted = result?.fields || {};
  const hasAnyExtracted = FIELD_META.some(([k]) => Boolean(extracted[k] && String(extracted[k]).trim()));

  return (
    <Card
      className={s.voiceBox}
      title="AI Voice Scribe — Ghi chép & Điền phiếu khám"
      icon="robot"
      actions={
        <div className={s.voiceActions}>
          {listening && (
            <span className={s.voiceLive} role="status" aria-live="polite">
              <span className={s.voiceDot} aria-hidden="true" />
              Đang nghe tiếng Việt…
            </span>
          )}
          <Button
            variant={listening ? 'danger' : 'pri'}
            icon={listening ? 'circle-x' : 'robot'}
            onClick={toggleListening}
            disabled={busy}
          >
            {listening ? 'Dừng nghe' : 'Mở AI Voice'}
          </Button>
        </div>
      }
    >
      {(!speechSupported || micDenied || speechErr) && (
        <div className={s.voiceNotice} role="status">
          <Icon name={micDenied || !speechSupported ? 'alert-triangle' : 'info'} size={15} />
          <span>
            {speechErr ||
              'Trình duyệt không hỗ trợ Web Speech API (khuyến nghị Chrome/Edge). Bạn vẫn có thể gõ hoặc dán nội dung khám vào ô bên dưới để AI phân tích.'}
          </span>
        </div>
      )}

      <Field label="Nội dung hội thoại / ghi chép khám (có thể chỉnh sửa trước khi phân tích)">
        <textarea
          rows={3}
          value={transcript}
          onChange={(ev) => setTranscript(ev.target.value)}
          placeholder="Nhấn “Mở AI Voice” để đọc bằng tiếng Việt (ví dụ: Bệnh nhân sốt nhẹ 2 ngày, ho khan, khám họng đỏ, nghi viêm họng cấp, dặn uống nhiều nước và tái khám sau 3 ngày…), hoặc gõ/dán nội dung tại đây."
        />
      </Field>

      {interim && (
        <div className={s.voiceInterim} aria-live="polite">
          <b>Đang nhận diện:</b> {interim}
        </div>
      )}

      <div className="toolbar" style={{ margin: '10px 0 0' }}>
        <Button
          variant="pri"
          icon="check"
          busy={busy}
          disabled={!hasText || busy}
          onClick={analyze}
        >
          Phân tích &amp; Điền tự động
        </Button>
        {(hasText || result) && (
          <Button variant="ghost" icon="trash" disabled={busy} onClick={clearAll}>
            Xóa bản ghi
          </Button>
        )}
        <span className="muted" style={{ fontSize: 12 }}>
          Nội dung chỉ điền vào phiếu sau khi bạn xem trước và xác nhận áp dụng.
        </span>
      </div>

      {apiErr && (
        <div className={s.voiceErr} role="alert">
          <Icon name="alert-triangle" size={15} /> {apiErr}
        </div>
      )}

      {result && (
        <div className={s.voicePreview}>
          <div className={s.voicePreviewHead}>
            <div className={s.inline}>
              <b>Xem trước dữ liệu trích xuất</b>
              <Tag tone={result.mode === 'ai' ? 'ok' : 'warn'}>
                {result.mode === 'ai' ? 'AI' : 'Trích xuất nhanh'}
              </Tag>
              {result.model && <span className="muted" style={{ fontSize: 12 }}>({result.model})</span>}
            </div>
            <Button variant="pri" icon="circle-check" disabled={!hasAnyExtracted} onClick={applyToExam}>
              Áp dụng vào phiếu khám
            </Button>
          </div>

          {result.summary && (
            <p className={s.voiceSummary}>
              <b>Tóm tắt:</b> {result.summary}
            </p>
          )}

          {Array.isArray(result.warnings) && result.warnings.length > 0 && (
            <div className={s.voiceWarnList} role="alert">
              <div className={s.inline}><Icon name="alert-triangle" size={15} /> <b>Lưu ý:</b></div>
              <ul>
                {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}

          {hasAnyExtracted ? (
            <div className={s.voiceGrid}>
              {FIELD_META.map(([key, label]) => {
                const val = extracted[key];
                if (!val || !String(val).trim()) return null;
                return (
                  <div key={key} className={s.voiceField}>
                    <div className={s.voiceFieldLabel}>{label}</div>
                    <div className={s.voiceFieldVal}>{val}</div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted" style={{ margin: '6px 0 0' }}>
              Chưa trích xuất được trường cụ thể từ đoạn văn bản. Bạn có thể bổ sung thêm chi tiết và phân tích lại.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
