// Tab "Khám bệnh": hàng chờ bên trái, phiếu khám bên phải (sinh hiệu, bệnh sử, khám theo hệ cơ quan, mẫu chuyên khoa,
// chẩn đoán ICD-10, chỉ định, đơn thuốc, hẹn tái khám, đính kèm). Cảnh báo dị ứng/tương tác hiển thị nổi bật.
// Mã chia theo thẻ trong pages/clinical-exam/.
import { useEffect, useRef, useState } from 'react';
import { useApi, useInterval } from '../lib/hooks.js';
import { Async } from '../ui/index.js';
import ExamWorkspace from './clinical-exam/ExamWorkspace.jsx';
import QueuePanel, { EmptyWorkspace } from './clinical-exam/QueuePanel.jsx';
import s from './clinical-exam/exam.module.css';

export default function ClinExam() {
  const queue = useApi('/api/clinical/queue');
  const [activeId, setActiveId] = useState(null);
  const resumed = useRef(false);
  useInterval(queue.reload, 60000);

  // Vào trang: tiếp tục ca đang khám dở (nếu có)
  useEffect(() => {
    if (resumed.current || !queue.data) return;
    resumed.current = true;
    const cur = queue.data.find((v) => v.status === 'examining' && v.encounter_id);
    if (cur) setActiveId(cur.encounter_id);
  }, [queue.data]);

  return (
    <div data-page="clin_exam" className={s.layout}>
      <aside className={s.side}>
        <Async state={queue}>
          {(rows) => <QueuePanel rows={rows} activeId={activeId} onOpen={setActiveId} onReload={queue.reload} />}
        </Async>
      </aside>
      <section className={s.main}>
        {activeId ? <ExamWorkspace key={activeId} id={activeId} onChanged={queue.reload} /> : <EmptyWorkspace />}
      </section>
    </div>
  );
}
