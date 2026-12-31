import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PLANS, quote } from '../src/lib/billing';

const source = readFileSync('backend/src/JobHot.Application/Billing/BillingModels.cs', 'utf8');

it('shows the same plans the API charges for', () => {
    const server = [...source.matchAll(/new\("(\w+)", ([\d_]+), (\d+), (\d+)\)/g)].map((m) => [m[1], Number(m[2]!.replaceAll('_', '')), Number(m[3]), Number(m[4])]);
    expect(PLANS.map((p) => [p.name, p.price, p.credits, p.days])).toEqual(server);
});

it('quotes a year at 20% off, as the API does', () => {
    expect(source).toContain('price * 12 * 8 / 10');
    expect(quote(499_000, 1)).toBe(499_000);
    expect(quote(499_000, 12)).toBe(4_790_400);
});
