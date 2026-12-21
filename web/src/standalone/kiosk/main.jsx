// Kiosk tự lấy số (công khai): /modules/queue_kiosk.html?k=<mã kiosk>[&clinic=<mã phòng khám>]
import { createRoot } from 'react-dom/client';
import '../../styles/base.css';
import './kiosk.css';
import Kiosk from './Kiosk.jsx';

createRoot(document.getElementById('root')).render(<Kiosk />);
