import { useEffect, useState } from 'react';
import { restAll } from '../lib/api';

interface Settled<T> {
    path: string;
    data: T[] | undefined;
    error: string;
}

/** Every row of a paged list (see `restAll`), kept in state: for a drop-down. Pass `null` to stay idle. `data` is undefined until the first answer. */
export const useRestAll = <T>(path: string | null): { data: T[] | undefined; error: string } => {
    const [settled, setSettled] = useState<Settled<T> | null>(null);

    useEffect(() => {
        if (path === null) return undefined;

        const controller = new AbortController();
        void restAll<T>(path, { signal: controller.signal }).then((result) => {
            if (controller.signal.aborted) return;
            setSettled({ path, data: result.ok ? result.data : undefined, error: result.ok ? '' : result.message || 'Không tải được dữ liệu.' });
        });

        return () => controller.abort();
    }, [path]);

    return settled?.path === path ? { data: settled.data, error: settled.error } : { data: undefined, error: '' };
};
