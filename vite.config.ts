import { copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { loadEnv, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// DES-02: preload only the font files every page needs (Vietnamese UI text in Be Vietnam Pro 400, Fraunces headings), so text does not wait for
// the stylesheet -> font round trip. The other weights and subsets stay on-demand through unicode-range. File names are hashed, so the links are
// written at build time from the bundle; a pattern that matches nothing fails the build (a renamed or dropped font must not silently lose its preload).
const PRELOAD_FONTS = [
  /^assets\/be-vietnam-pro-latin-400-normal-[\w-]+\.woff2$/,
  /^assets\/be-vietnam-pro-vietnamese-400-normal-[\w-]+\.woff2$/,
  /^assets\/fraunces-latin-opsz-normal-[\w-]+\.woff2$/,
  /^assets\/fraunces-vietnamese-opsz-normal-[\w-]+\.woff2$/,
]

const fontPreload = (): Plugin => {
  let base = '/'
  return {
    name: 'jobhot-font-preload',
    apply: 'build',
    configResolved(config) { base = config.base },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {})
        return PRELOAD_FONTS.map((pattern) => {
          const file = files.find((name) => pattern.test(name))
          if (!file) throw new Error(`font preload: no built file matches ${String(pattern)}`)
          return { tag: 'link', injectTo: 'head' as const, attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: `${base}${file}` } }
        })
      },
    },
  }
}

// UI-14: dist/404.html is the app shell again. A host that knows the routes (vercel.ts, deploy/Caddyfile) answers an unknown address with this file and status 404;
// the browser then runs the app, whose router draws the 404 page. One file, so the 404 page always has the same scripts and styles as the app.
const notFoundShell = (): Plugin => {
  let outDir = 'dist'
  return {
    name: 'jobhot-404-shell',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir },
    closeBundle() {
      copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'))
    },
  }
}

// Dev proxy (src/lib/api.ts): `/api/v1/...` on the SPA's own origin, forwarded to the ASP.NET Core API (JOBHOT_API, default :8082).
// For a deployed build on another origin set VITE_API_BASE instead (see .env.example); the proxy is dev-only.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = process.env['JOBHOT_API'] ?? env['JOBHOT_API'] ?? 'http://127.0.0.1:8082'

  return {
    plugins: [react(), tailwindcss(), fontPreload(), notFoundShell()],
    // SEC-25 / DEP-02: a production bundle carries no console output and no debugger statements (API responses and user data must not end up in a
    // visitor's console). Development and tests keep them. scripts/check-no-console.mjs proves it on the built files.
    esbuild: mode === 'production' ? { drop: ['console', 'debugger'] } : {},
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'],
      css: false,
      restoreMocks: true,
    },
    build: {
      rollupOptions: {
        output: {
          // UI-17: the framework in its own file. Application code changes with every release, React and the router almost never, so a returning visitor keeps this file in cache.
          manualChunks: (id: string) => (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id) ? 'vendor' : undefined),
        },
      },
    },
    server: {
      proxy: {
        '/api': { target, changeOrigin: true },
      },
    },
  }
})
