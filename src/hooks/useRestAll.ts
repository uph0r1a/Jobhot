import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { restAll } from '../lib/api';
import type { z } from '../lib/zod';

interface Settled<T> {
    path: string;
    data: T[] | undefined;
    error: string;
}

/** Every row of a paged list (see `restAll`), kept in state: for a drop-down. Pass `null` to stay idle. `data` is undefined until the first answer. */
export const useRestAll = <T>(path: string | null, schema: z.ZodMiniType<T>): { data: T[] | undefined; error: string } => {
    const [settled, setSettled] = useState<Settled<T> | null>(null);

    useEffect(() => {
        if (path === null) return undefined;

        const controller = new AbortController();
        void restAll(path, schema, { signal: controller.signal }).then((result) => {
            if (controller.signal.aborted) return;
            setSettled({ path, data: result.ok ? result.data : undefined, error: result.ok ? '' : result.message || i18n.t('Không tải được dữ liệu.') });
        });

        return () => controller.abort();
    }, [path, schema]);

    return settled?.path === path ? { data: settled.data, error: settled.error } : { data: undefined, error: '' };
};
