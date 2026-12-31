import i18n from '../i18n';
import { useCallback, useEffect, useState } from 'react';
import { rest } from '../lib/api';
import * as schemas from '../lib/apiSchemas';
import { useSession } from '../lib/auth';
import { MAX_SAVED_SEARCHES, readSavedSearches, writeSavedSearches, type SavedSearch } from '../lib/savedSearches';

export interface SearchItem extends SavedSearch {
    /** Only searches kept on an account have an id, and only they can send alerts. */
    id?: number;
    alerts?: boolean;
}

/** A signed-in job seeker's searches live on the account (FEAT-15); everybody else's stay in this browser. */
export default function useSavedSearches() {
    const { isLoggedIn, role } = useSession();
    const remote = isLoggedIn && role === 'user';
    const [local, setLocal] = useState<SearchItem[]>(readSavedSearches);
    const [account, setAccount] = useState<SearchItem[]>([]);
    const [error, setError] = useState('');

    // state is set only in the answer's callback, never during the effect itself
    const reload = useCallback(
        () =>
            rest('/me/saved-searches', { schema: schemas.savedSearches }).then((result) => {
                if (result.ok && result.data) setAccount(result.data);
                else setError(result.message || i18n.t('Không tải được tìm kiếm đã lưu.'));
            }),
        [],
    );

    useEffect(() => {
        if (remote) void reload();
    }, [remote, reload]);

    const act = async (request: Promise<{ ok: boolean; message?: string }>) => {
        setError('');
        const result = await request;
        if (!result.ok) setError(result.message || i18n.t('Không lưu được. Vui lòng thử lại.'));
        await reload();
    };

    const keepLocal = (list: SearchItem[]) => {
        setLocal(list);
        setError(writeSavedSearches(list) ? '' : i18n.t('Trình duyệt không cho lưu, tìm kiếm này sẽ mất khi bạn đóng trang.'));
    };

    return {
        remote,
        items: remote ? account : local,
        error,
        save: (query: string, label: string, alerts = false) => {
            if (remote) return void act(rest('/me/saved-searches', { method: 'POST', body: { query, label: label.slice(0, 200), alerts } }));
            keepLocal([{ query, label }, ...local.filter((item) => item.query !== query)].slice(0, MAX_SAVED_SEARCHES));
        },
        setAlerts: (item: SearchItem, alerts: boolean) => void act(rest(`/me/saved-searches/${item.id}/alerts`, { method: 'PUT', body: { alerts } })),
        remove: (item: SearchItem) => {
            if (remote) return void act(rest(`/me/saved-searches/${item.id}`, { method: 'DELETE' }));
            keepLocal(local.filter((other) => other.query !== item.query));
        },
    };
}
