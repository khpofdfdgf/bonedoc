import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ide.css';
import { IdeApp } from './IdeApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <IdeApp />
  </StrictMode>,
);
