import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { splitSkills } from './CandidateDialog';
import Avatar from '../ui/Avatar';
import { RouteErrorBoundary } from '../system/ErrorBoundary';
import { initials } from '../../lib/format';

afterEach(() => vi.restoreAllMocks());

describe('empty rows do not blank the employer dashboard (NEW-26)', () => {
    it('reads no skills as an empty list', () => {
        expect(splitSkills(null)).toEqual([]);
        expect(splitSkills(undefined)).toEqual([]);
    });

    it('draws an avatar for a missing name', () => {
        expect(() => initials(undefined)).not.toThrow();
        expect(() => initials(null as unknown as string)).not.toThrow();
        expect(() => render(<Avatar name={undefined} />)).not.toThrow();
    });

    it('shows an error page, not a blank one, when a page throws while drawing', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const Broken = (): never => {
            throw new TypeError("Cannot read properties of null (reading 'slice')");
        };
        const { container } = render(
            <MemoryRouter>
                <RouteErrorBoundary>
                    <Broken />
                </RouteErrorBoundary>
            </MemoryRouter>,
        );
        expect(container).not.toBeEmptyDOMElement();
        expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
    });
});
