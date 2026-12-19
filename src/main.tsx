import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { installErrorReporting } from './lib/errorReporting';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found in index.html');

installErrorReporting();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
);
