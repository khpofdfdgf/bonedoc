// Dữ liệu nạp sẵn cho module clinical: ICD-10 phổ biến ở phòng khám ngoại trú và tương tác thuốc thường gặp.
// LƯU Ý: đây là bộ rút gọn để chạy được ngay; cần nạp đầy đủ danh mục ICD-10 do Bộ Y tế ban hành
// và cơ sở dữ liệu tương tác thuốc có thẩm quyền (dược sĩ lâm sàng rà soát) trước khi dùng thật.

const ICD10 = `
A09|Tiêu chảy và viêm dạ dày ruột nghi do nhiễm khuẩn
A01.0|Thương hàn
A03.9|Lỵ trực khuẩn, không xác định
A15.9|Lao hô hấp, xác nhận về vi khuẩn học và mô học
A41.9|Nhiễm khuẩn huyết, không xác định
A90|Sốt dengue (sốt xuất huyết dengue cổ điển)
A91|Sốt xuất huyết dengue
A99|Sốt xuất huyết do virus khác
B00.9|Nhiễm herpes simplex, không xác định
B01.9|Thủy đậu không biến chứng
B02.9|Zona không biến chứng
B07|Mụn cóc do virus
B08.4|Bệnh tay chân miệng
B18.1|Viêm gan virus B mạn
B34.9|Nhiễm virus, không xác định
B35.4|Nấm thân (lang ben, hắc lào)
B36.0|Lang ben
B37.3|Nhiễm nấm Candida âm hộ - âm đạo
B86|Ghẻ
B82.9|Nhiễm ký sinh trùng đường ruột, không xác định
B80|Nhiễm giun kim
D50.9|Thiếu máu thiếu sắt, không xác định
D64.9|Thiếu máu, không xác định
E03.9|Suy giáp, không xác định
E04.9|Bướu giáp không độc, không xác định
E05.9|Nhiễm độc giáp, không xác định
E10.9|Đái tháo đường typ 1 không biến chứng
E11.9|Đái tháo đường typ 2 không biến chứng
E11.2|Đái tháo đường typ 2 có biến chứng thận
E11.4|Đái tháo đường typ 2 có biến chứng thần kinh
E14.9|Đái tháo đường không xác định, không biến chứng
E66.9|Béo phì, không xác định
E78.0|Tăng cholesterol máu thuần túy
E78.2|Rối loạn lipid máu hỗn hợp
E78.5|Rối loạn lipid máu, không xác định
E79.0|Tăng acid uric máu không có triệu chứng
E86|Mất nước
E55.9|Thiếu vitamin D, không xác định
F10.2|Hội chứng nghiện rượu
F32.9|Giai đoạn trầm cảm, không xác định
F41.1|Rối loạn lo âu lan tỏa
F41.9|Rối loạn lo âu, không xác định
F51.0|Mất ngủ không thực tổn
G43.9|Đau nửa đầu (migraine), không xác định
G44.2|Đau đầu căng thẳng
G47.0|Rối loạn khởi phát và duy trì giấc ngủ (mất ngủ)
G54.2|Tổn thương rễ thần kinh cổ
G56.0|Hội chứng ống cổ tay
H00.0|Chắp, lẹo mi mắt
H10.9|Viêm kết mạc, không xác định
H10.1|Viêm kết mạc dị ứng cấp
H52.1|Cận thị
H66.9|Viêm tai giữa, không xác định
H61.2|Ráy tai bít tắc
H81.9|Rối loạn chức năng tiền đình, không xác định
I10|Tăng huyết áp nguyên phát
I20.9|Đau thắt ngực, không xác định
I25.1|Bệnh tim do xơ vữa động mạch vành
I48|Rung nhĩ và cuồng nhĩ
I50.9|Suy tim, không xác định
I63.9|Nhồi máu não, không xác định
I83.9|Giãn tĩnh mạch chi dưới không loét hoặc viêm
I84.9|Trĩ, không biến chứng
J00|Viêm mũi họng cấp (cảm lạnh thông thường)
J01.9|Viêm xoang cấp, không xác định
J02.9|Viêm họng cấp, không xác định
J03.9|Viêm amidan cấp, không xác định
J04.0|Viêm thanh quản cấp
J06.9|Nhiễm trùng hô hấp trên cấp, không xác định
J10.1|Cúm do virus cúm khác được xác định, có biểu hiện hô hấp
J11.1|Cúm, virus không xác định, có biểu hiện hô hấp
J18.9|Viêm phổi, không xác định
J20.9|Viêm phế quản cấp, không xác định
J21.9|Viêm tiểu phế quản cấp, không xác định
J30.4|Viêm mũi dị ứng, không xác định
J31.0|Viêm mũi mạn
J32.9|Viêm xoang mạn, không xác định
J35.0|Viêm amidan mạn
J40|Viêm phế quản, không xác định cấp hay mạn
J42|Viêm phế quản mạn không xác định
J44.9|Bệnh phổi tắc nghẽn mạn tính, không xác định
J45.9|Hen phế quản, không xác định
K02.9|Sâu răng, không xác định
K04.0|Viêm tủy răng
K05.1|Viêm lợi mạn
K08.1|Mất răng do tai nạn, nhổ răng hoặc bệnh nha chu
K21.9|Trào ngược dạ dày - thực quản không viêm thực quản
K25.9|Loét dạ dày, không xác định cấp hay mạn
K26.9|Loét tá tràng, không xác định cấp hay mạn
K29.7|Viêm dạ dày, không xác định
K30|Khó tiêu chức năng
K52.9|Viêm dạ dày - ruột và viêm đại tràng không nhiễm khuẩn, không xác định
K58.9|Hội chứng ruột kích thích không tiêu chảy
K59.0|Táo bón
K76.0|Gan nhiễm mỡ, không phân loại nơi khác
K80.2|Sỏi túi mật không viêm túi mật
K92.2|Xuất huyết tiêu hóa, không xác định
L01.0|Chốc lở
L02.9|Áp xe da, nhọt, nhọt cụm, không xác định
L03.9|Viêm mô tế bào, không xác định
L20.9|Viêm da cơ địa, không xác định
L23.9|Viêm da tiếp xúc dị ứng, không rõ nguyên nhân
L30.9|Viêm da, không xác định
L40.9|Vảy nến, không xác định
L50.9|Mày đay, không xác định
L70.0|Mụn trứng cá thông thường
L81.9|Rối loạn sắc tố da, không xác định
M10.9|Gút, không xác định
M15.9|Hư khớp đa khớp, không xác định
M17.9|Hư khớp gối, không xác định
M19.9|Hư khớp, không xác định
M25.5|Đau khớp
M47.9|Thoái hóa đốt sống, không xác định
M51.2|Thoát vị đĩa đệm cột sống thắt lưng khác
M54.2|Đau cổ
M54.5|Đau thắt lưng
M54.4|Đau thắt lưng kèm đau thần kinh tọa
M62.8|Rối loạn cơ khác (co cứng cơ)
M75.0|Viêm dính bao khớp vai
M77.1|Viêm lồi cầu ngoài xương cánh tay (khuỷu tay tennis)
M79.1|Đau cơ
M81.9|Loãng xương, không xác định
N10|Viêm thận - bể thận cấp
N18.9|Bệnh thận mạn, không xác định
N20.0|Sỏi thận
N30.0|Viêm bàng quang cấp
N39.0|Nhiễm khuẩn đường tiết niệu, vị trí không xác định
N40|Phì đại tiền liệt tuyến
N76.0|Viêm âm đạo cấp
N76.1|Viêm âm đạo bán cấp và mạn
N92.6|Kinh nguyệt không đều, không xác định
N94.6|Đau bụng kinh, không xác định
N95.1|Mãn kinh và rối loạn thời kỳ mãn kinh
O80|Sinh đẻ một thai tự nhiên
O99.9|Bệnh của mẹ, không xác định, trong thai kỳ
Z34.9|Giám sát thai kỳ bình thường, không xác định
R05|Ho
R06.0|Khó thở
R07.4|Đau ngực, không xác định
R10.4|Đau bụng khác và không xác định
R11|Buồn nôn và nôn
R19.7|Tiêu chảy, không xác định
R42|Chóng mặt và rối loạn thăng bằng
R50.9|Sốt, không xác định
R51|Đau đầu
R53|Mệt mỏi và uể oải
R55|Ngất và truỵ mạch
R21|Phát ban và nổi ban khác
R63.0|Chán ăn
S61.9|Vết thương hở cổ tay và bàn tay
S93.4|Bong gân và căng dãn cổ chân
S83.6|Bong gân và căng dãn khớp gối
S39.0|Chấn thương cơ và gân vùng bụng, thắt lưng, chậu
T14.1|Vết thương hở, vị trí không xác định
T78.4|Dị ứng, không xác định
T63.4|Nhiễm độc do vết côn trùng cắn
W57|Bị côn trùng không độc cắn hoặc đốt
Z00.0|Khám sức khỏe tổng quát
Z00.1|Khám sức khỏe định kỳ trẻ em
Z01.0|Khám mắt và thị lực
Z23|Cần tiêm chủng phòng một bệnh đơn độc
Z27.9|Cần tiêm chủng phòng nhiều bệnh phối hợp
Z71.3|Tư vấn và theo dõi chế độ ăn
Z76.0|Kê đơn thuốc nhắc lại
`.trim().split('\n').map(l => { const [code, name] = l.split('|'); return { code: code.trim(), name: name.trim() }; });

// [hoạt chất A, hoạt chất B, mức, ghi chú]  mức: contraindicated | severe | moderate | mild
const INTERACTIONS = [
  ['simvastatin', 'clarithromycin', 'contraindicated', 'Tăng nồng độ simvastatin, nguy cơ tiêu cơ vân'],
  ['sildenafil', 'isosorbide', 'contraindicated', 'Hạ huyết áp nặng khi phối hợp nitrat'],
  ['sildenafil', 'nitroglycerin', 'contraindicated', 'Hạ huyết áp nặng khi phối hợp nitrat'],
  ['tadalafil', 'isosorbide', 'contraindicated', 'Hạ huyết áp nặng khi phối hợp nitrat'],
  ['methotrexate', 'trimethoprim', 'contraindicated', 'Ức chế tủy xương nặng'],
  ['linezolid', 'fluoxetine', 'contraindicated', 'Nguy cơ hội chứng serotonin'],
  ['warfarin', 'aspirin', 'severe', 'Tăng nguy cơ chảy máu'],
  ['warfarin', 'ibuprofen', 'severe', 'Tăng nguy cơ chảy máu, loét tiêu hóa'],
  ['warfarin', 'diclofenac', 'severe', 'Tăng nguy cơ chảy máu, loét tiêu hóa'],
  ['warfarin', 'metronidazole', 'severe', 'Tăng INR, nguy cơ chảy máu'],
  ['warfarin', 'ciprofloxacin', 'moderate', 'Có thể tăng INR'],
  ['warfarin', 'paracetamol', 'mild', 'Dùng liều cao kéo dài có thể tăng INR'],
  ['atorvastatin', 'clarithromycin', 'severe', 'Tăng nồng độ statin, nguy cơ tiêu cơ vân'],
  ['simvastatin', 'erythromycin', 'severe', 'Tăng nồng độ simvastatin, nguy cơ tiêu cơ vân'],
  ['simvastatin', 'amlodipine', 'moderate', 'Giới hạn liều simvastatin 20 mg/ngày'],
  ['enalapril', 'spironolactone', 'severe', 'Nguy cơ tăng kali máu'],
  ['perindopril', 'spironolactone', 'severe', 'Nguy cơ tăng kali máu'],
  ['losartan', 'spironolactone', 'severe', 'Nguy cơ tăng kali máu'],
  ['enalapril', 'ibuprofen', 'moderate', 'Giảm tác dụng hạ áp, nguy cơ tổn thương thận'],
  ['digoxin', 'amiodarone', 'severe', 'Tăng nồng độ digoxin, nguy cơ ngộ độc'],
  ['digoxin', 'furosemide', 'moderate', 'Hạ kali máu làm tăng độc tính digoxin'],
  ['methotrexate', 'ibuprofen', 'severe', 'Giảm thải methotrexate, tăng độc tính'],
  ['clopidogrel', 'omeprazole', 'moderate', 'Giảm hiệu quả chống kết tập tiểu cầu của clopidogrel'],
  ['tramadol', 'fluoxetine', 'severe', 'Nguy cơ hội chứng serotonin và co giật'],
  ['tramadol', 'sertraline', 'severe', 'Nguy cơ hội chứng serotonin và co giật'],
  ['ciprofloxacin', 'theophylline', 'severe', 'Tăng nồng độ theophylline, nguy cơ co giật'],
  ['ciprofloxacin', 'aluminium', 'moderate', 'Antacid làm giảm hấp thu ciprofloxacin, uống cách 2 giờ'],
  ['levothyroxine', 'calcium', 'moderate', 'Calci làm giảm hấp thu levothyroxine, uống cách 4 giờ'],
  ['diazepam', 'morphine', 'severe', 'Ức chế hô hấp và thần kinh trung ương'],
  ['diazepam', 'codeine', 'severe', 'Ức chế hô hấp và thần kinh trung ương'],
  ['ibuprofen', 'aspirin', 'moderate', 'Tăng nguy cơ loét tiêu hóa; ibuprofen cản trở tác dụng chống kết tập của aspirin'],
  ['ibuprofen', 'diclofenac', 'moderate', 'Phối hợp hai thuốc kháng viêm không steroid, tăng tác dụng phụ'],
  ['glibenclamide', 'fluconazole', 'severe', 'Tăng nguy cơ hạ đường huyết nặng'],
  ['metformin', 'furosemide', 'mild', 'Có thể thay đổi nồng độ metformin'],
  ['prednisolone', 'ibuprofen', 'moderate', 'Tăng nguy cơ loét và xuất huyết tiêu hóa'],
];

module.exports = { ICD10, INTERACTIONS };
