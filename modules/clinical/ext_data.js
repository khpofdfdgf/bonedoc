// Dữ liệu nạp sẵn cho các tính năng mở rộng của module clinical (mẫu bệnh án, khám theo hệ cơ quan, gợi ý triệu chứng,
// liều tối đa, khoảng tham chiếu xét nghiệm, câu dặn dò).
// LƯU Ý: đây là bộ rút gọn để chạy được ngay. Liều tối đa, khoảng tham chiếu, mục tiêu điều trị và nội dung mẫu
// CẦN dược sĩ lâm sàng / bác sĩ chuyên khoa / trưởng khoa xét nghiệm của cơ sở rà soát trước khi dùng thật.

// Khám lâm sàng theo hệ cơ quan: nội dung "bình thường" điền sẵn.
const EXAM_SYSTEMS = [
  { key: 'general', name: 'Toàn trạng', normal: 'Tỉnh, tiếp xúc tốt, thể trạng trung bình, không phù, không hạch ngoại vi sờ thấy.' },
  { key: 'skin', name: 'Da, niêm mạc', normal: 'Da niêm mạc hồng, không phát ban, không xuất huyết dưới da.' },
  { key: 'cardio', name: 'Tim mạch', normal: 'Tim đều, T1 T2 rõ, không nghe tiếng thổi. Mạch ngoại vi bắt rõ.' },
  { key: 'resp', name: 'Hô hấp', normal: 'Lồng ngực cân đối, thở đều, phổi thông khí rõ, không ran.' },
  { key: 'gi', name: 'Tiêu hóa', normal: 'Bụng mềm, không chướng, không điểm đau khu trú, gan lách không sờ thấy.' },
  { key: 'neuro', name: 'Thần kinh', normal: 'Tỉnh, không dấu thần kinh khu trú, cổ mềm, phản xạ gân xương bình thường.' },
  { key: 'msk', name: 'Cơ xương khớp', normal: 'Các khớp không sưng nóng đỏ đau, vận động trong giới hạn bình thường.' },
  { key: 'gu', name: 'Tiết niệu - sinh dục', normal: 'Không đau vùng thận, không cầu bàng quang, nước tiểu vàng trong.' },
  { key: 'ent', name: 'Tai mũi họng', normal: 'Màng nhĩ rõ, mũi không dịch, họng không đỏ, amidan không to.' },
  { key: 'eye', name: 'Mắt', normal: 'Kết mạc không đỏ, đồng tử đều, phản xạ ánh sáng (+).' },
  { key: 'dental', name: 'Răng hàm mặt', normal: 'Răng miệng vệ sinh khá, không sâu răng, nướu không viêm.' },
];

// Mẫu bệnh án theo chuyên khoa (field: key dùng chung giữa các mẫu để đổi mẫu không mất dữ liệu trùng).
const T = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
const COMMON = [T('onset', 'Khởi phát (từ khi nào)'), T('course', 'Diễn tiến'), T('treated_before', 'Đã điều trị gì trước đó')];
const ENC_TEMPLATES = [
  { name: 'Nội tổng quát', specialty: 'noi', fields: [...COMMON, T('main_symptom', 'Triệu chứng chính'), T('fever', 'Sốt', 'select', { options: ['không', 'có'] }), T('pain_scale', 'Mức đau (0-10)', 'number'), T('appetite', 'Ăn uống'), T('sleep', 'Giấc ngủ'), T('bowel_urine', 'Đại tiểu tiện')] },
  { name: 'Nhi khoa', specialty: 'nhi', fields: [...COMMON, T('main_symptom', 'Triệu chứng chính'), T('fever', 'Sốt', 'select', { options: ['không', 'có'] }), T('fever_days', 'Số ngày sốt', 'number'), T('feeding', 'Bú / ăn uống'), T('vaccination', 'Tiêm chủng'), T('birth_history', 'Tiền sử sinh (cân nặng sinh, tuổi thai)'), T('development', 'Phát triển tâm vận động')] },
  { name: 'Tim mạch - Tăng huyết áp', specialty: 'tim_mach', fields: [...COMMON, T('main_symptom', 'Triệu chứng chính'), T('chest_pain', 'Đau ngực', 'select', { options: ['không', 'có'] }), T('dyspnea', 'Khó thở', 'select', { options: ['không', 'khi gắng sức', 'khi nghỉ'] }), T('palpitation', 'Hồi hộp, đánh trống ngực', 'select', { options: ['không', 'có'] }), T('home_bp', 'Huyết áp đo tại nhà'), T('cv_risk', 'Yếu tố nguy cơ (hút thuốc, đái tháo đường, mỡ máu...)'), T('med_adherence', 'Tuân thủ thuốc')] },
  { name: 'Nội tiết - Đái tháo đường', specialty: 'noi_tiet', fields: [...COMMON, T('polyuria', 'Tiểu nhiều', 'select', { options: ['không', 'có'] }), T('polydipsia', 'Uống nhiều', 'select', { options: ['không', 'có'] }), T('weight_change', 'Thay đổi cân nặng'), T('home_glucose', 'Đường huyết tại nhà'), T('hypo_episodes', 'Cơn hạ đường huyết'), T('foot_exam', 'Khám bàn chân'), T('diet', 'Chế độ ăn, vận động'), T('med_adherence', 'Tuân thủ thuốc')] },
  { name: 'Hô hấp', specialty: 'ho_hap', fields: [...COMMON, T('cough', 'Ho', 'select', { options: ['không', 'khan', 'có đờm'] }), T('sputum', 'Đờm (màu, lượng)'), T('dyspnea', 'Khó thở', 'select', { options: ['không', 'khi gắng sức', 'khi nghỉ'] }), T('fever', 'Sốt', 'select', { options: ['không', 'có'] }), T('smoking', 'Hút thuốc (gói-năm)'), T('wheeze', 'Khò khè', 'select', { options: ['không', 'có'] })] },
  { name: 'Tiêu hóa', specialty: 'tieu_hoa', fields: [...COMMON, T('pain_site', 'Vị trí đau bụng'), T('pain_scale', 'Mức đau (0-10)', 'number'), T('nausea', 'Buồn nôn / nôn'), T('stool', 'Phân (số lần, tính chất)'), T('appetite', 'Ăn uống'), T('gi_bleed', 'Dấu hiệu chảy máu tiêu hóa', 'select', { options: ['không', 'có'] }), T('alcohol', 'Rượu bia')] },
  { name: 'Tai mũi họng', specialty: 'tmh', fields: [...COMMON, T('sore_throat', 'Đau họng', 'select', { options: ['không', 'có'] }), T('nasal', 'Nghẹt mũi / chảy mũi'), T('ear', 'Đau tai / ù tai / giảm thính lực'), T('fever', 'Sốt', 'select', { options: ['không', 'có'] }), T('cough', 'Ho', 'select', { options: ['không', 'khan', 'có đờm'] })] },
  { name: 'Da liễu', specialty: 'da_lieu', fields: [...COMMON, T('lesion_site', 'Vị trí tổn thương'), T('lesion_type', 'Loại tổn thương (dát, sẩn, mụn nước...)'), T('itch', 'Ngứa', 'select', { options: ['không', 'ít', 'nhiều'] }), T('contact', 'Tiếp xúc dị nguyên / thuốc mới dùng'), T('family_skin', 'Tiền sử gia đình bệnh da')] },
  { name: 'Cơ xương khớp', specialty: 'co_xuong_khop', fields: [...COMMON, T('pain_site', 'Vị trí đau'), T('pain_scale', 'Mức đau (0-10)', 'number'), T('morning_stiffness', 'Cứng khớp buổi sáng (phút)', 'number'), T('trauma', 'Chấn thương trước đó', 'select', { options: ['không', 'có'] }), T('rom', 'Tầm vận động')] },
  { name: 'Thần kinh', specialty: 'than_kinh', fields: [...COMMON, T('headache', 'Đau đầu (tính chất, vị trí)'), T('pain_scale', 'Mức đau (0-10)', 'number'), T('dizziness', 'Chóng mặt', 'select', { options: ['không', 'có'] }), T('weakness', 'Yếu / tê bì chi', 'select', { options: ['không', 'có'] }), T('seizure', 'Co giật', 'select', { options: ['không', 'có'] }), T('consciousness', 'Rối loạn ý thức', 'select', { options: ['không', 'có'] })] },
  { name: 'Sản phụ khoa', specialty: 'san_phu', fields: [...COMMON, T('lmp', 'Kinh cuối (ngày)', 'date'), T('cycle', 'Chu kỳ kinh'), T('para', 'Tiền sử sản (PARA)'), T('discharge', 'Khí hư / ra máu bất thường'), T('contraception', 'Biện pháp tránh thai'), T('pregnancy_test', 'Thử thai')] },
  { name: 'Mắt', specialty: 'mat', fields: [...COMMON, T('vision_right', 'Thị lực mắt phải'), T('vision_left', 'Thị lực mắt trái'), T('red_eye', 'Đỏ mắt', 'select', { options: ['không', 'có'] }), T('eye_pain', 'Đau mắt', 'select', { options: ['không', 'có'] }), T('discharge', 'Dử mắt / chảy nước mắt')] },
  { name: 'Răng hàm mặt', specialty: 'rhm', fields: [...COMMON, T('tooth_site', 'Răng / vùng đau'), T('pain_scale', 'Mức đau (0-10)', 'number'), T('swelling', 'Sưng', 'select', { options: ['không', 'có'] }), T('bleeding_gum', 'Chảy máu chân răng', 'select', { options: ['không', 'có'] }), T('last_dental', 'Lần khám răng gần nhất')] },
];

// Gợi ý triệu chứng (tìm không dấu, gõ từ 2 ký tự).
const SYMPTOMS = `Sốt|Sốt cao liên tục|Sốt về chiều|Ớn lạnh|Mệt mỏi|Chán ăn|Sụt cân|Tăng cân|Đau đầu|Chóng mặt|Hoa mắt|Ngất|Mất ngủ|Co giật|Tê bì tay chân|Yếu liệt chi|Ho|Ho khan|Ho có đờm|Ho ra máu|Khó thở|Khò khè|Đau ngực|Hồi hộp đánh trống ngực|Phù chân|Đau họng|Nghẹt mũi|Chảy mũi|Hắt hơi|Ù tai|Đau tai|Chảy máu cam|Khàn tiếng|Buồn nôn|Nôn|Đau bụng|Đau thượng vị|Ợ hơi ợ chua|Đầy bụng khó tiêu|Tiêu chảy|Táo bón|Phân đen|Đi ngoài ra máu|Vàng da|Tiểu buốt|Tiểu rắt|Tiểu nhiều|Tiểu ra máu|Đau lưng|Đau thắt lưng|Đau khớp|Sưng khớp|Cứng khớp buổi sáng|Đau cơ|Đau cổ vai gáy|Phát ban|Ngứa|Nổi mề đay|Mụn nước|Sưng đau|Vết thương|Đau răng|Sưng nướu|Chảy máu chân răng|Đỏ mắt|Đau mắt|Mờ mắt|Chảy nước mắt|Khát nước nhiều|Uống nhiều tiểu nhiều|Rong kinh|Đau bụng kinh|Trễ kinh|Khí hư bất thường|Chậm kinh|Quấy khóc|Bỏ bú|Biếng ăn|Nôn trớ|Khám sức khỏe định kỳ|Tái khám`.split('|');

// Câu dặn dò thường dùng (chọn một chạm).
const ADVICE = [
  'Uống thuốc đúng giờ, đủ liều, đủ ngày theo đơn.', 'Uống thuốc sau ăn no.', 'Uống thuốc trước ăn 30 phút.', 'Uống nhiều nước, nghỉ ngơi.',
  'Ăn nhạt, hạn chế muối, hạn chế rượu bia.', 'Hạn chế đồ ngọt, tinh bột; theo dõi đường huyết tại nhà.', 'Đo huyết áp tại nhà mỗi sáng, ghi lại để mang theo khi tái khám.',
  'Không tự ý ngừng thuốc khi chưa hỏi bác sĩ.', 'Không uống rượu bia trong thời gian dùng thuốc.', 'Tránh tiếp xúc chất gây dị ứng đã biết.',
  'Súc miệng nước muối ấm 3 lần/ngày.', 'Vệ sinh mũi họng bằng nước muối sinh lý.', 'Chườm mát khi sốt cao; uống hạ sốt khi sốt trên 38,5 °C.',
  'Nếu khó thở, đau ngực, sốt cao không hạ, nôn nhiều hoặc có dấu hiệu bất thường: đến khám ngay.', 'Tái khám đúng hẹn; mang theo đơn thuốc và kết quả xét nghiệm.',
  'Tập thể dục vừa sức 30 phút mỗi ngày.', 'Ngủ đủ giấc, tránh thức khuya.', 'Bổ sung rau xanh, trái cây; hạn chế đồ chiên rán.',
];

// Liều tối đa mỗi ngày (mg/ngày, người lớn) và theo cân nặng cho trẻ em (mg/kg/ngày). Khớp theo hoạt chất (không dấu).
// ĐỀ XUẤT từ tài liệu tham khảo phổ biến; CẦN dược sĩ lâm sàng rà soát. Thuốc phối hợp (chứa '+') bị bỏ qua khi kiểm tra.
const DOSING = [
  ['paracetamol', 4000, 60, 15, 'Tối đa 4 g/ngày (người lớn); trẻ em 10-15 mg/kg/lần, tối đa 60 mg/kg/ngày; cách nhau ≥ 4-6 giờ'],
  ['ibuprofen', 2400, 40, 10, 'Trẻ em 5-10 mg/kg/lần, tối đa 40 mg/kg/ngày; dùng sau ăn'],
  ['amoxicillin', 3000, 90, 45, 'Trẻ em 40-90 mg/kg/ngày chia 2-3 lần'],
  ['azithromycin', 500, 12, 12, 'Trẻ em 10-12 mg/kg/ngày, tối đa 500 mg/ngày'],
  ['cefixime', 400, 8, 8, 'Trẻ em 8 mg/kg/ngày chia 1-2 lần'],
  ['cefuroxime', 1000, 30, 15, 'Trẻ em 20-30 mg/kg/ngày chia 2 lần'],
  ['cephalexin', 4000, 100, 25, 'Trẻ em 25-50 mg/kg/ngày chia 2-4 lần, tối đa 100 mg/kg/ngày'],
  ['metronidazole', 4000, 30, 10, 'Trẻ em 15-30 mg/kg/ngày chia 3 lần'],
  ['ciprofloxacin', 1500, null, null, 'Không khuyến cáo thường quy cho trẻ em'],
  ['metformin', 3000, null, null, 'Tối đa 3000 mg/ngày (thường 2000-2550 mg)'],
  ['amlodipine', 10, null, null, 'Tối đa 10 mg/ngày'],
  ['atorvastatin', 80, null, null, 'Tối đa 80 mg/ngày'],
  ['diclofenac', 150, null, null, 'Tối đa 150 mg/ngày'],
  ['omeprazole', 40, null, null, 'Thường 20-40 mg/ngày'],
  ['loratadine', 10, null, null, 'Người lớn 10 mg/ngày'],
  ['cetirizine', 10, null, null, 'Người lớn 10 mg/ngày'],
  ['prednisolon', 80, 2, 1, 'Trẻ em 1-2 mg/kg/ngày'],
  ['salbutamol', 32, null, null, 'Đường uống tối đa 32 mg/ngày'],
];

// Khoảng tham chiếu mặc định cho xét nghiệm khi kỹ thuật viên không nhập: [tên, đơn vị, giới (M/F/null), tuổi từ, tuổi đến, thấp, cao, nguy kịch thấp, nguy kịch cao]
// ĐỀ XUẤT; CẦN trưởng khoa xét nghiệm của cơ sở xác nhận theo hóa chất/máy đang dùng.
const LAB_REFS = [
  ['hemoglobin', 'g/dL', 'M', 15, 200, 13.5, 17.5, 7, 20], ['hemoglobin', 'g/dL', 'F', 15, 200, 12, 15.5, 7, 20], ['hemoglobin', 'g/dL', null, 0, 15, 11, 14.5, 7, 20],
  ['wbc', 'G/L', null, 0, 200, 4, 10, 2, 30], ['platelet', 'G/L', null, 0, 200, 150, 400, 20, 1000],
  ['glucose', 'mmol/L', null, 0, 200, 3.9, 6.4, 2.8, 25], ['creatinine', 'µmol/L', 'M', 15, 200, 62, 106, null, null], ['creatinine', 'µmol/L', 'F', 15, 200, 44, 80, null, null],
  ['ure', 'mmol/L', null, 0, 200, 2.5, 7.5, null, null], ['alt', 'U/L', 'M', 15, 200, 0, 41, null, null], ['alt', 'U/L', 'F', 15, 200, 0, 33, null, null],
  ['ast', 'U/L', 'M', 15, 200, 0, 40, null, null], ['ast', 'U/L', 'F', 15, 200, 0, 32, null, null],
  ['cholesterol', 'mmol/L', null, 0, 200, 0, 5.2, null, null], ['triglycerid', 'mmol/L', null, 0, 200, 0, 1.7, null, null], ['ldl', 'mmol/L', null, 0, 200, 0, 3.4, null, null],
  ['hba1c', '%', null, 0, 200, 4, 6, null, null], ['kali', 'mmol/L', null, 0, 200, 3.5, 5, 2.5, 6.5], ['natri', 'mmol/L', null, 0, 200, 135, 145, 120, 160],
  ['crp', 'mg/L', null, 0, 200, 0, 5, null, null],
];

// Mục tiêu điều trị mặc định cho bệnh mạn tính (theo tiền tố ICD-10). metric: chỉ số sinh hiệu (vitals) hoặc tên chỉ số xét nghiệm.
// ĐỀ XUẤT; bác sĩ điều chỉnh theo từng bệnh nhân.
const CHRONIC_TARGETS = [
  ['I10', 'Tăng huyết áp', [{ metric: 'bp_sys', label: 'Huyết áp tâm thu', unit: 'mmHg', high: 140 }, { metric: 'bp_dia', label: 'Huyết áp tâm trương', unit: 'mmHg', high: 90 }]],
  ['E11', 'Đái tháo đường típ 2', [{ metric: 'glucose', label: 'Đường huyết', unit: 'mmol/L', low: 4, high: 7.2 }, { metric: 'hba1c', label: 'HbA1c', unit: '%', high: 7, source: 'lab' }]],
  ['E78', 'Rối loạn lipid máu', [{ metric: 'ldl', label: 'LDL-C', unit: 'mmol/L', high: 2.6, source: 'lab' }]],
  ['J45', 'Hen phế quản', [{ metric: 'spo2', label: 'SpO2', unit: '%', low: 94 }]],
  ['I50', 'Suy tim', [{ metric: 'weight', label: 'Cân nặng', unit: 'kg' }, { metric: 'bp_sys', label: 'Huyết áp tâm thu', unit: 'mmHg', low: 90, high: 140 }]],
  ['N18', 'Bệnh thận mạn', [{ metric: 'bp_sys', label: 'Huyết áp tâm thu', unit: 'mmHg', high: 130 }, { metric: 'creatinine', label: 'Creatinine', unit: 'µmol/L', source: 'lab' }]],
];

module.exports = { EXAM_SYSTEMS, ENC_TEMPLATES, SYMPTOMS, ADVICE, DOSING, LAB_REFS, CHRONIC_TARGETS };
