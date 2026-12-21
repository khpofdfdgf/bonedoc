// Điểm vào app bệnh nhân (patient.html, máy chủ phục vụ ở /app).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { configureApi } from '../lib/api.js';
import './patient.css';
import App from './App.jsx';
import { registerPwa } from './pwa.js';

configureApi({ clinicHeader: false });   // API /api/patient/* thuộc nền tảng, không gửi mã phòng khám
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
registerPwa();
