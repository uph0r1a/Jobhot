import { renderToReadableStream } from 'react-dom/server.browser';
import { StaticRouter } from 'react-router-dom';
import { AppPages } from './routes';
export { routeMeta } from './routes/RouteMeta';

/** FEAT-33: one fixed page as HTML. No effects run, so nothing is fetched: data areas are in their loading state and no user data can appear. */
export const render = async (path: string): Promise<string> => {
    let failure: unknown;
    const stream = await renderToReadableStream(
        <StaticRouter location={path}>
            <AppPages />
        </StaticRouter>,
        // Large Suspense boundaries stay inline: React would otherwise move them with an inline script, which the CSP blocks.
        {
            progressiveChunkSize: Number.POSITIVE_INFINITY,
            onError: (error: unknown) => {
                failure ??= error;
            },
        },
    );
    await stream.allReady;
    if (failure) throw failure;
    return new Response(stream).text();
};
