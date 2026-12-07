import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyTheme, readCachedTheme } from './lib/theme';
import { startVitalsDebug } from './lib/vitalsDebug';
import './styles/index.css';

// Se pinta con el último tema usado hasta que /auth/validate traiga el del usuario.
applyTheme(readCachedTheme());

// Atribución de Web Vitals en el dispositivo, solo con localStorage.vitals_debug = '1'.
startVitalsDebug();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
