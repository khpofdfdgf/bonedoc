// Thẻ trang chủ: mở trợ lý AI.
import { Card, Btn } from '../ui.jsx';

export const order = 5;

export default function AiChat() {
  return (
    <Card>
      <div className="pa-row-between">
        <b>Trợ lý AI</b>
        <div className="pa-row-gap">
          <Btn kind="secondary" icon="message" onClick={() => { location.hash = '#ai'; }}>Hỏi ngay</Btn>
          <Btn kind="ghost" icon="stethoscope" onClick={() => { try { localStorage.setItem('pa.ai.mode', JSON.stringify('split')); } catch { /* riêng tư */ } location.hash = '#ai'; }}>Nhắn bác sĩ</Btn>
        </div>
      </div>
      <p className="pa-muted" style={{ margin: '4px 0 0' }}>Hỏi về lịch khám, thuốc, triệu chứng và tri thức y khoa.</p>
    </Card>
  );
}