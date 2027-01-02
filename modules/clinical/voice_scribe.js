'use strict';
// AI Voice Scribe cho phòng khám: chuyển bản ghi giọng nói bác sĩ (tiếng Việt) thành cấu trúc bệnh án.
// Ưu tiên nhà cung cấp AI đã cấu hình trong nền tảng; tự động rơi về bộ tách quy tắc tiếng Việt khi chưa có khóa AI hoặc lỗi.

const MAX_TRANSCRIPT_LEN = 12_000;
const AI_TIMEOUT_MS = 12_000;
const ALLOWED_ROLES = ['doctor', 'nurse', 'admin', 'manager'];

let aiLib = null;
try {
  aiLib = require('../../platform/modules/ai/lib');
} catch {
  aiLib = null;
}

const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

const cleanText = (s, max = 4000) =>
  String(s ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);

const safeRedact = (s) => (aiLib && typeof aiLib.redact === 'function' ? aiLib.redact(s) : String(s ?? ''));

const SECTION_CUES = [
  {
    key: 'advice',
    strong: [
      'loi dan', 'dan benh nhan', 'dan bn', 'dan do', 'huong dan', 'tu van',
      'tai kham', 'kham lai', 'hen tai kham', 'quay lai ngay', 'di cap cuu ngay',
      'theo doi tai nha', 'nghi ngoi', 'kieng', 'uong nhieu nuoc', 'an uong',
    ],
    weak: [
      'uong thuoc', 'dung thuoc', 'nho thuoc', 'boi thuoc', 'xong mui', 'suc hong',
      'chuom', 'tap the duc', 've sinh', 'giu am', 'deo khau trang', 'bo sung', 'tranh',
    ],
  },
  {
    key: 'diagnosis_hint',
    strong: [
      'chan doan', 'nghi ngo', 'theo doi', 'nghi nhieu den', 'nghi nhieu',
      'huong toi', 'ket luan', 'so bo', 'ban dau la', 'co the bi', 'kha nang cao',
    ],
    weak: [
      'viem ', 'nhiem trung', 'nhiem sieu vi', 'nhiem khuan', 'hoi chung',
      'tang huyet ap', 'dai thao duong', 'roi loan', 'trao nguoc', 'cam cum',
      'thoai hoa', 'gay xuong', 'xuat huyet',
    ],
  },
  {
    key: 'exam_notes',
    strong: [
      'kham thay', 'kham lam sang', 'kham thuc the', 'tong trang', 'sinh hieu',
      'huyet ap', 'nhip tim', 'nhip tho', 'spo2', 'sp02', 'nhiet do',
      'an dau', 'de khang', 'phan ung thanh bung', 'am thoi', 'ran am', 'ran rit',
      'ran ngay', 'phoi trong', 'tim deu', 'bung mem', 'da niem',
    ],
    weak: [
      'mach ', 'can nang', 'chieu cao', 'bmi', 'tinh tiep xuc', 'tinh tao',
      'hong do', 'amidan', 'tai mang nhi', 'mui ne', 'hach ngoai vi', 'phu chi',
      'kham tai', 'kham mui', 'kham hong', 'kham bung', 'kham phoi', 'kham tim',
    ],
  },
  {
    key: 'history',
    strong: [
      'tien su', 'benh su', 'khoi phat', 'bat dau tu', 'cach day', 'benh nen',
      'tung bi', 'da dung thuoc', 'dang dung thuoc', 'di ung', 'gia dinh co',
      'tiem chung', 'phau thuat',
    ],
    weak: [
      'keo dai', 'may ngay nay', 'tu hom qua', 'tuan truoc', 'thang truoc',
      'hut thuoc', 'uong ruou', 'thoi quen', 'dang dieu tri', 'tien can',
    ],
  },
  {
    key: 'symptoms',
    strong: [
      'trieu chung', 'ly do kham', 'den kham vi', 'than phien', 'benh nhan than',
      'bn than', 'benh nhan ke', 'bn ke',
    ],
    weak: [
      'dau ', 'sot', 'ho ', 'ho khan', 'ho co dam', 'met moi', 'met ', 'kho tho',
      'chong mat', 'buon non', 'non ', 'tieu chay', 'tao bon', 'ngua', 'phat ban',
      'dau dau', 'dau bung', 'dau nguc', 'dau hong', 'dau lung', 'dau khop',
      'so mui', 'nghet mui', 'mat ngu', 'te bi', 'sung ', 'o nong', 'o chua',
      'kho tieu', 'tieu buot', 'tieu rat', 'chay mau', 'ret run', 'nhuc moi',
    ],
  },
];

// Loại bỏ nhãn đầu câu (ví dụ "Lời dặn:") nhưng giữ nguyên nội dung phía sau.
const LEADING_LABEL_RE = /^(?:triệu chứng|lý do khám|tiền sử|bệnh sử|khám lâm sàng|khám thực thể|khám thấy|chẩn đoán(?: sơ bộ)?|nghi ngờ|kết luận|lời dặn|dặn bệnh nhân|dặn dò|hướng dẫn|tư vấn|sinh hiệu)\s*[:\-–]\s*/i;

const RED_FLAG_PATTERNS = [
  { re: /\bkho tho\b/, label: 'khó thở' },
  { re: /\bdau nguc\b/, label: 'đau ngực' },
  { re: /\bco giat\b/, label: 'co giật' },
  { re: /\blo mo\b|\bhon me\b|\bngat\b/, label: 'rối loạn tri giác / ngất' },
  { re: /\btim tai\b/, label: 'tím tái' },
  { re: /\bra mau\b|\bnon ra mau\b|\bho ra mau\b|\bdi ngoai ra mau\b/, label: 'xuất huyết / ra máu' },
  { re: /\bsot cao\b|\b(?:39|40|41)(?:[.,]\d)?\s*(?:do|°c|c)?\b/, label: 'sốt cao' },
];

const MED_MENTION_RE = /\b(uong thuoc|dung thuoc|khang sinh|khang viem|giam dau|ha sot|paracetamol|ibuprofen|amoxicillin|augmentin|cefixim|azithromycin|omeprazol|thuoc bo|si ro|siro|vien|goi|ong|lieu|mg)\b/;

function splitClauses(transcript) {
  // Tách theo dấu câu (không tách số thập phân như 38.2) hoặc xuống dòng; thêm điểm tách trước các cụm đánh dấu phần lớn nếu viết liền bằng dấu phẩy.
  const normalized = String(transcript ?? '').replace(/\r\n/g, '\n');
  const rawParts = normalized
    .split(/(?:\.(?!\d)|[!?;]+|\n+)+/g)
    .map((x) => x.trim())
    .filter(Boolean);

  const sectionStartRe = /,\s*(?=(?:triệu\s+chứng|tiền\s+sử|bệnh\s+sử|khám\s+(?:thấy|lâm\s+sàng|thực\s+thể)|sinh\s+hiệu|chẩn\s+đoán|nghi\s+ngờ|theo\s+dõi|kết\s+luận|lời\s+dặn|dặn\s+(?:bệnh\s+nhân|dò)|tái\s+khám|kiêng|nghỉ\s+ngơi)\b)/gi;

  const out = [];
  for (const part of rawParts) {
    const sub = part.split(sectionStartRe).map((s) => s.trim()).filter(Boolean);
    for (const s of sub) {
      if (s.length >= 2) out.push(s);
    }
  }
  return out;
}

function classifyClause(clause) {
  const f = fold(clause);
  let bestKey = null;
  let bestScore = 0;

  for (const sec of SECTION_CUES) {
    let score = 0;
    for (const kw of sec.strong) {
      if (f.includes(kw)) score += 3;
    }
    for (const kw of sec.weak) {
      if (f.includes(kw)) score += 1;
    }
    // Ưu tiên nếu nhãn nằm ở đầu mệnh đề
    if (sec.strong.some((kw) => f.startsWith(kw.trim()))) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestKey = sec.key;
    }
  }

  return bestScore > 0 ? bestKey : null;
}

function stripLeadingLabel(text) {
  return String(text ?? '').replace(LEADING_LABEL_RE, '').trim();
}

function extractInlineVitals(transcript) {
  const f = fold(transcript);
  const found = [];
  const bp = f.match(/huyet ap\s*[:=]?\s*(\d{2,3}\s*[/tr]\s*\d{2,3})/);
  if (bp) found.push(`Huyết áp ${bp[1].replace(/\s+/g, '')} mmHg`);
  const hr = f.match(/(?:nhip tim|mach)\s*[:=]?\s*(\d{2,3})\s*(?:lan\/phut|l\/p|bpm)?/);
  if (hr) found.push(`Mạch ${hr[1]} lần/phút`);
  const temp = f.match(/nhiet do\s*[:=]?\s*(\d{2}(?:[.,]\d)?)\s*(?:do|°c|c)?/);
  if (temp) found.push(`Nhiệt độ ${temp[1].replace(',', '.')}°C`);
  const spo2 = f.match(/spo?2\s*[:=]?\s*(\d{2,3})\s*%?/);
  if (spo2) found.push(`SpO2 ${spo2[1]}%`);
  const resp = f.match(/nhip tho\s*[:=]?\s*(\d{1,2})\s*(?:lan\/phut|l\/p)?/);
  if (resp) found.push(`Nhịp thở ${resp[1]} lần/phút`);
  return found;
}

function formatSentenceList(items) {
  const seen = new Set();
  const unique = [];
  for (const raw of items) {
    const t = stripLeadingLabel(raw).replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const key = fold(t);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(t.replace(/[.]+$/, ''));
  }
  return unique.length ? unique.join(', ').replace(/,\s*,/g, ',') + '.' : '';
}

function buildWarnings(transcript, fields, patientContext = {}) {
  const warnings = ['Lưu ý kiểm tra lại thông tin trước khi ký bệnh án.'];
  const f = fold(transcript + ' ' + (fields.symptoms || '') + ' ' + (fields.advice || ''));

  const allergies = patientContext?.allergies;
  if (allergies && String(allergies).trim()) {
    warnings.push(`Bệnh nhân có tiền sử dị ứng (${cleanText(allergies, 200)}): cần đối chiếu kỹ trước khi kê đơn.`);
  }

  const chronic = patientContext?.chronic_conditions;
  if (chronic && String(chronic).trim()) {
    warnings.push(`Bệnh nhân có bệnh nền (${cleanText(chronic, 200)}): cân nhắc tương tác thuốc và điều chỉnh xử trí.`);
  }

  const age = Number(patientContext?.age);
  if (Number.isFinite(age) && age > 0) {
    if (age < 18) warnings.push(`Bệnh nhân dưới 18 tuổi (${age} tuổi): kiểm tra liều thuốc theo cân nặng.`);
    else if (age >= 65) warnings.push(`Bệnh nhân cao tuổi (${age} tuổi): lưu ý liều dùng và chức năng gan/thận.`);
  }

  if (MED_MENTION_RE.test(f)) {
    warnings.push('Có đề cập dùng thuốc: không tự động suy diễn liều lượng, bác sĩ cần xác nhận tên thuốc, liều và số ngày dùng.');
  }

  const flags = RED_FLAG_PATTERNS.filter((p) => p.re.test(f)).map((p) => p.label);
  if (flags.length) {
    warnings.push(`Phát hiện dấu hiệu cần theo dõi sát: ${flags.join(', ')}.`);
  }

  return Array.from(new Set(warnings));
}

function buildSummary(fields, patientContext = {}) {
  const parts = [];
  const prefix = [];
  if (patientContext?.gender) prefix.push(String(patientContext.gender).trim());
  if (patientContext?.age != null && String(patientContext.age).trim() !== '') prefix.push(`${patientContext.age} tuổi`);
  const who = prefix.length ? `Bệnh nhân (${prefix.join(', ')})` : 'Bệnh nhân';

  if (fields.symptoms) parts.push(`${who} ghi nhận: ${fields.symptoms.replace(/\.$/, '')}.`);
  else if (fields.history) parts.push(`${who} có bệnh sử: ${fields.history.replace(/\.$/, '')}.`);
  else parts.push(`${who} đã được ghi nhận nội dung trao đổi khám.`);

  if (fields.diagnosis_hint) {
    parts.push(`Gợi ý chẩn đoán: ${fields.diagnosis_hint.replace(/\.$/, '')}.`);
  } else if (fields.advice) {
    parts.push(`Lời dặn: ${fields.advice.replace(/\.$/, '')}.`);
  }
  return parts.slice(0, 2).join(' ').slice(0, 500);
}

function extractFallback(transcript, patientContext = {}, currentFields = {}) {
  const buckets = {
    symptoms: [],
    history: [],
    exam_notes: [],
    diagnosis_hint: [],
    advice: [],
  };

  const clauses = splitClauses(transcript);
  let lastKey = 'symptoms';
  for (const clause of clauses) {
    const key = classifyClause(clause);
    if (key) {
      buckets[key].push(clause);
      lastKey = key;
    } else if (lastKey && buckets[lastKey]) {
      buckets[lastKey].push(clause);
    } else {
      buckets.symptoms.push(clause);
    }
  }

  const inlineVitals = extractInlineVitals(transcript);
  if (inlineVitals.length && !buckets.exam_notes.length) {
    buckets.exam_notes.push(inlineVitals.join(', '));
  }

  const fields = {
    symptoms: formatSentenceList(buckets.symptoms) || cleanText(currentFields.symptoms, 2000),
    history: formatSentenceList(buckets.history) || cleanText(currentFields.history, 2000),
    exam_notes: formatSentenceList(buckets.exam_notes) || cleanText(currentFields.exam_notes, 2000),
    diagnosis_hint: formatSentenceList(buckets.diagnosis_hint) || cleanText(currentFields.diagnosis || currentFields.diagnosis_hint, 2000),
    advice: formatSentenceList(buckets.advice) || cleanText(currentFields.advice, 2000),
  };

  return {
    ok: true,
    mode: 'fallback',
    model: null,
    fields,
    summary: buildSummary(fields, patientContext),
    warnings: buildWarnings(transcript, fields, patientContext),
  };
}

function parseJsonObject(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function runAiExtract(providers, transcript, patientContext = {}, currentFields = {}) {
  const system = [
    'Bạn là thư ký y khoa tiếng Việt hỗ trợ bác sĩ ghi chép bệnh án ngoại trú.',
    'CHỈ trích xuất thông tin có trong lời nói của bác sĩ và ngữ cảnh cung cấp.',
    'TUYỆT ĐỐI KHÔNG tự bịa liều lượng thuốc, không tự kê đơn, không chẩn đoán khẳng định nếu bác sĩ chỉ nghi ngờ.',
    'Trả về DUY NHẤT một JSON object hợp lệ (không kèm giải thích ngoài JSON) theo cấu trúc:',
    '{',
    '  "fields": {',
    '    "symptoms": "...",',
    '    "history": "...",',
    '    "exam_notes": "...",',
    '    "diagnosis_hint": "...",',
    '    "advice": "..."',
    '  },',
    '  "summary": "Tóm tắt ngắn gọn 1-2 câu tiếng Việt",',
    '  "warnings": ["Cảnh báo an toàn nếu có"]',
    '}',
    'Nếu một trường không được đề cập và current_fields cũng trống, trả về chuỗi rỗng "".',
  ].join('\n');

  const safeContext = {
    age: patientContext?.age ?? null,
    gender: patientContext?.gender ?? null,
    allergies: patientContext?.allergies ? safeRedact(cleanText(patientContext.allergies, 300)) : null,
    chronic_conditions: patientContext?.chronic_conditions ? safeRedact(cleanText(patientContext.chronic_conditions, 300)) : null,
    vitals: patientContext?.vitals || null,
  };

  const userPayload = {
    transcript: safeRedact(transcript),
    patient_context: safeContext,
    current_fields: {
      symptoms: safeRedact(cleanText(currentFields?.symptoms, 1000)),
      history: safeRedact(cleanText(currentFields?.history, 1000)),
      exam_notes: safeRedact(cleanText(currentFields?.exam_notes, 1000)),
      diagnosis: safeRedact(cleanText(currentFields?.diagnosis, 1000)),
      advice: safeRedact(cleanText(currentFields?.advice, 1000)),
    },
  };

  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('AI timeout')), AI_TIMEOUT_MS);
  });

  try {
    const res = await Promise.race([
      providers.complete({
        system,
        messages: [{ role: 'user', content: JSON.stringify(userPayload) }],
        temperature: 0.1,
        maxTokens: 1000,
      }),
      timeoutPromise,
    ]);
    const parsed = parseJsonObject(res?.text);
    if (!parsed || !parsed.fields || typeof parsed.fields !== 'object') {
      throw new Error('AI returned invalid JSON');
    }

    const fields = {
      symptoms: cleanText(parsed.fields.symptoms || currentFields.symptoms, 2000),
      history: cleanText(parsed.fields.history || currentFields.history, 2000),
      exam_notes: cleanText(parsed.fields.exam_notes || currentFields.exam_notes, 2000),
      diagnosis_hint: cleanText(parsed.fields.diagnosis_hint || currentFields.diagnosis || currentFields.diagnosis_hint, 2000),
      advice: cleanText(parsed.fields.advice || currentFields.advice, 2000),
    };

    const aiWarnings = Array.isArray(parsed.warnings)
      ? parsed.warnings.map((w) => cleanText(w, 300)).filter(Boolean)
      : [];
    const warnings = Array.from(new Set([...buildWarnings(transcript, fields, patientContext), ...aiWarnings]));

    return {
      ok: true,
      mode: 'ai',
      model: res?.model ? String(res.model) : null,
      fields,
      summary: cleanText(parsed.summary, 500) || buildSummary(fields, patientContext),
      warnings,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function processVoiceScribe({ transcript, patient_context, current_fields, providers }) {
  const cleanTranscript = cleanText(transcript, MAX_TRANSCRIPT_LEN + 1);
  const ctxObj = patient_context && typeof patient_context === 'object' ? patient_context : {};
  const curObj = current_fields && typeof current_fields === 'object' ? current_fields : {};

  if (providers && typeof providers.live === 'function' && providers.live() && typeof providers.complete === 'function') {
    try {
      return await runAiExtract(providers, cleanTranscript, ctxObj, curObj);
    } catch {
      // Rơi về bộ tách quy tắc khi AI lỗi, quá hạn, hoặc trả về JSON không hợp lệ.
    }
  }
  return extractFallback(cleanTranscript, ctxObj, curObj);
}

function routes(r, ctx, h) {
  const { must } = h;

  r.post('/api/clinical/voice-scribe', ALLOWED_ROLES, async (q) => {
    const body = q.body || {};
    const rawTranscript = body.transcript;
    must(q, typeof rawTranscript === 'string', 'Trường transcript phải là chuỗi văn bản', 400);
    const trimmed = rawTranscript.trim();
    must(q, trimmed.length > 0, 'Vui lòng cung cấp nội dung ghi âm (transcript không được để trống)', 400);
    must(q, trimmed.length <= MAX_TRANSCRIPT_LEN, `Nội dung transcript vượt quá giới hạn ${MAX_TRANSCRIPT_LEN} ký tự`, 400);

    const providers = ctx.platform?.services?.ai?.providers || null;
    const result = await processVoiceScribe({
      transcript: trimmed,
      patient_context: body.patient_context,
      current_fields: body.current_fields,
      providers,
    });

    if (typeof q.audit === 'function') {
      q.audit('voice_scribe', 'clinical', null, {
        mode: result.mode,
        model: result.model,
        length: trimmed.length,
      });
    }

    return result;
  });
}

module.exports = {
  routes,
  processVoiceScribe,
  extractFallback,
  MAX_TRANSCRIPT_LEN,
  ALLOWED_ROLES,
};
