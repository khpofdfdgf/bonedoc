// Gợi ý câu hỏi theo ngôn ngữ và người dùng. Không chứa dữ liệu bệnh nhân.
const S = {
  vi: {
    patient: [
      ['stethoscope', 'Tôi nên khám chuyên khoa nào?', 'Tôi nên khám chuyên khoa nào?'],
      ['calendar', 'Xem lịch khám sắp tới', 'Xem lịch khám sắp tới của tôi'],
      ['pill', 'Thuốc tôi đang dùng', 'Tôi đang dùng những thuốc nào?'],
    ],
    staff: [
      ['stethoscope', 'Tóm tắt việc hôm nay', 'Tóm tắt công việc hôm nay của tôi'],
      ['file-medical', 'Tra cứu phác đồ', 'Tìm tri thức y khoa trong hệ thống'],
      ['pill', 'Tra cứu thuốc', 'Tra cứu thông tin một loại thuốc'],
    ],
  },
  en: {
    patient: [
      ['stethoscope', 'Which specialty should I see?', 'Which specialty should I see?'],
      ['calendar', 'My upcoming appointments', 'Show my upcoming appointments'],
      ['pill', 'My current medicines', 'What medicines am I taking?'],
    ],
    staff: [
      ['stethoscope', 'Summarize my day', 'Summarize my work today'],
      ['file-medical', 'Find clinical guidance', 'Search clinical knowledge in the system'],
      ['pill', 'Look up a medicine', 'Look up information about a medicine'],
    ],
  },
  zh: {
    patient: [
      ['stethoscope', '我应该看哪个科？', '我应该看哪个专科？'],
      ['calendar', '查看近期预约', '查看我的近期预约'],
      ['pill', '我正在用的药', '我正在使用哪些药？'],
    ],
    staff: [
      ['stethoscope', '总结今天的工作', '总结我今天的工作'],
      ['file-medical', '查找诊疗指南', '搜索系统中的医学知识'],
      ['pill', '查询药物', '查询一种药物的信息'],
    ],
  },
  ko: {
    patient: [
      ['stethoscope', '어느 진료과로 가야 하나요?', '어느 진료과로 가야 하나요?'],
      ['calendar', '다가오는 예약 보기', '다가오는 진료 예약을 보여 주세요'],
      ['pill', '복용 중인 약', '현재 복용 중인 약은 무엇인가요?'],
    ],
    staff: [
      ['stethoscope', '오늘 업무 요약', '오늘 내 업무를 요약해 주세요'],
      ['file-medical', '진료 지침 검색', '시스템의 의학 지식 검색'],
      ['pill', '약 정보 검색', '약 정보 검색'],
    ],
  },
  ja: {
    patient: [
      ['stethoscope', '何科を受診すべき？', '何科を受診すべきですか？'],
      ['calendar', '今後の予約を見る', '今後の予約を表示してください'],
      ['pill', '服用中の薬', '現在服用している薬は何ですか？'],
    ],
    staff: [
      ['stethoscope', '今日の業務を要約', '今日の私の業務を要約してください'],
      ['file-medical', '診療指針を検索', 'システム内の医学知識を検索'],
      ['pill', '薬を調べる', '薬の情報を調べる'],
    ],
  },
  fr: {
    patient: [
      ['stethoscope', 'Quelle spécialité consulter ?', 'Quelle spécialité devrais-je consulter ?'],
      ['calendar', 'Mes prochains rendez-vous', 'Afficher mes prochains rendez-vous'],
      ['pill', 'Mes médicaments', 'Quels médicaments est-ce que je prends ?'],
    ],
    staff: [
      ['stethoscope', 'Résumer ma journée', 'Résumer mon travail aujourd’hui'],
      ['file-medical', 'Chercher un protocole', 'Chercher dans les connaissances médicales'],
      ['pill', 'Chercher un médicament', 'Chercher des informations sur un médicament'],
    ],
  },
};

export function suggestions(lang = 'vi', patient = false) {
  const code = String(lang).toLowerCase().split(/[-_]/)[0];
  const list = (S[code] || S.vi)[patient ? 'patient' : 'staff'];
  return list.map(([icon, label, prompt]) => ({ icon, label, prompt }));
}