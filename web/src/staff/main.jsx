// Điểm vào app nhân viên trên điện thoại (staff.html, máy chủ phục vụ ở /m).
// Đăng nhập, xác thực 2 lớp, đổi mật khẩu: dùng chung khung của bản máy tính (shell/App.jsx), chỉ thay phần sau đăng nhập.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import '../patient/patient.css';
import './staff.css';
import App from '../shell/App.jsx';
import Shell from './Shell.jsx';
import { registerPwa } from './pwa.js';

createRoot(document.getElementById('root')).render(<StrictMode><App Main={Shell} /></StrictMode>);
registerPwa();
