import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from './Toast';

const Raise = ({ message }: { message: string }) => {
    const toast = useToast();
    return (
        <button type="button" onClick={() => toast(message)}>
            {message}-button
        </button>
    );
};

const show = () =>
    render(
        <ToastProvider>
            <Raise message="Một" />
            <Raise message="Hai" />
        </ToastProvider>,
    );

const pass = (ms: number) => {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
};

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe('NEW-122: toast timers', () => {
    it('a second message is not erased early by the first one’s timer', () => {
        show();
        fireEvent.click(screen.getByText('Một-button'));
        pass(2000);
        fireEvent.click(screen.getByText('Hai-button'));
        pass(1500);
        expect(screen.queryByText('Một')).toBeNull();
        expect(screen.getByText('Hai')).toBeInTheDocument();
        pass(1999);
        expect(screen.getByText('Hai')).toBeInTheDocument();
        pass(1);
        expect(screen.queryByText('Hai')).toBeNull();
    });

    it('leaves no timer behind when the provider goes away', () => {
        const view = show();
        fireEvent.click(screen.getByText('Một-button'));
        fireEvent.click(screen.getByText('Hai-button'));
        expect(vi.getTimerCount()).toBe(2);
        view.unmount();
        expect(vi.getTimerCount()).toBe(0);
    });
});
