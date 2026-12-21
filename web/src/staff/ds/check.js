// Logic thuần của "kiểm bằng quét" (không có React: kiểm thử bằng node, xem tests/m-ds.test.js).
//   readCode(text)                        -> { raw, code, gtin, expiry, batch, gs1 }   (mã GS1: code = GTIN-14; mã thường: code = chuỗi gõ/quét)
//   boxNotes(info, found, today)          -> { notes, expired, stockBatch }   kiểm hộp: hạn dùng, lô trong kho, lô khóa/hết hạn
//   matchLine(items, found, ticked)       -> dòng đơn khớp thuốc đã quét (ưu tiên dòng chưa kiểm), hoặc null
//   judge(info, found, line, today)       -> { ok, tone, notes, batch_no, batch_id, switchTo }   kết luận cho MỘT hộp trong đơn
// found = kết quả GET /api/m/ds/barcodes/:code ({ drug, batches: [{ id, batch_no, expiry_date, qty_on_hand, state }] }) hoặc null (mã chưa gán).
// tone: 'ok' | 'warn' | 'bad'. ok = được tích "đã kiểm" cho dòng đó. Gần hết hạn: báo đỏ nhưng vẫn tích được (máy chủ cho phép phát lô còn hạn).
import { parseGs1 } from '../../ui/scan/gs1.js';

export const NEAR_DAYS = 90;   // shortcut: cố định 90 ngày (một trong các mốc cận date 180/90/30 của kho), nâng cấp: đọc ph_config nếu cần theo phòng khám

export function readCode(text) {
  const raw = String(text ?? '').trim();
  const g = raw ? parseGs1(raw) : null;
  if (g?.gtin) return { raw, code: g.gtin, gtin: g.gtin, expiry: g.expiry || null, batch: g.batch || null, gs1: true };
  // GS1 chỉ có hạn/lô, không có GTIN: không tra được thuốc
  return { raw, code: raw.replace(/[\s\u001d]/g, ''), gtin: null, expiry: g?.expiry || null, batch: g?.batch || null, gs1: false };
}

export const daysBetween = (a, b) => Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 864e5);
const dmy = (s) => String(s || '').slice(0, 10).split('-').reverse().join('/');

export function boxNotes(info, found, today) {
  const notes = [];
  const stockBatch = info.batch && found ? (found.batches || []).find((b) => b.batch_no === info.batch) || null : null;
  const expiry = info.expiry || stockBatch?.expiry_date || null;
  let expired = false;
  if (expiry) {
    const left = daysBetween(today, expiry);
    if (left < 0) { expired = true; notes.push({ tone: 'bad', text: `Hộp đã hết hạn (${dmy(expiry)})` }); }
    else if (left <= NEAR_DAYS) notes.push({ tone: 'bad', text: `Gần hết hạn: ${dmy(expiry)} (còn ${left} ngày)`, near: true });
  }
  if (info.batch && found && !stockBatch) notes.push({ tone: 'bad', text: `Lô ${info.batch} không có trong tồn kho của chi nhánh`, lotUnknown: true });
  if (stockBatch?.state === 'locked') notes.push({ tone: 'bad', text: `Lô ${stockBatch.batch_no} đang bị khóa`, locked: true });
  if (stockBatch?.state === 'expired' && !expired) { expired = true; notes.push({ tone: 'bad', text: `Lô ${stockBatch.batch_no} đã hết hạn` }); }
  return { notes, expired, stockBatch, expiry };
}

export function matchLine(items, found, ticked = {}) {
  if (!found) return null;
  const same = (items || []).filter((i) => i.drug_id === found.drug.id && i.remaining > 0);
  return same.find((i) => !ticked[i.id]?.ok) || same[0] || null;
}

export function judge(info, found, line, today) {
  if (!found) return { ok: false, tone: 'bad', kind: 'unknown', notes: [{ tone: 'bad', text: 'Mã này chưa gán cho thuốc nào' }] };
  if (!line) return { ok: false, tone: 'bad', kind: 'wrong_drug', notes: [{ tone: 'bad', text: `Sai thuốc: ${found.drug.name} không có trong đơn này (hoặc đã phát đủ)` }] };
  const b = boxNotes(info, found, today);
  const notes = [...b.notes];
  let ok = !b.expired && !b.notes.some((n) => n.locked || n.lotUnknown), switchTo = null, kind = 'ok';
  const want = line.batches?.[0] || null;   // lô FEFO máy chủ sẽ xuất
  if (b.stockBatch && b.stockBatch.state === 'ok' && want && b.stockBatch.id !== want.id) {
    ok = false; kind = 'lot_mismatch'; switchTo = b.stockBatch;
    notes.push({ tone: 'bad', text: `Lô trên hộp (${b.stockBatch.batch_no}) khác lô gợi ý FEFO (${want.batch_no}, hạn ${dmy(want.expiry_date)})` });
  } else if (!info.batch && ok) {
    notes.push({ tone: 'warn', text: 'Mã trên hộp không có số lô: so lô bằng mắt với lô gợi ý' });
  }
  if (b.expired) kind = 'expired'; else if (kind === 'ok' && !ok) kind = 'lot';
  const tone = notes.some((n) => n.tone === 'bad') ? 'bad' : notes.length ? 'warn' : 'ok';
  return { ok, tone, kind, notes, batch_no: b.stockBatch?.batch_no ?? info.batch ?? null, batch_id: b.stockBatch?.id ?? null, switchTo };
}
