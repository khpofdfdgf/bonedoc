# Finance: hồ sơ BHYT (TC-14) và công nợ bảo hiểm tư nhân (TC-16)

Tệp: `modules/finance/claims.js`, giao diện `public/modules/fin_claims.js`, test `tests/finance-claims.test.js`. Mọi đường dẫn bắt đầu `/api/finance`. Vai trò `BOOK` (kế toán, quản lý); báo cáo thêm `owner` + tính năng `reports`. Phạm vi: danh sách/thao tác dùng `L.opScope/opHas`, báo cáo/tổng hợp dùng `L.reportScope` (khu vực liên kết phần `reports` thì thấy, thao tác vẫn không mở sang khu vực khác).

## TC-14 Lô hồ sơ BHYT
| API | Việc |
|---|---|
| `POST /claims/batches {from,to,branch_id?,facility_code?}` | Lập lô (mã `LH-BHYT-<năm>-<số>`) từ `H.bhytRecords`, chụp bất biến số liệu (`fin_claim_items.snapshot`). Hồ sơ lỗi (thiếu ICD, ICD sai định dạng, thiếu mã BHYT, thẻ lỗi…) không vào lô, trả kèm lý do. Hồ sơ đã nằm trong lô khác bị bỏ qua. |
| `GET /claims/batches`, `GET /claims/batches/:id` | Danh sách / chi tiết lô. |
| `PUT /claims/batches/:id {facility_code,note}` | Sửa mã cơ sở KCB khi lô còn nháp. |
| `POST /claims/batches/:id/validate` | Kiểm cấu trúc trên chính XML1/2/3 sẽ tải: thẻ bắt buộc, MA_LK mồ côi, tổng XML2+XML3 = T_TONGCHI, T_BHTT, mã cơ sở KCB 5 số, ICD, định dạng thẻ. Còn lỗi chặn thì lô vẫn là `draft` và `submit` trả 409. |
| `GET /claims/batches/:id/xml?file=xml1|xml2|xml3` | Tải XML (mô phỏng, có ghi audit). |
| `POST /claims/batches/:id/submit` | Gửi qua `H.bhytGateway.submit` (**mock**, không gọi mạng). |
| `POST /claims/batches/:id/result {items:[{item_id,approved,reject_reason}], approve_rest?}` | Ghi kết quả giám định một lần; xuất toán phải có lý do. Không xuất toán thì lô đóng ngay. |
| `POST /claims/items/:id/resolve {resolution,reason,approval_id?}` | `adjust` (điều chỉnh giảm thu, cần mã phê duyệt `adjust` do quản lý khác người nhập duyệt, dùng một lần; ghi `fin_claim_adjustments`), `patient` (khoản phải thu của người bệnh), `receivable` (phải thu BHXH để khiếu nại). Xử lý hết thì lô đóng. |
| `POST /claims/batches/:id/cancel` | Hủy lô chưa gửi để lập lại sau khi sửa dữ liệu. |
| `GET /claims/batches/:id/report[?format=csv]` | Đối chiếu đề nghị − duyệt − xuất toán, và cách xử lý. |
| `GET /claims/summary?from&to` | Tổng hợp theo kỳ (báo cáo, CSV). |

Số liệu lô/hồ sơ bất biến bằng trigger (tổng đề nghị, kỳ, mã, snapshot; kết quả chỉ ghi một lần; không xóa). Thay đổi sau khi chốt chỉ bằng bản ghi mới có lý do (`fin_claim_adjustments`, `fin_receivables`).

## Khoản phải thu `fin_receivables` (dùng chung)
`GET /receivables`, `POST /receivables/:id/settle {amount,fund:'bank'|'cash'}` (ghi sổ quỹ `thu_bao_hiem` / `thu_khac`; tiền mặt chỉ cho người bệnh và cần ca mở), `POST /receivables/:id/write-off {reason, approval_id}` (phê duyệt loại `waive`).

## TC-16 Bảo hiểm tư nhân
- `fin_ins_claims` tự sinh cho mỗi dòng `fin_third_party` có `payer_type='private'`: nạp lại dữ liệu cũ trong `migrate`, đồng bộ khi lập phiếu thu (bọc `H.saveThird`), và `POST /ins/claims/sync` (idempotent). GET chỉ đọc.
- Vòng đời: `POST /ins/claims/:id/submit` (đặt `due_date` = ngày gửi + `finance.insurer_payment_days`), `/approve {approved_amount?, reason?}` (duyệt thiếu phải có lý do), `/reject {reason}`, `/to-patient {reason}` (chỉ hồ sơ bị từ chối; tạo khoản phải thu người bệnh).
- `POST /ins/payments {insurer, amount, ref, allocations:[{claim_id,amount}]}`: tổng phân bổ phải bằng tổng lô (400), mỗi hồ sơ không nhận quá số đã duyệt còn lại (409), cùng hãng, hồ sơ đã duyệt; ghi sổ quỹ tiền gửi `thu_bao_hiem`; lô và phân bổ chỉ thêm. Trùng `ref` cùng hãng bị từ chối.
- `GET /ins/aging?as_of=&format=csv`: cột 0-30, 31-60, 61-90, >90 ngày. Tính từ ngày gửi hồ sơ, chưa gửi thì từ ngày tạo; nợ = số còn phải thu hiện tại (chưa duyệt = đề nghị, đã duyệt = duyệt − đã nhận). Kèm dòng khoản phải thu BHXH. `GET /ins/summary` (trạng thái theo hãng), `GET /ins/reminders[?days=]` (quá hạn / sắp đến hạn).

## Căn cứ và giả định
- Cấu trúc XML1/2/3 theo `xml.js` (mô phỏng QĐ 130/QĐ-BYT, 4750/QĐ-BYT, 3176/QĐ-BYT), chưa đối chiếu bản cập nhật mới nhất. Quy định giám định, thanh toán BHYT: Luật BHYT 2008 (sửa đổi 2014), NĐ 146/2018/NĐ-CP, TT 15/2025/TT-BYT. Chưa đối chiếu được văn bản gốc trong phiên này.
- **Cần đăng ký bên ngoài**: Cổng giám định BHYT của BHXH Việt Nam (tài khoản, chứng thư số) để gửi và nhận kết quả thật; cổng/API từng hãng bảo hiểm tư nhân. Hiện chỉ nhập kết quả bằng tay.
- Điều chỉnh giảm thu (`adjust`) chỉ ghi bản ghi điều chỉnh, chưa hạch toán sang sổ cái. Khoản phải thu người bệnh nằm ở `fin_receivables`, chưa gộp vào `GET /patients/:id/debt`. Duyệt một phần hồ sơ tư nhân: phần chênh lệch chưa có luồng riêng.
- Dữ liệu snapshot chứa thông tin thẻ/ICD ở dạng rõ như các bảng `fin_*` khác.

## Khóa pháp lý đề xuất
| Khóa | Mặc định | Căn cứ | Trạng thái |
|---|---|---|---|
| `finance.insurer_payment_days` | 30 | Thời hạn thanh toán theo hợp đồng với hãng bảo hiểm (chính sách nội bộ/hợp đồng) | policy |
