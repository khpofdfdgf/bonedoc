// Điểm vào cổng quản trị nền tảng (/platform, platform.html).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import '../styles/platform.css';
import { configureApi } from '../lib/api.js';
import App from './App.jsx';

configureApi({ clinicHeader: false });   // cổng nền tảng không gửi X-Clinic

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
