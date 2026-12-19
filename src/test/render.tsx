import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppProviders from '../providers/AppProviders';

/** Renders inside a router and the app providers, so toasts show up in the DOM. */
export const renderApp = (ui: ReactElement) =>
    render(
        <MemoryRouter>
            <AppProviders>{ui}</AppProviders>
        </MemoryRouter>,
    );
