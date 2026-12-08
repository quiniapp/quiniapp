import { createRoot } from 'react-dom/client';

import './styles/index.css';
import App from './pages/App.tsx';
import { startVitalsDebug } from './lib/vitalsDebug';
import { startAuthBoot } from './lib/startAuthBoot';
import { startServiceWorker } from './lib/serviceWorker';

// Un deploy nuevo borra los chunks viejos y el import dinámico de una pestaña
// abierta falla: se recarga para tomar el index.html nuevo. Como mucho una vez
// cada 10 s, para no entrar en loop si el chunk falta de verdad (entonces el
// error sigue su curso).
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('chunk-reload-at')) || 0;
  if (Date.now() - last < 10_000) return;
  sessionStorage.setItem('chunk-reload-at', String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

// Atribución de Web Vitals en el dispositivo, solo con localStorage.vitals_debug = '1'.
startVitalsDebug();

// Engancha la llamada de auth de index.html y precarga chunk y datos de la ruta.
startAuthBoot();

createRoot(document.getElementById('root')!).render(<App />);

// Service worker: se registra después del load (scripts/sw/).
startServiceWorker();
