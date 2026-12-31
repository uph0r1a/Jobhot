import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleHosts, checkBundle, checkDist, checkPolicy, extractPolicy, parsePolicy, scanCss, scanIndexHtml } from './check-csp';

const GOOD =
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' ; frame-src https://www.google.com/maps/; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

describe('the real Caddyfile policy', () => {
    const policy = extractPolicy(readFileSync('deploy/Caddyfile', 'utf8'));
    it('passes the policy rules', () => {
        expect(checkPolicy(policy)).toEqual([]);
    });
    it('allows images from data:, blob: and https, and frames only the Maps embed and in-memory files', () => {
        const map = parsePolicy(policy);
        expect(map.get('img-src')).toEqual(["'self'", 'data:', 'blob:', 'https:']);
        expect(map.get('frame-src')).toEqual(['https://www.google.com/maps/', 'blob:']);
        expect(map.get('script-src')).toEqual(["'self'"]);
    });
});

describe('policy rules', () => {
    it('accepts the good policy', () => expect(checkPolicy(GOOD)).toEqual([]));
    it('refuses unsafe-inline, unsafe-eval and wildcards in the code-loading directives', () => {
        expect(checkPolicy(GOOD.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"))).toEqual(["script-src allows 'unsafe-inline'"]);
        expect(checkPolicy(GOOD.replace("style-src 'self'", "style-src 'self' 'unsafe-eval'"))[0]).toContain("'unsafe-eval'");
        expect(checkPolicy(GOOD.replace("script-src 'self'", 'script-src https:'))[0]).toContain('every origin');
        expect(checkPolicy(GOOD.replace("connect-src 'self' ", 'connect-src *'))[0]).toContain('every origin');
    });
    it('refuses a policy that leaves plugins, framing, base tags or forms open', () => {
        expect(checkPolicy(GOOD.replace("object-src 'none'; ", ''))).toEqual(["object-src must be 'none'"]);
        expect(checkPolicy(GOOD.replace("; frame-ancestors 'none'", ''))).toEqual(["frame-ancestors must be 'none'"]);
        expect(checkPolicy(GOOD.replace("base-uri 'self'; ", ''))).toEqual(['no base-uri']);
        expect(checkPolicy(GOOD.replace("form-action 'self'; ", ''))).toEqual(['no form-action']);
        expect(checkPolicy("script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")).toEqual(['no default-src']);
    });
    it('reads the policy out of a Caddyfile, dropping the optional env part', () => {
        expect(extractPolicy("x\n\timport csp \"default-src 'self'; connect-src 'self' {$CSP_CONNECT_SRC:}\"\ny")).toBe("default-src 'self'; connect-src 'self' ");
        expect(() => extractPolicy('nothing here')).toThrow('import csp');
    });
});

describe('index.html', () => {
    const page = (head: string) => `<!DOCTYPE html><html><head>${head}</head><body><div id="root"></div></body></html>`;
    it('accepts what Vite emits', () => {
        expect(
            scanIndexHtml(
                page(
                    '<meta charset="UTF-8"><link rel="icon" href="/favicon.ico"><script type="module" crossorigin src="/assets/index-a.js"></script><link rel="stylesheet" crossorigin href="/assets/index-a.css">',
                ),
            ),
        ).toEqual([]);
        expect(scanIndexHtml(page('<script type="application/ld+json">{"@type":"WebSite"}</script>'))).toEqual([]);
    });
    it('catches inline code, styles, handlers and javascript: URLs', () => {
        expect(scanIndexHtml(page('<script>window.x=1</script>'))[0]).toContain('inline <script>');
        expect(scanIndexHtml(page('<style>body{margin:0}</style>'))[0]).toContain('<style>');
        expect(scanIndexHtml(page('<meta name="a"><body style="margin:0">'))[0]).toContain('style="..."');
        expect(scanIndexHtml(page('<img src=x onerror="alert(1)">'))[0]).toContain('event handler');
        expect(scanIndexHtml(page('<a href="javascript:void(0)">x</a>'))[0]).toContain('javascript:');
    });
    it('catches scripts, stylesheets and fonts from another origin, but not a canonical link', () => {
        expect(scanIndexHtml(page('<script src="https://cdn.example/x.js"></script>'))[0]).toContain('another origin');
        expect(scanIndexHtml(page('<script src="//cdn.example/x.js"></script>'))[0]).toContain('another origin');
        expect(scanIndexHtml(page('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X">'))[0]).toContain('another origin');
        expect(scanIndexHtml(page('<link rel="canonical" href="https://jobhot.example/">'))).toEqual([]);
    });
});

describe('stylesheets', () => {
    it('accepts same-origin and data: urls', () => {
        expect(scanCss('@font-face{src:url(/assets/a.woff2) format("woff2")} .x{background:url(data:image/png;base64,AAAA)}')).toEqual([]);
    });
    it('catches external @import and url()', () => {
        expect(scanCss('@import url("https://fonts.googleapis.com/css2?family=X");')[0]).toContain('@import');
        expect(scanCss('@import "//cdn.example/a.css";')[0]).toContain('@import');
        expect(scanCss('.x{background:url(https://cdn.example/a.png)}')[0]).toContain('url()');
    });
});

describe('the bundle', () => {
    it('lists hosts spelled out as URLs', () => {
        expect([...bundleHosts('a="http://www.w3.org/2000/svg";b="https://reactjs.org/docs";c="https://API.Example.com/x"')].sort()).toEqual(['api.example.com', 'reactjs.org', 'www.w3.org']);
    });
    it('is happy with the known text-only hosts', () => {
        expect(checkBundle(new Set(['www.w3.org', 'reactjs.org']), GOOD)).toEqual([]);
    });
    it('flags a host nobody has looked at', () => {
        const problems = checkBundle(new Set(['www.w3.org', 'cdn.tracker.example']), GOOD);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('cdn.tracker.example');
    });
    it('wants frame-src to allow the Maps embed when the bundle embeds it', () => {
        const js = 'src:"https://www.google.com/maps/embed?pb=1"';
        expect(checkBundle(new Set(['www.google.com']), GOOD, js)).toEqual([]);
        expect(checkBundle(new Set(['www.google.com']), GOOD.replace('frame-src https://www.google.com/maps/; ', "frame-src 'none'; "), js)[0]).toContain('Google Maps');
    });
});

describe('a built folder', () => {
    const build = (index: string | NodeJS.ArrayBufferView<ArrayBufferLike>, assets: { [s: string]: unknown } | ArrayLike<unknown>) => {
        const dir = mkdtempSync(join(tmpdir(), 'csp-'));
        mkdirSync(join(dir, 'assets'));
        writeFileSync(join(dir, 'index.html'), index);
        for (const [name, text] of Object.entries(assets)) writeFileSync(join(dir, 'assets', name), text as string);
        return dir;
    };
    const index = '<html><head><script type="module" src="/assets/a.js"></script><link rel="stylesheet" href="/assets/a.css"></head><body></body></html>';
    it('passes a clean build', () => {
        const dir = build(index, { 'a.js': 'x="http://www.w3.org/2000/svg"', 'a.css': '@font-face{src:url(/assets/f.woff2)}' });
        try {
            expect(checkDist(dir, GOOD)).toEqual([]);
        } finally {
            rmSync(dir, { recursive: true });
        }
    });
    it('fails a build with an external font, a new host or an inline script', () => {
        const dir = build(index.replace('</head>', '<script>1</script></head>'), { 'a.js': 'fetch("https://tracker.example/p")', 'a.css': '@import "https://fonts.googleapis.com/css";' });
        try {
            expect(checkDist(dir, GOOD)).toHaveLength(3);
        } finally {
            rmSync(dir, { recursive: true });
        }
    });
    it('says to build first when there is no index.html', () => {
        expect(checkDist(join(tmpdir(), 'does-not-exist-csp'), GOOD)[0]).toContain('npm run build');
    });
});

describe("the site's own address (NEW-226)", () => {
    const policy = "default-src 'self'";
    it('is not a new host, and nothing else gets in with it', () => {
        const problems = checkBundle(new Set(['jobhot.vn', 'evil.example']), policy, '', 'https://jobhot.vn/');
        expect(problems).toEqual([expect.stringContaining('evil.example')]);
    });
    it('changes nothing when the address is unset or not a URL', () => {
        expect(checkBundle(new Set(['jobhot.vn']), policy, '', '')).toHaveLength(1);
        expect(checkBundle(new Set(['jobhot.vn']), policy, '', 'not a url')).toHaveLength(1);
    });
});
