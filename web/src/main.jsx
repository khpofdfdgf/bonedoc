// Điểm vào giao diện phòng khám (index.html).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import App from './shell/App.jsx';

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
