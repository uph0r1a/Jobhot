// NEW-140: applies the saved theme before the first paint, so a forced theme never flashes the other one. vite.config.ts builds this file to
// /theme-init.js and loads it from <head> (the CSP allows no inline code). Keep it plain script with no imports, exports or types: the test runs it
// as it is. src/lib/theme.ts does the same after the app starts, and src/lib/theme.test.ts keeps the two in step.
(() => {
    let stored = null;
    try {
        stored = localStorage.getItem('jobhot:theme');
    } catch {
        return; // storage is blocked: follow the system
    }
    if (stored !== 'light' && stored !== 'dark') return;
    document.documentElement.setAttribute('data-theme', stored);
    // The browser-bar colours are the ones index.html already lists for each system setting.
    const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
    const chosen = metas.find((meta) => meta.getAttribute('media')?.includes(stored))?.getAttribute('content');
    if (!chosen) return;
    for (const meta of metas) {
        meta.setAttribute('data-own', meta.getAttribute('content') ?? '');
        meta.setAttribute('content', chosen);
    }
})();
