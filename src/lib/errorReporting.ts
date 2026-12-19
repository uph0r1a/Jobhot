// Browser error reporting (DEP-22, docs/error-tracking.md). No tracker SDK and no third-party address in the page: an uncaught error is sent to OUR API
// (POST /client-errors), which scrubs it and forwards it. So the tracker's DSN stays on the server, the visitor's address never reaches the tracker, and
// the Content-Security-Policy needs no new origin. What leaves the browser: the message, the error type, the page path without query or ids, and the stack
// as file name + function + line + column. No cookies, no storage, no form values, no query string, no user.

import { REST_URL } from './config';
import { diagnosticsAllowed } from './consent';

export interface ClientErrorFrame {
    file: string;
    function: string;
    line: number | null;
    column: number | null;
}

export interface ClientErrorReport {
    message: string;
    type: string;
    path: string;
    frames: ClientErrorFrame[];
}

/** Reports per page load: a loop that throws every frame must not become a flood. The API limits again per minute and per address. */
export const MAX_REPORTS_PER_PAGE = 5;
const MAX_FRAMES = 30;
const MAX_MESSAGE = 300;

const fileName = (value: string): string => {
    const noQuery = value.split(/[?#]/)[0] ?? '';
    return noQuery.slice(noQuery.lastIndexOf('/') + 1);
};

// Chrome / Edge: "    at fn (https://x/assets/a.js:1:2)" or "    at https://x/assets/a.js:1:2"
const CHROME = /^\s*at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/;
// Firefox / Safari: "fn@https://x/assets/a.js:1:2"
const GECKO = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/;

/** Parses a `Error.stack` string from Chrome, Edge, Firefox or Safari into frames, innermost first. Lines that are not frames are ignored. */
export function parseStack(stack: string | undefined): ClientErrorFrame[] {
    if (!stack) return [];
    const frames: ClientErrorFrame[] = [];
    for (const line of stack.split('\n')) {
        const match = CHROME.exec(line) ?? GECKO.exec(line);
        if (!match) continue;
        frames.push({
            function: (match[1] ?? '').trim() || '?',
            file: fileName(match[2] ?? ''),
            line: Number(match[3]),
            column: Number(match[4]),
        });
        if (frames.length >= MAX_FRAMES) break;
    }
    return frames;
}

const cleanMessage = (value: unknown): string => {
    const text = typeof value === 'string' ? value : value instanceof Error ? value.message : '';
    return text.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE);
};

/** Turns whatever was thrown (an Error, a string, anything) into a report. The page path is the pathname only. */
export function toReport(thrown: unknown, pathname: string): ClientErrorReport {
    const isError = thrown instanceof Error;
    return {
        message: cleanMessage(thrown) || 'Unknown error',
        type: isError ? thrown.name || 'Error' : 'NonError',
        path: pathname,
        frames: isError ? parseStack(thrown.stack) : [],
    };
}

let sent = 0;
const seen = new Set<string>();

/** For tests. */
export function resetErrorReporting(): void {
    sent = 0;
    seen.clear();
}

/** Sends one report, once per distinct error and at most MAX_REPORTS_PER_PAGE per page load. Never throws and never waits: reporting an error must not cause one. */
export function reportError(thrown: unknown): void {
    try {
        // UI-14: optional. Nothing leaves the browser until the visitor has agreed in the privacy banner.
        if (!diagnosticsAllowed()) return;
        if (sent >= MAX_REPORTS_PER_PAGE) return;
        const report = toReport(thrown, window.location.pathname);
        const key = `${report.type}|${report.message}|${report.frames[0]?.file ?? ''}:${report.frames[0]?.line ?? ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        sent += 1;
        void fetch(`${REST_URL}/client-errors`, {
            method: 'POST',
            keepalive: true,
            credentials: 'omit',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(report),
        }).catch(() => undefined);
    } catch {
        // Nothing to do: the error reporter is the last place that may fail loudly.
    }
}

/** Installs the window handlers once. Uncaught render errors in React 18 surface as window `error` events, so these two cover the page. */
export function installErrorReporting(target: Window = window): void {
    target.addEventListener('error', (event: ErrorEvent) => reportError(event.error ?? event.message));
    target.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => reportError(event.reason));
}
