import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// UI-18: builds the component gallery (gallery.html) into dist-gallery/ for scripts/visual-check.py. Separate from vite.config.ts on purpose: the production build has one entry
// (index.html), so the gallery can never end up in dist/ or in the image.
export default defineConfig({
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    build: { outDir: 'dist-gallery', emptyOutDir: true, rollupOptions: { input: 'gallery.html' } },
});
