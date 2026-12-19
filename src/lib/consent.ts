// The visitor's privacy choice (UI-14). JobHot sets no tracking or advertising cookies and loads no third-party script. What it stores in the browser (the login session,
// the theme) is strictly necessary and needs no consent. The one optional thing is the browser error report (DEP-22): an uncaught error is sent to our own API.
// It is OFF until the visitor says yes, and the choice is kept here, in localStorage, with its date, so it can be shown and changed later.
import { useSyncExternalStore } from 'react';

export const CONSENT_KEY = 'jobhot.consent';
/** Raise when the wording or the purposes change: an older choice is then asked again. */
export const CONSENT_VERSION = 1;

export interface ConsentChoice {
    v: number;
    /** Optional browser error reports. */
    diagnostics: boolean;
    /** ISO time of the choice. */
    at: string;
}

interface ConsentState {
    choice: ConsentChoice | null;
    /** True while the visitor has reopened the panel from the footer. */
    panelOpen: boolean;
}

const read = (): ConsentChoice | null => {
    try {
        const raw = localStorage.getItem(CONSENT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ConsentChoice>;
        if (parsed.v !== CONSENT_VERSION || typeof parsed.diagnostics !== 'boolean' || typeof parsed.at !== 'string') return null;
        return { v: parsed.v, diagnostics: parsed.diagnostics, at: parsed.at };
    } catch {
        return null;
    }
};

let state: ConsentState = { choice: read(), panelOpen: false };
const listeners = new Set<() => void>();

const emit = (next: ConsentState) => {
    state = next;
    listeners.forEach((listener) => listener());
};

export const getConsentState = (): ConsentState => state;

export const subscribeConsent = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/** Saves the choice and closes the panel. A browser that cannot store it (private mode) still honours it until the page is closed. */
export const setConsent = (diagnostics: boolean): void => {
    const choice: ConsentChoice = { v: CONSENT_VERSION, diagnostics, at: new Date().toISOString() };
    try {
        localStorage.setItem(CONSENT_KEY, JSON.stringify(choice));
    } catch {
        // kept in memory only
    }
    emit({ choice, panelOpen: false });
};

export const openConsentPanel = (): void => emit({ ...state, panelOpen: true });
export const closeConsentPanel = (): void => emit({ ...state, panelOpen: false });

/** True only after the visitor agreed to browser error reports. No answer counts as no. */
export const diagnosticsAllowed = (): boolean => state.choice?.diagnostics === true;

/** For tests: forget the choice and re-read storage. */
export const resetConsent = (): void => emit({ choice: read(), panelOpen: false });

export const useConsent = (): ConsentState => useSyncExternalStore(subscribeConsent, getConsentState, getConsentState);
