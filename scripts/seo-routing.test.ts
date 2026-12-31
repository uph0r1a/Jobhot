// FEAT-35: both hosts route the same bots, people (in-app browsers included) keep the app, and every job address form is covered.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOT_AGENTS, config } from '../vercel';

const caddyfile = readFileSync('deploy/Caddyfile', 'utf8');
const botRoute = config.routes.find((route) => route.has)!;
const isBot = (agent: string) => new RegExp(`^${botRoute.has![0]!.value}$`).test(agent);

const BOTS = [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0)',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Facebot',
    'ZaloBot',
    'Twitterbot/1.0',
    'LinkedInBot/1.0',
    'Slackbot-LinkExpanding 1.0',
    'TelegramBot (like TwitterBot)',
    'WhatsApp/2.23',
    'Mozilla/5.0 (Macintosh) Applebot/0.1',
];
const PEOPLE = [
    'Mozilla/5.0 (Windows NT 10.0) Chrome/127.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 13) Chrome/127.0 Mobile Safari/537.36 Zalo android/12100752 ZaloTheme/light',
    'Mozilla/5.0 (iPhone) AppleWebKit/605.1 [FBAN/FBIOS]',
    'Mozilla/5.0 (iPhone) AppleWebKit/605.1 LinkedInApp',
];

describe('bot routing (FEAT-35)', () => {
    it('keeps one list for Caddy and Vercel', () => {
        expect(caddyfile).toContain(`header_regexp User-Agent (?i)(${BOT_AGENTS.join('|')})`);
    });
    it.each(BOTS)('sends %s to the server page', (agent) => expect(isBot(agent)).toBe(true));
    it.each(PEOPLE)('leaves a person in the app: %s', (agent) => expect(isBot(agent)).toBe(false));
    it('matches old and current job addresses only', () => {
        const src = new RegExp(botRoute.src!);
        for (const [path, id] of [
            ['/jobs/12', '12'],
            ['/viec-lam/ky-su-12', '12'],
            ['/viec-lam/12', '12'],
            ['/viec-lam/web-3-dev-45/', '45'],
        ])
            expect(src.exec(path!)?.[1], path).toBe(id);
        for (const path of ['/jobs', '/jobs/abc', '/viec-lam/ky-su', '/companies/3']) expect(src.test(path), path).toBe(false);
    });
});
