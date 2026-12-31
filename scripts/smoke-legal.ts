// DEP-14, step 5 of scripts/smoke-deploy.sh (SMOKE_BROWSER=1): /privacy and /terms render in a headless browser and show no unconfigured operator detail.
// Usage: SMOKE_BASE=https://staging.example node scripts/smoke-legal.ts
// Needs Playwright with its Chromium on the machine that runs it. It is deliberately not a dependency of the app, so it is loaded at run time.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The part of Playwright this check uses. */
export interface Browser {
    newPage: () => Promise<{
        goto: (url: string, options: { waitUntil: 'networkidle' }) => Promise<unknown>;
        locator: (selector: string) => { first: () => { innerText: () => Promise<string> } };
    }>;
    close: () => Promise<void>;
}

/** Returns what is wrong, or null when both pages are fine. */
export const checkLegalPages = async (browser: Browser, base: string): Promise<string | null> => {
    const page = await browser.newPage();
    for (const path of ['/privacy', '/terms']) {
        await page.goto(base + path, { waitUntil: 'networkidle' });
        const text = (await page.locator('main, #root').first().innerText()).normalize('NFC');
        if (!text.includes('Phiên bản ngày')) return `${path} did not render the legal text`;
        if (text.includes('chưa được cấu hình')) return `${path} shows an unconfigured operator detail`;
    }
    return null;
};

const main = async (): Promise<void> => {
    const base = process.env.SMOKE_BASE;
    if (!base) throw new Error('SMOKE_BASE is not set');
    const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: { launch: () => Promise<Browser> } };
    const browser = await chromium.launch();
    try {
        const problem = await checkLegalPages(browser, base);
        if (problem) throw new Error(problem);
    } finally {
        await browser.close();
    }
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error: unknown) => {
        console.error(String(error));
        process.exitCode = 1;
    });
}
