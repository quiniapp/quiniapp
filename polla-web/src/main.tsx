import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { startAuthBoot } from './lib/startAuthBoot';
import { applyTheme, readCachedTheme } from './lib/theme';
import { startVitalsDebug } from './lib/vitalsDebug';
import './styles/index.css';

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
