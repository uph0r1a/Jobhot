import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../lib/auth';
import { useLoginPrompt, useToast } from '../providers/AppProviders';
import { fetchSavedJobs, setJobSaved } from '../lib/jobs';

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

    useEffect(() => {
        if (!isLoggedIn) {
            setSavedIds(new Set());
            return undefined;
        }

        let cancelled = false;
        void fetchSavedJobs().then((result) => {
            if (!cancelled && result.ok) setSavedIds(new Set(result.jobs.map((job) => Number(job.id))));
        });

        return () => { cancelled = true; };
    }, [isLoggedIn]);

    const toggle = useCallback(async (jobId: number | string, { onUnsaved }: ToggleOptions = {}) => {
        if (!requireLogin('để lưu việc làm')) return;

        const id = Number(jobId);
        const wasSaved = savedIds.has(id);
        const setTo = (saved: boolean) => setSavedIds((current) => {
            const next = new Set(current);
            if (saved) next.add(id); else next.delete(id);
            return next;
        });

        setTo(!wasSaved);
        const result = await setJobSaved(id, !wasSaved);

        if (!result.ok) {
            setTo(wasSaved);
            toast(result.message || 'Không thể cập nhật việc làm đã lưu.', 'error');
            return;
        }

        if (wasSaved) onUnsaved?.(id);
        toast(wasSaved ? 'Đã bỏ lưu việc làm' : 'Đã lưu việc làm');
    }, [requireLogin, savedIds, toast]);

    return { savedIds, toggle, isSaved: (jobId) => savedIds.has(Number(jobId)) };
};

export default useSavedJobs;
