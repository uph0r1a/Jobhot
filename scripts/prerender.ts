// FEAT-33 (ADR 0007, phase 2): after `vite build`, write the five fixed public pages as real HTML. The content sits in <noscript>: it is for readers and
// crawlers without JavaScript. Painted for everyone, React redraws over it and the landing page's LCP went from about 1.9 s to 2.5 s. It uses React's server renderer, not a browser, so it
// works in the Docker and Vercel builds. dist/index.html becomes the home page, and the empty shell moves to dist/app-shell.html for every other route.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PAGES = ['/', '/jobs', '/companies', '/about', '/contact'];

type Meta = { title?: string; description?: string; path?: string };

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Link-preview bots want a full address for the image (FEAT-23). Without a known origin the path stays relative. */
export const absoluteImages = (shell: string, origin: string): string => shell.replace(/content="\/og-image\.png"/g, () => `content="${escape(origin)}/og-image.png"`);

/** Puts one page's markup and head tags into the built shell. */
export const fill = (shell: string, markup: string, meta: Meta, path: string, origin: string): string => {
    if (!/<h1[\s>]/.test(markup)) throw new Error(`prerender: ${path} has no <h1>`);
    const title = path === '/' ? (meta.title ?? '') : `${meta.title} · JobHot`;
    const description = escape(meta.description ?? '');
    const tags = [`<meta property="og:title" content="${escape(title)}" />`, `<meta property="og:description" content="${description}" />`];
    if (origin) tags.push(`<link rel="canonical" href="${escape(origin + path)}" />`, `<meta property="og:url" content="${escape(origin + path)}" />`);
    return shell
        .replace(/<title>[^<]*<\/title>/, () => `<title>${escape(title)}</title>`)
        .replace(/(<meta name="description" content=")[^"]*(")/, (_, start: string, end: string) => start + description + end)
        .replace('</head>', () => `${tags.join('')}</head>`)
        .replace('<div id="root"></div>', () => `<div id="root"><noscript><p>Bật JavaScript để xem việc làm và ứng tuyển.</p>${markup}</noscript></div>`);
};

const main = async (): Promise<void> => {
    // Loaded here so the test can import `fill` without loading Vite (esbuild does not run under jsdom).
    const { build, loadEnv } = await import('vite');
    const env = loadEnv('production', process.cwd(), '');
    const origin = (env.VITE_SITE_URL || env.SITE_URL || '').trim().replace(/\/+$/, '');
    const out = resolve('node_modules/.tmp/prerender');
    await build({
        logLevel: 'warn',
        publicDir: false,
        build: { ssr: 'src/prerender-entry.tsx', outDir: out, emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'entry.mjs', manualChunks: undefined } } },
    });
    const { render, routeMeta } = (await import(pathToFileURL(join(out, 'entry.mjs')).href)) as { render: (path: string) => Promise<string>; routeMeta: (path: string) => Meta };

    const shell = absoluteImages(readFileSync('dist/index.html', 'utf8'), origin);
    writeFileSync('dist/app-shell.html', shell);
    for (const path of PAGES) {
        const file = join('dist', path, 'index.html');
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, fill(shell, await render(path), routeMeta(path), path, origin));
    }
    // The sitemap line needs an absolute address, so it is written only when the build knows it.
    if (origin) writeFileSync('dist/robots.txt', `${readFileSync('dist/robots.txt', 'utf8').trimEnd()}\nSitemap: ${origin}/sitemap.xml\n`);
    rmSync(out, { recursive: true, force: true });
    console.log(`prerender: ${PAGES.length} pages${origin ? `, sitemap at ${origin}/sitemap.xml` : ' (no VITE_SITE_URL or SITE_URL: no canonical, no Sitemap line)'}`);
};

if (import.meta.main ?? process.argv[1]?.endsWith('prerender.ts')) await main();
