import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { startServiceWorker } from './lib/serviceWorker';
import { startAuthBoot } from './lib/startAuthBoot';
import { applyTheme, readCachedTheme } from './lib/theme';
import { startVitalsDebug } from './lib/vitalsDebug';
import './styles/index.css';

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

// Se pinta con el último tema usado hasta que /auth/validate traiga el del usuario.
applyTheme(readCachedTheme());

// Atribución de Web Vitals en el dispositivo, solo con localStorage.vitals_debug = '1'.
startVitalsDebug();

// Engancha la llamada de auth de index.html y precarga la primera pantalla.
startAuthBoot();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Service worker: se registra después del load (scripts/sw/).
startServiceWorker();
