import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { clearSession } from '../lib/auth';

// jsdom does not implement the modal <dialog> API that components/ui/Dialog.tsx relies on.
if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
}

beforeEach(() => {
    localStorage.clear();
    clearSession(); // the session is kept in memory (SEC-10), so clearing storage alone no longer resets it
});

afterEach(() => {
    cleanup();
});

// FEAT-29: lists keep their filters in the address; one test must not start from another's.
afterEach(() => window.history.replaceState(null, '', '/'));
