import i18n from '../i18n';
import { useCallback, useEffect, useState } from 'react';
import { rest } from '../lib/api';
import type { z } from '../lib/zod';

type Query = Record<string, string | number | boolean | null | undefined>;

interface RestState<T> {
    /** The last successful answer. It stays while the next request is in flight, so paged lists do not flash empty. */
    data: T | undefined;
    loading: boolean;
    /** Why the CURRENT request failed ('' while loading or after success). */
    error: string;
    reload: () => void;
}

interface Settled<T> {
    key: string;
    data: T | undefined;
    error: string;
}

/**
 * GET a REST route and keep it in state. Re-runs when the path or the query changes, ignores answers of requests that
 * were superseded (or whose component unmounted), and exposes `reload` for the retry button.
 * Pass `null` as the path to stay idle.
 *
 * State is only written when a request settles (never synchronously inside the effect); `loading` and `error` are derived
 * by comparing the settled request with the one that is current.
 */
export const useRest = <T>(path: string | null, schema: z.ZodMiniType<T>, query?: Query): RestState<T> => {
    const queryKey = JSON.stringify(query ?? {});
    const [nonce, setNonce] = useState(0);
    const [settled, setSettled] = useState<Settled<T> | null>(null);

    const requestKey = path === null ? null : `${path}?${queryKey}#${nonce}`;

    useEffect(() => {
        if (path === null || requestKey === null) return undefined;

        const controller = new AbortController();
        void rest(path, { schema, query: JSON.parse(queryKey) as Query, signal: controller.signal }).then((result) => {
            if (controller.signal.aborted) return;

            setSettled((previous) => ({
                key: requestKey,
                data: result.ok ? result.data : previous?.data,
                error: result.ok ? '' : result.message || i18n.t('Không tải được dữ liệu.'),
            }));
        });

        return () => controller.abort();
    }, [path, schema, queryKey, requestKey]);

    const reload = useCallback(() => setNonce((value) => value + 1), []);

    const current = settled !== null && settled.key === requestKey;
    return { data: settled?.data, loading: requestKey !== null && !current, error: current ? settled.error : '', reload };
};
