# DV — Trình xem DICOM (Đợt 3)

## 1. Đã làm gì

| Tệp | Nội dung |
|---|---|
| `web/src/ui/dicom/parse.js` | Bộ đọc DICOM thuần ESM (chạy được trong node:test): `readDicomHeader`, `decodeFrames`. |
| `web/src/ui/dicom/render.js` | Chuẩn hóa khung, áp WL/WW thành RGBA (`normalizeFrame`, `renderFrame`, `CT_PRESETS`). |
| `web/src/ui/dicom/loader.js` | Tải + giải tệp, hàng đợi 4 song song, bộ đệm LRU (192 MB). |
| `web/src/ui/dicom/DicomViewer.jsx`, `dicom.css` | Thành phần trình xem (thay bản tạm). |
| `web/src/pages/clinical/dicom.js`, `ImageViewer.jsx` | Trình xem có chú thích của CĐHA dùng bộ đọc mới (RLE, JPEG baseline, RGB, nhiều khung, đảo màu); giữ nguyên chú thích. |
| `tests/dicom-parse.test.js` | 14 kiểm thử. |
| `scripts/ui-flows/dicom.js` | Kịch bản giao diện (14 bước). |

## 2. Cách dùng DicomViewer

```jsx
import DicomViewer from '../ui/dicom/DicomViewer.jsx';   // đường dẫn tương đối tới web/src/ui/dicom/
<DicomViewer
  series={[{ key: 's1', label: 'CT ngực', modality: 'CT',
             files: [{ url: '/api/.../1', name: 'IM1', instance_no: 1, kind: 'dicom' }] }]}  // kind: 'dicom' | 'image'
  load={(url) => Promise<ArrayBuffer>}   // tùy chọn
  height={480} />
```

- `load` mặc định: `fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'clinic', 'X-Clinic': localStorage.clinic } })`. App bệnh nhân truyền `load` riêng gọi `/api/patient/...`. `load` có thể đổi mỗi lần dựng (component giữ qua ref).
- `files` được sắp theo `instance_no` khi tất cả có số. Tệp nhiều khung chiếm nhiều vị trí trong thanh trượt.
- `kind` bỏ trống: tự nhận DICOM theo chữ `DICM` ở byte 128, còn lại coi là ảnh thường (PNG/JPEG/WebP/GIF).
- Chỉ loạt đang xem được tải: ảnh hiện tại trước, rồi ±10 ảnh lân cận, tối đa 4 yêu cầu song song; bộ đệm giải mã giới hạn 192 MB (đẩy ảnh xa nhất ra trước).
- Không hiện tên/mã bệnh nhân. Trên ảnh chỉ có nhãn loạt do nơi gọi đặt (`label`; **đừng đưa tên bệnh nhân vào `label`**), modality, `Ảnh i/N`, WL/WW, độ phóng.

Thao tác: con lăn = đổi ảnh; Ctrl+con lăn = phóng; kéo (công cụ Cửa sổ) = WL dọc / WW ngang; công cụ Kéo, Phóng, Cuộn (vuốt dọc, mặc định trên cảm ứng), Đo (kéo trên ảnh, hiện mm nếu có PixelSpacing, không thì px); hai ngón = phóng/kéo; nhấp đúp = về khung nhìn gốc.
Phím (khi vùng ảnh có tiêu điểm): mũi tên/PageUp/PageDown đổi ảnh, Home/End, Shift+mũi tên chỉnh cửa sổ, `+`/`-` phóng, `I` đảo màu, `R` đặt lại, Cách = phát/dừng. Mẫu cửa sổ CT: phổi -600/1500, trung thất 40/400, xương 300/1500, não 40/80. Có thanh trượt WL/WW, thanh trượt ảnh, cine 2–25 ảnh/giây.

## 3. Định dạng hỗ trợ và giới hạn

Hỗ trợ: Implicit VR LE, Explicit VR LE, Explicit VR BE; SQ độ dài xác định/không xác định (lồng tối đa 16 cấp); 8/16 bit có/không dấu, BitsStored; Rescale slope/intercept; MONOCHROME1/2; RGB xen kẽ và planar, YBR_FULL; nhiều khung; RLE Lossless; JPEG baseline/extended (1.2.840.10008.1.2.4.50/51) giải bằng `createImageBitmap`.

Không hỗ trợ (báo tiếng Việt "Định dạng nén … chưa xem được trên trình duyệt, tải về mở bằng phần mềm DICOM"): JPEG lossless, JPEG-LS, JPEG 2000, HTJ2K, MPEG, Deflate; PALETTE COLOR; 32 bit; ảnh màu 16 bit; JPEG 12 bit (trình duyệt không giải được, báo lỗi). WL/WW không áp cho ảnh màu và JPEG (chỉ đảo màu).

An toàn bộ nhớ: mọi truy cập có kiểm biên; tối đa 200 000 phần tử/tệp; mỗi khung ≤ 256 MB, cả tệp ≤ 512 MB sau giải; kích thước ≤ 32768; tệp cụt/hỏng trả `{ ok: false, error }`, không ném lỗi. Có kiểm thử phá hỏng ngẫu nhiên 600 lượt.

Giới hạn khác: số đo chỉ lưu trong phiên xem; không đồng bộ vị trí giữa các loạt; chưa có MPR/3D; `shortcut` ghi trong đầu `parse.js`.

## 4. Kiểm thử

- `node --test --no-warnings tests/dicom-parse.test.js`: 14/14 đạt (explicit/implicit, 8/16 bit, có dấu, slope/intercept, MONOCHROME1, BitsStored, nhiều khung, RGB/planar/YBR, BE, SQ không xác định, RLE, JPEG/JPEG 2000, cụt/hỏng, phá ngẫu nhiên, Loader 4 song song + bộ đệm).
- Toàn bộ `tests\*.test.js`: 388 test, 387 đạt; 1 lỗi thoáng qua `integration: menu, giao diện, route không trùng` (đang có nhóm khác sửa menu/trang); chạy lại riêng đạt.
- Dựng giao diện vào `WEB_OUT` riêng đạt.
- `ui-check --flow scripts/ui-flows/dicom.js`: 0 LỖI. Phần (1) bác sĩ bacsi_kv1 tạo lượt khám, đính kèm 3 tệp DICOM qua API, mở ở `clin_imaging`: canvas có điểm ảnh khác nền, đổi WL/WW/đảo màu đổi ảnh, tệp 4 khung đổi khung được, chú thích còn hoạt động, tệp nén lạ báo lỗi. Phần (2) chưa trang nào dùng DicomViewer nên kịch bản tự dựng trang thử (vite vào thư mục tạm + máy chủ tĩnh cổng ngẫu nhiên) và thử loạt 8 ảnh: con lăn, phím, thanh trượt, mẫu CT, kéo WL, đảo màu, phóng, đo, cine, đổi loạt (MR, siêu âm 6 khung, PNG, tệp hỏng), 390 px (không tràn ngang, nút ≥ 44 px).
- `ui-check --pages clin_exam,clin_imaging --users bacsi_kv1 --require-react`: 0 lỗi.
- Ảnh chụp: `$KIROCREW_SCRATCH\w3-DV\flow\shots\` (`flow_dicom__viewer-ct.png`, `viewer-390.png`, `viewer-loi.png`, `cdha-dicom-16bit.png`, `cdha-dicom-wl.png`).

## 5. Hợp đồng với nhóm khác

Đã làm: `DicomViewer` đúng props mục 6.4 (thêm không prop nào). HA/HS chỉ cần import và truyền `series`, `load`.
Chưa thấy trang nào import (chỉ có chú thích trong `web/src/pages/imaging/common.js`), nên chỉ kiểm bằng trang thử.

## 6. Pháp lý

Không thêm tham số pháp lý. Trình xem chỉ hiển thị ảnh người dùng đã có quyền xem; không lưu gì ra máy ngoài bộ nhớ trình duyệt.

## 7. Đề xuất sửa phần chung

- `web/src/pages/clinical-exam/OrdersDocsFiles.jsx` (`AttachCard`) chỉ có liên kết "Tải về" cho tệp `.dcm`; nên thêm nút "Xem ảnh" dùng `ImageViewer` (tệp ngoài phạm vi DV, chưa sửa).

## 8. Việc còn lại / rủi ro

- Chưa thử trên Safari/Firefox; `createImageBitmap` JPEG và `matchMedia('(pointer: coarse)')` là các điểm phụ thuộc trình duyệt.
- JPEG lossless/2000 (thường gặp ở PACS thật) chưa xem được; nâng cấp khi có yêu cầu.
- Bộ nhớ tính theo dữ liệu đã giải; ảnh X-quang rất lớn (≥ 4000x4000 16 bit, ~32 MB/ảnh) giữ được ít ảnh trong bộ đệm.
