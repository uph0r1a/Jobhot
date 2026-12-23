import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { restoreSession } from './lib/auth';
import { installErrorReporting } from './lib/errorReporting';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found in index.html');

installErrorReporting();

// SEC-10: the session cookie cannot be read by script, so ask the API who it belongs to; route guards wait for the answer (no-op for an anonymous visitor).
void restoreSession();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
);
