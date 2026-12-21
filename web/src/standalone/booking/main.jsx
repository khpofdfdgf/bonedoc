// Đặt lịch khám online (công khai): /modules/reception_booking.html?clinic=<mã phòng khám>
import { createRoot } from 'react-dom/client';
import '../../styles/base.css';
import './booking.css';
import { Toaster, AskHost } from '../../ui/index.js';
import Booking from './Booking.jsx';

createRoot(document.getElementById('root')).render(<><Booking /><Toaster /><AskHost /></>);
