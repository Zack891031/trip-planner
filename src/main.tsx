import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { setupUpdates } from './pwa';
import { setupInstall } from './install';
import { setupTour } from './tour';

setupUpdates();
setupInstall();
setupTour();

// 像 App 一樣：不能兩指縮放整個畫面（iOS 不理 user-scalable=no，要擋 Safari 的手勢事件）
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
