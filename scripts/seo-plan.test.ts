// VER-06: the SEO plan must stay joined to the TODO: every work item it names exists as a row (open in TODO.md, or in TEST.md when only an owner action is left), and the three rows that overlap point at it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const adr = readFileSync('docs/decisions/0007-seo-prerender-plan.md', 'utf8');
const todo = readFileSync('TODO.md', 'utf8');
const test = readFileSync('TEST.md', 'utf8');
const rowIn = (text: string, id: any) => text.split(/\r?\n/).find((l: string) => l.startsWith('| ') && l.includes(`\`${id}\``));
const row = (id: string) => rowIn(todo, id);
// DES-01 (owner sign-off) and DEP-11 (domain) are owner-only now, so they live in TEST.md.
const anyRow = (id: string) => row(id) ?? rowIn(test, id);

describe('SEO plan (ADR 0007)', () => {
    it('names its four phases and the work items for them', () => {
        for (const phase of ['Phase 1', 'Phase 2', 'Phase 3', 'Phase 4']) expect(adr).toContain(phase);
        for (const id of ['FEAT-32', 'FEAT-33', 'FEAT-34', 'FEAT-35']) expect(adr).toContain(id);
    });

    it('every work item and dependency it names is a real row (open in TODO.md, or waiting for the owner in TEST.md)', () => {
        for (const id of ['FEAT-23', 'FEAT-32', 'FEAT-33', 'FEAT-34', 'FEAT-35', 'EDGE-26', 'NEW-41', 'NEW-77', 'DES-01', 'DEP-11', 'DEP-14']) {
            expect(anyRow(id), id).toBeDefined();
        }
    });

    it('the overlapping rows point at the plan', () => {
        for (const id of ['FEAT-23', 'EDGE-26', 'NEW-41']) expect(row(id), id).toContain('0007-seo-prerender-plan');
    });

    it('states the rules that matter: status codes, same content for bots and people, encoding', () => {
        expect(adr).toMatch(/410 Gone/);
        expect(adr).toMatch(/404/);
        expect(adr).toMatch(/same content a visitor sees/);
        expect(adr).toMatch(/<\/script><script>alert\(1\)<\/script>/);
    });

    it('does not claim anything is built', () => {
        expect(adr).toMatch(/nothing below is built yet/);
    });
});
