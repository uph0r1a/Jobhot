import i18n from '../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/auth';
import { useLoginPrompt } from '../providers/AppProviders';
import { useToast } from '../components/ui/Toast';
import { fetchAllSavedJobIds, setJobSaved } from '../lib/jobs';

interface ToggleOptions {
    onUnsaved?: (jobId: number) => void;
}

interface SavedJobs {
    savedIds: Set<number>;
    toggle: (jobId: number | string, options?: ToggleOptions) => Promise<void>;
    isSaved: (jobId: number | string) => boolean;
}

/** Saved-job ids for the signed-in user + an optimistic toggle that asks guests to sign in. */
const useSavedJobs = (): SavedJobs => {
    const { isLoggedIn } = useSession();
    const requireLogin = useLoginPrompt();
    const toast = useToast();
    const [savedIds, setSavedIds] = useState<Set<number>>(() => new Set());

    // BUG-07: what was clicked since sign-in wins over a list that was asked for before the click and arrives after it.
    const clicked = useRef(new Map<number, boolean>());
    const busy = useRef(new Set<number>());

    useEffect(() => {
        if (!isLoggedIn) {
            clicked.current.clear();
            setSavedIds(new Set());
            return undefined;
        }

        let cancelled = false;
        void fetchAllSavedJobIds().then((result) => {
            if (cancelled || !result.ok) return;
            const next = new Set(result.ids);
            clicked.current.forEach((saved, id) => (saved ? next.add(id) : next.delete(id)));
            setSavedIds(next);
        });

        return () => { cancelled = true; };
    }, [isLoggedIn]);

    const toggle = useCallback(async (jobId: number | string, { onUnsaved }: ToggleOptions = {}) => {
        if (!requireLogin(i18n.t('để lưu việc làm'))) return;

        const id = Number(jobId);
        if (busy.current.has(id)) return; // one request per job at a time, so replies cannot arrive out of order
        busy.current.add(id);
        const wasSaved = savedIds.has(id);
        const setTo = (saved: boolean) => setSavedIds((current) => {
            const next = new Set(current);
            if (saved) next.add(id); else next.delete(id);
            return next;
        });

        setTo(!wasSaved);
        clicked.current.set(id, !wasSaved);
        const result = await setJobSaved(id, !wasSaved);
        busy.current.delete(id);

        if (!result.ok) {
            setTo(wasSaved);
            // The list may still be loading: a failed click must not override what it says.
            clicked.current.delete(id);
            toast(result.message || i18n.t('Không thể cập nhật việc làm đã lưu.'), 'error');
            return;
        }

        if (wasSaved) onUnsaved?.(id);
        toast(wasSaved ? i18n.t('Đã bỏ lưu việc làm') : i18n.t('Đã lưu việc làm'));
    }, [requireLogin, savedIds, toast]);

    return { savedIds, toggle, isSaved: (jobId) => savedIds.has(Number(jobId)) };
};

export default useSavedJobs;
