# Pháp lý áp dụng cho phần mềm quản lý phòng khám

Cập nhật: 2026-12-19. Soạn bởi agent pháp chế, **chưa qua luật sư/kế toán xác nhận**. Ký hiệu độ tin cậy: [V] đã đối chiếu nguồn (thứ cấp, có trích dẫn văn bản) trong lần cập nhật này; [C] cần đối chiếu toàn văn trước khi dùng thật (số điều ghi theo hiểu biết, có thể lệch). Tra cứu chính thống: https://vbpl.vn, https://thuvienphapluat.vn, https://chinhphu.vn, https://moh.gov.vn, https://baohiemxahoi.gov.vn, https://gdt.gov.vn. Các tham số số học nằm ở `config/legal-params.json` (mục `sources`).

## 1. Danh mục văn bản

| Lĩnh vực | Số hiệu | Tên | Hiệu lực / tình trạng | Link |
|---|---|---|---|---|
| Khám chữa bệnh | 15/2023/QH15 | Luật Khám bệnh, chữa bệnh 2023 | từ 01/01/2024 [C] | https://thuvienphapluat.vn/van-ban/The-thao-Y-te/Luat-Kham-benh-chua-benh-2023-492840.aspx |
| | 96/2023/NĐ-CP | NĐ quy định chi tiết một số điều Luật KBCB | từ 01/01/2024 [C] | https://vbpl.vn |
| | 32/2023/TT-BYT | TT hướng dẫn Luật KBCB (cơ sở KBCB, hồ sơ, hành nghề) | từ 01/01/2024 [C] | https://moh.gov.vn |
| Bệnh án điện tử | 46/2018/TT-BYT | TT quy định hồ sơ bệnh án điện tử | còn hiệu lực đến khi có văn bản thay thế theo Luật KBCB 2023 [C] kiểm tra | https://vbpl.vn |
| Đơn thuốc | 52/2017/TT-BYT, sửa đổi bởi 04/2022/TT-BYT | Đơn thuốc và kê đơn thuốc hóa dược, sinh phẩm ngoại trú; đơn thuốc điện tử (bắt buộc từ 01/01/2025 theo lộ trình) | [C] kiểm tra văn bản thay thế sau Luật Dược 2024 | https://english.luatvietnam.vn/legal-updates/e-prescriptions-are-required-for-all-hospitals-from-june-30-2023-892-90609-article.html |
| Dược | 44/2024/QH15 | Luật Dược 2024 | từ 01/07/2025 [C] | https://vbpl.vn |
| | 163/2025/NĐ-CP | NĐ hướng dẫn Luật Dược 2024 | ban hành 2025 [C] | https://static3.luatvietnam.vn/uploaded/vietlawfile/2025/10/01/nghi_dinh_163_2025_nd_cp_pdf_124743.pdf |
| Thuốc kiểm soát đặc biệt | 20/2017/TT-BYT (sửa bởi 04/2022/TT-BYT) | Quy định thuốc gây nghiện, hướng thần, tiền chất | [C] kiểm tra còn hiệu lực/văn bản thay thế | https://vbpl.vn |
| BHYT | 25/2008/QH12 sửa đổi bởi 51/2024/QH15 | Luật Bảo hiểm y tế | Luật 51 từ 01/07/2025 [V] | https://luatvietnam.vn/legal-updates/law-on-health-insurance-revised-to-provide-more-benefits-for-patients-892-100868-article.html |
| Dữ liệu BHYT | QĐ 130/QĐ-BYT (sửa bởi QĐ 4750/QĐ-BYT) và QĐ 3176/QĐ-BYT | Chuẩn dữ liệu XML 1-5 và XML 7-15 gửi giám định BHYT | [C] kiểm tra bản mới nhất trên moh.gov.vn / baohiemxahoi.gov.vn | https://baohiemxahoi.gov.vn |
| Hóa đơn điện tử | 254/2026/NĐ-CP; TT 91/2026/TT-BTC | NĐ về hóa đơn, chứng từ điện tử (thay NĐ 123/2020 và NĐ 70/2025) | từ 01/07/2026 [V] | https://www.crowe.com/vn/news/key-invoice-changes-under-decree-no-254-2026 |
| Quản lý thuế | 108/2025/QH15 | Luật Quản lý thuế (căn cứ NĐ 254) | [C] | https://gdt.gov.vn |
| Thuế GTGT | 48/2024/QH15 (sửa bởi 90/2025/QH15); NĐ 181/2025/NĐ-CP (sửa bởi NĐ 144/2026/NĐ-CP) | Luật Thuế GTGT | từ 01/07/2025; NĐ 144 từ 20/06/2026 [V] về hiệu lực, [C] về nội dung y tế | https://www.lookuptax.com/tax-changes/vietnam/vat-law-48-2024 |
| Thuế TNCN | 109/2025/QH15; NĐ 253/2026/NĐ-CP; TT 87/2026/TT-BTC; NQ 110/2025/UBTVQH15 | Luật Thuế TNCN 2025 | Luật từ 01/07/2026; thu nhập tiền lương cư trú áp dụng từ kỳ tính thuế 2026 [V] | https://vietnamlawmagazine.vn/vietnams-new-personal-income-tax-regime-what-foreign-workers-and-investors-need-to-know-80001.html |
| Kế toán | 88/2015/QH13 | Luật Kế toán (kiểm tra có luật mới thay thế chưa) | [C] | https://vbpl.vn |
| Lao động | 45/2019/QH14; NĐ 145/2020/NĐ-CP | Bộ luật Lao động 2019 và hướng dẫn | từ 01/01/2021 [C] | https://thuvienphapluat.vn/van-ban/Lao-dong-Tien-luong/Bo-Luat-lao-dong-2019-333670.aspx |
| Xử phạt lao động | 283/2026/NĐ-CP | Thay NĐ 12/2022 (lao động, BHXH) | từ 10/09/2026 [C] (nguồn: bài đăng thứ cấp, cần kiểm chứng) | https://vbpl.vn |
| Lương tối thiểu | 293/2025/NĐ-CP | Lương tối thiểu vùng | từ 01/01/2026 [V] | https://ayp-group.com/resources/payroll-guide/vietnam |
| Lương cơ sở | 161/2026/NĐ-CP; TT 13/2026/TT-BNV | Mức lương cơ sở 2.530.000 | từ 01/07/2026 [V] | https://www.roedl.com/en/insights/vietnam-increase-statutory-base-salary/ |
| BHXH | 41/2024/QH15 | Luật Bảo hiểm xã hội 2024 | từ 01/07/2025 [V] | https://vietanlaw.com/the-lastest-vietnam-law-on-social-insurance/ |
| Việc làm / BHTN | 74/2025/QH15 | Luật Việc làm 2025 | từ 01/01/2026 [C] | https://vbpl.vn |
| Công đoàn | Luật Công đoàn 2024 | Kinh phí công đoàn 2% | [C] | https://vbpl.vn |
| Dữ liệu cá nhân | 91/2025/QH15; 356/2025/NĐ-CP | Luật Bảo vệ dữ liệu cá nhân; NĐ hướng dẫn (thay NĐ 13/2023) | từ 01/01/2026 [V] | https://www.dlapiperdataprotection.com/?c=VN&t=breach-notification |
| An ninh mạng | 24/2018/QH14 (và luật An ninh mạng mới nếu đã ban hành, số hiệu chưa xác minh) | Luật An ninh mạng | [C] kiểm tra luật nào còn hiệu lực tại 12/2026 | https://vbpl.vn |
| Chữ ký số | Luật Giao dịch điện tử 20/2023/QH15; nghị định về chữ ký số (số hiệu chưa xác minh) | Giao dịch điện tử, chữ ký điện tử, chữ ký số | [C] kiểm tra số hiệu | https://vbpl.vn |
| Quảng cáo | Luật Quảng cáo 16/2012/QH13 (và văn bản sửa đổi, chưa xác minh); NĐ 181/2013/NĐ-CP; Luật KBCB 2023 (Đ quảng cáo dịch vụ) | Quảng cáo dịch vụ khám chữa bệnh phải có xác nhận nội dung | [C] số hiệu sửa đổi cần kiểm tra | https://vbpl.vn |
| Quảng cáo tin nhắn | 91/2020/NĐ-CP | Chống tin nhắn rác, thư rác, cuộc gọi rác | [V] (nêu trong DLA Piper) | https://www.dlapiperdataprotection.com/?c=VN&t=breach-notification |

Lưu ý: nhiều văn bản trên có thể đã được sửa/thay thế. Quy ước: nếu mục [C] chưa đối chiếu, phần mềm vẫn đọc tham số từ `legal-params.json` để kế toán/pháp chế chỉnh không cần sửa mã.

## 2. Checklist theo module

Cột "Căn cứ": điều khoản nêu theo hiểu biết, [C] = cần đối chiếu số điều.

### reception (tiếp đón)
| Yêu cầu | Căn cứ | Phần mềm phải |
|---|---|---|
| Thu thập dữ liệu cá nhân và dữ liệu sức khỏe (nhạy cảm) có đồng ý rõ ràng, nêu mục đích | Luật BVDLCN 91/2025/QH15; NĐ 356/2025 | Màn hình đồng ý có phiên bản (`consent_version`), lưu thời điểm, người ghi nhận; không đồng ý thì không xử lý ngoài trường hợp cấp cứu/luật định |
| Định danh người bệnh, tối thiểu hóa dữ liệu | Luật BVDLCN (nguyên tắc tối thiểu hóa) | Chỉ thu trường cần thiết; mã hóa CCCD/điện thoại (`core/crypto.js`); hiển thị che (`mask`) |
| Kiểm tra thẻ BHYT, đúng tuyến, đăng ký ban đầu | Luật BHYT sửa đổi 51/2024 | Lưu số thẻ, mức hưởng, nơi đăng ký; cảnh báo hết hạn/sai tuyến; hỗ trợ tra cứu qua adapter cổng BHYT (mock) |
| Không xóa cứng lượt khám | Luật KBCB 2023 (hồ sơ) [C] | Chỉ trạng thái `cancelled` kèm lý do + audit |
| Ghi nhật ký truy cập hồ sơ | Luật BVDLCN; ATTT | `q.audit` mọi đọc/ghi |

### clinical (khám bệnh)
| Yêu cầu | Căn cứ | Phần mềm phải |
|---|---|---|
| Chỉ người hành nghề có giấy phép được khám/kê đơn | Luật KBCB 2023 (hành nghề) | Lưu số chứng chỉ/giấy phép hành nghề của bác sĩ; chặn kê đơn nếu thiếu/hết hạn |
| Hồ sơ bệnh án đầy đủ (hành chính, bệnh sử, chẩn đoán ICD-10, điều trị), không sửa mất dấu | Luật KBCB 2023; TT 46/2018 [C] | Trường bắt buộc; lịch sử sửa (người, thời điểm, giá trị cũ); khóa sau khi hoàn tất |
| Lưu trữ bệnh án ngoại trú tối thiểu 10 năm (`records_retention_years`) | Luật KBCB 2023 / hướng dẫn [C] | Không cho xóa trong thời hạn; báo cáo hồ sơ hết hạn lưu để duyệt hủy |
| Kê đơn ngoại trú: ghi đủ thông tin người bệnh, chẩn đoán, tên thuốc (hoạt chất), liều, đường dùng, số ngày; tối đa 30 ngày thường, 10 ngày thuốc gây nghiện giai đoạn cấp, 90 ngày bệnh mạn tính (đọc từ `prescription`) | TT 52/2017 sửa bởi TT 04/2022 [C] | Kiểm tra số ngày; cảnh báo tương tác/dị ứng; không kê quá giới hạn |
| Đơn thuốc điện tử, liên thông Đơn thuốc quốc gia | TT 04/2022 [C] | Xuất đơn có mã; adapter `mock` gửi dữ liệu; cần đăng ký tài khoản/cổng thật |
| Quyền người bệnh: cung cấp bản sao/tóm tắt bệnh án khi yêu cầu | Luật KBCB 2023 (quyền người bệnh) | Chức năng in/xuất có ghi nhật ký người nhận |
| Cấp cứu/giữ bí mật thông tin | Luật KBCB 2023; Luật BVDLCN | Phân quyền theo vai trò; chỉ bác sĩ điều trị xem hồ sơ chi tiết; ghi audit mỗi lần xem |
| Chỉ định dịch vụ BHYT đúng danh mục | Luật BHYT; danh mục kỹ thuật BYT | Mã dịch vụ khớp danh mục kỹ thuật |

### pharmacy (nhà thuốc/kho)
| Yêu cầu | Căn cứ | Phần mềm phải |
|---|---|---|
| Quản lý số lô, hạn dùng, nhập-xuất-tồn; không bán thuốc quá hạn | Luật Dược 44/2024; NĐ 163/2025 [C] | Theo dõi lô/hạn, FEFO, chặn xuất quá hạn, cảnh báo cận hạn |
| Thuốc kê đơn chỉ bán/cấp theo đơn hợp lệ | Luật Dược 2024 [C] | Cấp thuốc phải gắn đơn; kiểm đơn còn hạn |
| Thuốc gây nghiện/hướng thần/tiền chất: sổ theo dõi riêng, đơn riêng, lưu đơn ≥2 năm, báo cáo định kỳ | TT 20/2017 sửa bởi TT 04/2022; Luật Dược [C] | Cờ `controlled`; sổ xuất nhập riêng; xác nhận 2 người (dược sĩ + bác sĩ); xuất báo cáo; khóa xóa |
| Người chịu trách nhiệm chuyên môn là dược sĩ có chứng chỉ hành nghề | Luật Dược 2024 [C] | Lưu chứng chỉ; chỉ dược sĩ duyệt cấp thuốc kiểm soát đặc biệt |
| Kiểm kê, ghi nhận hủy thuốc | Luật Dược [C] | Phiếu hủy có lý do, người duyệt, audit |
| Giá và hóa đơn thuốc: GTGT 5% (đọc `vat.drugs`) | Luật GTGT 48/2024 [C] | Tách thuế suất theo mặt hàng |

### finance (thu chi, BHYT, hóa đơn)
| Yêu cầu | Căn cứ | Phần mềm phải |
|---|---|---|
| Dịch vụ KCB không chịu thuế GTGT; thuốc 5% (`vat`) | Luật GTGT 48/2024 Đ5, Đ9 [C] | Thuế suất theo dịch vụ/thuốc; dòng hóa đơn đúng loại thuế |
| Hóa đơn điện tử đúng quy định (có mã cơ quan thuế hoặc từ máy tính tiền khi doanh thu >1 tỷ/năm), nội dung, thời điểm lập | NĐ 254/2026, TT 91/2026 [V] | Adapter hóa đơn `mock`; cấu trúc dữ liệu đủ trường; hóa đơn đã phát hành không sửa, chỉ điều chỉnh/thay thế |
| Chứng từ kế toán lưu 10 năm; không sửa chứng từ đã chốt | Luật Kế toán 2015 Đ41 [C] | Khóa sổ; điều chỉnh bằng chứng từ mới; chặn xóa |
| Giám định BHYT: dữ liệu XML đúng chuẩn, gửi cổng giám định theo kỳ | QĐ 130/QĐ-BYT và sửa đổi; QĐ 3176/QĐ-BYT [C] | Xuất XML 1-5, 7-15 đúng cấu trúc; kiểm tra lỗi trước khi nộp; cần tài khoản/chữ ký số cơ sở |
| Cùng chi trả BHYT: 0%/5%/20% theo mức hưởng (`bhyt_copay`) | Luật BHYT Đ22 [C] | Tự tính phần BHYT và phần người bệnh theo mức hưởng |
| Hoàn/hủy thu tiền có lý do và người duyệt | Nguyên tắc kế toán | Chứng từ ngược, audit |
| Dữ liệu thanh toán, ví/POS qua cổng | Quy định thanh toán không dùng tiền mặt | Chỉ lưu mã giao dịch, không lưu số thẻ |

### hr (nhân sự, lương)
| Yêu cầu | Căn cứ | Phần mềm phải |
|---|---|---|
| Lương không thấp hơn lương tối thiểu vùng | NĐ 293/2025 [V] | Cảnh báo khi lương < mức vùng (theo địa bàn chi nhánh) |
| BHXH/BHYT/BHTN/KPCĐ: tỉ lệ & trần (`social_insurance`); đóng BHXH khi HĐ ≥1 tháng | Luật BHXH 41/2024; Luật Việc làm 2025 [V] | Tính từ `legal-params`; tách phần NLĐ/NSDLĐ; trần 50.600.000 từ 01/07/2026 |
| Thuế TNCN: giảm trừ 15,5tr/6,2tr; biểu 5 bậc cho kỳ 2026; khấu trừ 10% HĐ ngắn hạn, mỗi lần ≥5tr từ 01/07/2026 | Luật 109/2025; NĐ 253/2026 [V] | Dùng `brackets`/`brackets_history`; lưu người phụ thuộc đã đăng ký; chứng từ khấu trừ điện tử |
| Làm thêm giờ: 150%/200%/300%, đêm +30%; ≤40 giờ/tháng, ≤200 giờ/năm (300 giờ ngành đặc thù), ≤12 giờ/ngày gồm giờ thường | BLLĐ 2019 Đ98, Đ107; NĐ 145/2020 [C] | Chặn/cảnh báo vượt giới hạn; lưu sự đồng ý của NLĐ |
| Phép năm 12 ngày, +1 ngày/5 năm | BLLĐ 2019 Đ113 [C] | Tự tính quyền nghỉ phép theo thâm niên |
| Hợp đồng lao động bằng văn bản; thời hạn | BLLĐ 2019 Đ14-20 [C] | Lưu loại HĐ, ngày hiệu lực/hết hạn, nhắc ký lại |
| Không phạt tiền, cắt lương thay kỷ luật; quy chế thưởng công bố công khai | BLLĐ 2019 Đ127, Đ104 [C] | Không có khoản phạt trừ vào lương. Vi phạm (đi trễ...) chỉ giảm thưởng chuyên cần (thành phần `attendance_bonus`), tối đa bằng mức thưởng; không trừ lương theo ngày công, phụ cấp, tiền lương đóng BHXH (`modules/hr/calc.js`). Pháp chế cần xác nhận quy chế thưởng chuyên cần của từng phòng khám |
| Chứng chỉ hành nghề nhân viên y tế còn hạn | Luật KBCB 2023 | Nhắc hết hạn; chặn phân công nếu hết hạn |
| Bảo mật dữ liệu nhân sự | Luật BVDLCN | Phân quyền, mã hóa lương/CCCD |

### crm (chăm sóc khách hàng)
| Yêu cầu | Căn cứ | Phần mềm phải |
|---|---|---|
| Gửi tin nhắn/email/gọi quảng cáo cần đồng ý; có cách từ chối; không quá 3 tin/ngày; 7h-22h; nhãn "QC" | NĐ 91/2020; Luật BVDLCN [V] | Cờ đồng ý tiếp thị riêng với đồng ý điều trị; tự thêm nhãn "QC"; giờ gửi; nhận lệnh từ chối ngay; kiểm tra danh sách Do-Not-Call |
| Nhắc lịch hẹn/tái khám (không phải quảng cáo) | NĐ 91/2020 [C] | Phân loại tin: nhắc khám vs quảng cáo |
| Quảng cáo dịch vụ KCB phải được xác nhận nội dung, không cam kết kết quả/so sánh | Luật Quảng cáo; Luật KBCB 2023 [C] | Mẫu nội dung quảng cáo cần số xác nhận do cơ quan cấp; chặn từ cấm (khỏi 100%, tốt nhất...) |
| Không dùng dữ liệu sức khỏe để tiếp thị khi chưa đồng ý | Luật BVDLCN | Tách phân khúc, chặn trường nhạy cảm |
| Quyền chủ thể: truy cập, chỉnh sửa, rút đồng ý, xóa (nếu không vướng nghĩa vụ lưu bệnh án) | Luật BVDLCN | Biểu mẫu yêu cầu, hạn xử lý, nhật ký |

### admin (quản trị hệ thống)
| Yêu cầu | Căn cứ | Phần mềm phải |
|---|---|---|
| Biện pháp bảo mật: phân quyền tối thiểu, mã hóa dữ liệu nhạy cảm khi lưu/truyền, kiểm soát truy cập | Luật BVDLCN; NĐ 356/2025; Luật An ninh mạng [V] | RBAC, mã hóa cột, HTTPS, khóa tài khoản, mật khẩu băm |
| Nhật ký hệ thống, lưu ≥10 năm (`audit_log`, chính sách nội bộ) | ATTT, Luật KBCB (truy vết) | Nhật ký chỉ thêm, không sửa/xóa |
| Báo vi phạm dữ liệu cho cơ quan chuyên trách ≤72 giờ kể từ khi phát hiện, kèm nội dung theo quy định | Luật BVDLCN 91/2025; NĐ 356/2025 [V] | Chức năng ghi sự cố, đồng hồ đếm ngược 72 giờ, xuất mẫu báo cáo |
| Đánh giá tác động xử lý dữ liệu cá nhân, hồ sơ tác động, chỉ định bộ phận/nhân sự bảo vệ dữ liệu | Luật BVDLCN; NĐ 356/2025 [C] | Lưu hồ sơ đánh giá, người phụ trách, lịch đánh giá |
| Lưu dữ liệu và chuyển ra nước ngoài | Luật BVDLCN; Luật An ninh mạng [C] | Cờ lưu trữ cloud/nước ngoài, cảnh báo cần đánh giá trước khi chuyển; dữ liệu đám mây phải mã hóa lúc lưu và truyền |
| Sao lưu, khôi phục, bản ghi bệnh án điện tử toàn vẹn | TT 46/2018 [C] | Sao lưu mã hóa, thử khôi phục định kỳ, băm toàn vẹn |
| Chữ ký số/chữ ký điện tử cho bệnh án điện tử, đơn điện tử | Luật Giao dịch điện tử; NĐ về chữ ký số [C] | Giao diện ký (chữ ký số do nhà cung cấp chứng thực cấp); phần mềm lưu chứng thư, thời điểm ký, kiểm tra hiệu lực |
| Cập nhật `legal-params.json` có người duyệt và nhật ký thay đổi | Quản trị nội bộ | Chỉ vai trò admin sửa; audit |

## 3. Việc phần mềm KHÔNG tự làm được

1. Đăng ký/cấp giấy phép hoạt động cơ sở KBCB và phạm vi hoạt động với Sở Y tế; giấy phép hành nghề cá nhân.
2. Đăng ký ký hợp đồng KBCB BHYT với cơ quan BHXH; xin tài khoản/cấp quyền cổng giám định BHYT; kết nối cổng thật.
3. Đăng ký và kết nối Đơn thuốc quốc gia (cơ sở dữ liệu dược quốc gia); đăng ký mã cơ sở KBCB, mã bác sĩ.
4. Mua chứng thư chữ ký số (CA được cấp phép) và ký số thực tế bằng token/HSM của người có thẩm quyền.
5. Đăng ký sử dụng hóa đơn điện tử, nhận mã/kết nối với cơ quan thuế; nhà cung cấp hóa đơn; đăng ký thuế, kê khai và nộp thuế/BHXH.
6. Báo cáo vi phạm dữ liệu cá nhân lên cơ quan chuyên trách (phần mềm chỉ chuẩn bị mẫu); nộp hồ sơ đánh giá tác động/đăng ký nếu pháp luật yêu cầu.
7. Xin xác nhận nội dung quảng cáo dịch vụ KCB từ cơ quan có thẩm quyền; đăng ký nhãn/số điện thoại gửi tin (brandname SMS, Zalo OA) với nhà mạng.
8. Giấy phép buôn bán thuốc, chứng chỉ hành nghề dược; báo cáo thuốc gây nghiện/hướng thần với Sở Y tế.
9. Xác nhận pháp lý của luật sư/kế toán đối với các mục đánh dấu [C]; tuân thủ ngoài phạm vi phần mềm (bảo hiểm trách nhiệm nghề nghiệp, quản lý chất thải y tế, kiểm soát nhiễm khuẩn, an toàn bức xạ).
10. Triển khai kết nối thật với bên thứ ba (BHYT, hóa đơn, Zalo/SMS, thanh toán). Phần mềm hiện chỉ có adapter chế độ `mock`.
