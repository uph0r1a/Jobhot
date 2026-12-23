import Ember from './ember/Ember';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import '../index.css';
import Gallery from './Gallery';

// UI-18: the component gallery the visual tests photograph (scripts/visual-check.py). It is a second Vite entry (vite.gallery.config.ts, `npm run build:gallery`),
// never part of the production build: index.html does not import it, and the Dockerfile builds only index.html.
const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found in gallery.html');

createRoot(container).render(
    <StrictMode>
        <MemoryRouter>{new URLSearchParams(location.search).has('des07') || location.pathname === '/' ? <Ember /> : <Gallery />}</MemoryRouter>
    </StrictMode>,
);
