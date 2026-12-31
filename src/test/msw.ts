import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';

export { http, HttpResponse, delay } from 'msw';

/**
 * PRAC-17: an MSW server for one test file. It intercepts real requests, so the app's own fetch code runs unchanged; an unhandled request fails
 * the test. Give handlers per test with `server.use(...)`; paths start with `*` because the app may call an absolute or a relative address.
 */
export const startMswServer = () => {
    const server = setupServer();
    beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
    afterEach(() => server.resetHandlers());
    afterAll(() => server.close());
    return server;
};
