import i18n from '../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import JobCard from '../components/jobs/JobCard';
import CompareDialog, { type ComparedJob } from '../components/jobs/CompareDialog';
import Button from '../components/ui/Button';
import { DenseSelect } from '../components/ui/Field';
import SavedListBar, { savedListsSchema, type SavedLists, type SavedView } from '../components/jobs/SavedListBar';
import { Notice } from '../components/ui/States';
import { rest } from '../lib/api';
import { JobListSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import { useToast } from '../components/ui/Toast';
import useDocumentTitle from '../hooks/useDocumentTitle';
import type { Job } from '../types/api';
import Pagination from '../components/dashboard/Pagination';
import { SAVED_PAGE_SIZE, fetchSavedJobs, setJobSaved } from '../lib/jobs';

const MAX_COMPARED = 3;

const Saved = () => {
    useDocumentTitle(i18n.t('Việc làm đã lưu'));
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);
    // NEW-156: the list on screen is what says which jobs are saved, so this page does not load the ids as `useSavedJobs` does.
    const toast = useToast();
    // Removals still being sent: their hearts are empty, and a second click waits for the answer.
    const [leaving, setLeaving] = useState<Set<number>>(() => new Set());
    // NEW-161: kept here and nowhere else (no address, no storage). It outlives the page of the list, so jobs on different pages can be compared.
    const [picks, setPicks] = useState<ComparedJob[]>([]);
    const [comparing, setComparing] = useState(false);

    const [view, setView] = useState<SavedView>(null);
    const [lists, setLists] = useState<SavedLists | null>(null);
    const [listError, setListError] = useState('');

    // The page still works without the lists; only the organising controls are missing.
    const loadLists = useCallback(
        () =>
            rest('/me/saved-lists', { schema: savedListsSchema }).then((result) => {
                setLists(result.ok && result.data ? result.data : null);
                setListError(result.ok ? '' : result.message || i18n.t('Không tải được danh sách của bạn.'));
            }),
        [],
    );

    useEffect(() => { void loadLists(); }, [loadLists]);

    const togglePick = (job: Job) => {
        const id = Number(job.id);
        setPicks((current) =>
            current.some((pick) => pick.id === id) ? current.filter((pick) => pick.id !== id) : [...current, { id, title: job.title, company: job.company }],
        );
    };

    // Only the newest read of the list may write: an older answer could show another page, or bring back a job that was just removed.
    const latest = useRef(0);
    const waiting = useRef(false); // a read that shows the skeleton is still unanswered
    const shown = useRef({ page, view });

    const read = useCallback(async (quietly: boolean) => {
        const request = ++latest.current;
        const { page, view } = shown.current;
        // A quiet refill that overtakes a visible load has to finish its job.
        const visible = !quietly || waiting.current;
        if (visible) {
            waiting.current = true;
            setError('');
            setJobs(null);
        }
        const result = await fetchSavedJobs(page, view);
        if (request !== latest.current) return;
        waiting.current = false;
        if (result.ok) {
            // Step back when the last card of the last page has gone.
            if (result.jobs.length === 0 && page > 1) setPage(page - 1);
            else {
                setJobs(result.jobs);
                setTotal(result.total);
            }
        } else if (visible) {
            setJobs([]);
            setError(result.message || i18n.t('Không tải được việc làm đã lưu.'));
        }
    }, []);

    useEffect(() => {
        shown.current = { page, view };
        void read(false);
    }, [page, view, read]);

    const load = () => void read(false);
    // After an unsave the page is one short: drop the card at once, then refill the page quietly.
    const refill = () => read(true);

    const move = async (jobId: number, listId: number | null) => {
        const result = await rest(`/me/saved-lists/jobs/${jobId}`, { method: 'PUT', body: { listId } });
        setListError(result.ok ? '' : result.message || i18n.t('Không chuyển được việc làm.'));
        if (!result.ok) return;
        await Promise.all([refill(), loadLists()]);
    };

    const changeView = (next: SavedView) => {
        setView(next);
        setPage(1);
    };

    const removed = (id: number) => {
        setJobs((current) => (current ?? []).filter((entry) => Number(entry.id) !== id));
        setTotal((count) => Math.max(0, count - 1));
        setPicks((current) => current.filter((pick) => pick.id !== id));
        void refill();
        void loadLists();
    };

    const unsave = async (id: number) => {
        if (leaving.has(id)) return;
        setLeaving((current) => new Set(current).add(id));
        const result = await setJobSaved(id, false);
        // If the server lists the job again later it is saved again, so nothing is remembered.
        setLeaving((current) => new Set([...current].filter((other) => other !== id)));
        if (!result.ok) return toast(result.message || i18n.t('Không thể cập nhật việc làm đã lưu.'), 'error');
        removed(id);
        toast(i18n.t('Đã bỏ lưu việc làm'));
    };

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <h1 className="text-4xl md:text-5xl">{i18n.t('Việc làm đã lưu')}</h1>
            {jobs && !error && <p className="tnum mt-2 text-muted">{total}{' '}{i18n.t('việc làm')}</p>}

            <div className="mt-6 max-w-4xl">
                {lists && <SavedListBar data={lists} view={view} onView={changeView} onChanged={async () => { await Promise.all([loadLists(), refill()]); }} />}
                {listError && <Notice className="mb-4">{listError}</Notice>}
                {jobs && !error && (total > 1 || picks.length > 0) && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <p role="status" className="text-sm text-muted">
                            {picks.length === 0 ? i18n.t('Chọn 2 hoặc 3 việc làm để so sánh.') : i18n.t('Đã chọn {{v0}}/{{v1}} việc làm.', { v0: picks.length, v1: MAX_COMPARED })}
                        </p>
                        <div className="flex gap-2">
                            {picks.length > 0 && (
                                <Button variant="ghost" onClick={() => setPicks([])}>
                                    {i18n.t('Bỏ chọn')}
                                </Button>
                            )}
                            <Button variant="secondary" disabled={picks.length < 2} onClick={() => setComparing(true)}>
                                {i18n.t('So sánh (')}{picks.length})
                            </Button>
                        </div>
                    </div>
                )}
                {jobs === null ? <JobListSkeleton count={3} /> : error ? (
                    <ErrorState message={error} onRetry={load} className="rounded-card border border-line bg-surface" />
                ) : jobs.length === 0 && view !== null ? (
                    <EmptyState icon={Bookmark} title={i18n.t('Danh sách này đang trống')} action={<Button onClick={() => changeView(null)}>{i18n.t('Xem tất cả việc đã lưu')}</Button>} className="rounded-card border border-line bg-surface">
                        {i18n.t('Ở mục “Tất cả”, chọn danh sách cho một việc làm để chuyển vào đây.')}
                    </EmptyState>
                ) : jobs.length === 0 ? (
                    <EmptyState icon={Bookmark} title={i18n.t('Chưa lưu việc làm nào')} action={<Button as={Link} to="/jobs">{i18n.t('Tìm việc làm')}</Button>} className="rounded-card border border-line bg-surface">
                        {i18n.t('Nhấn biểu tượng đánh dấu trên mỗi tin để lưu lại và xem sau.')}
                    </EmptyState>
                ) : (
                    <ul className="flex flex-col gap-3">
                        {jobs.map((job) => {
                            const picked = picks.some((pick) => pick.id === Number(job.id));
                            return (
                                <li key={job.id}>
                                    <JobCard headingLevel={2} job={job} saved={!leaving.has(Number(job.id))} onToggleSave={(item) => void unsave(Number(item.id))} />
                                    {lists && lists.lists.length > 0 && (
                                        <label className="mr-3 inline-flex min-h-11 max-w-full items-center gap-2 px-2 text-sm font-semibold">
                                            {i18n.t('Danh sách')}<span className="sr-only">: {job.title}</span>
                                            <DenseSelect className="min-h-11 min-w-0" value={job.list_id ?? ''} onChange={(event) => void move(Number(job.id), event.target.value ? Number(event.target.value) : null)}>
                                                <option value="">{i18n.t('Chưa phân loại')}</option>
                                                {lists.lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
                                            </DenseSelect>
                                        </label>
                                    )}
                                    {(total > 1 || picked) && (
                                        <label className="inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold">
                                            <input
                                                type="checkbox"
                                                className="size-5 accent-ink focus-ring disabled:opacity-60"
                                                checked={picked}
                                                disabled={!picked && picks.length >= MAX_COMPARED}
                                                onChange={() => togglePick(job)}
                                            />
                                            {i18n.t('So sánh')}<span className="sr-only">: {job.title}</span>
                                        </label>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
                {jobs && !error && <Pagination page={page} pageSize={SAVED_PAGE_SIZE} total={total} onPage={setPage} />}
            </div>
            {comparing && <CompareDialog picks={picks} onClose={() => setComparing(false)} />}
        </div>
    );
};

export default Saved;
