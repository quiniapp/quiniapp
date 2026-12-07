import { createRoot } from 'react-dom/client';

import './styles/index.css';
import App from './pages/App.tsx';
import { startVitalsDebug } from './lib/vitalsDebug';

// Reload once when a dynamic import fails due to stale chunk hashes after a new deploy.
window.addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('chunk-reload')) {
    sessionStorage.setItem('chunk-reload', '1');
    window.location.reload();
  }
});

// Atribución de Web Vitals en el dispositivo, solo con localStorage.vitals_debug = '1'.
startVitalsDebug();

createRoot(document.getElementById('root')!).render(<App />);
