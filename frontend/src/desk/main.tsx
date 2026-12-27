import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import DeskCalendar from './DeskCalendar';
import './desk.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DeskCalendar />
  </StrictMode>,
);
