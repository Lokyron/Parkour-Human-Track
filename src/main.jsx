import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);

window.__PHT_APP_READY = true;
if (typeof window.__PHT_SPLASH_DONE === 'function') {
  window.__PHT_SPLASH_DONE();
}
