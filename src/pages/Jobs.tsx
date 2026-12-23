import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, X, SearchX, Briefcase } from 'lucide-react';
import SearchBar from '../components/jobs/SearchBar';
import JobCard from '../components/jobs/JobCard';
import Button from '../components/ui/Button';
import Chip from '../components/ui/Chip';
import Dialog from '../components/ui/Dialog';
import { Checkbox, TextField } from '../components/ui/Field';
import { JobListSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../components/ui/States';
import useSavedJobs from '../hooks/useSavedJobs';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { cleanQuery, isPublicJob } from '../lib/format';
import type { Job } from '../types/api';
import { fetchJobs } from '../lib/jobs';

const PAGE_SIZE = 10;
type FilterParam = 'type' | 'level' | 'category';
type Selected = Record<FilterParam, string[]>;

const GROUPS: ReadonlyArray<{ param: FilterParam; title: string; field: 'work_type' | 'level' | 'category_name' }> = [
    { param: 'type', title: 'Hình thức', field: 'work_type' },
    { param: 'level', title: 'Cấp bậc', field: 'level' },
    { param: 'category', title: 'Ngành nghề', field: 'category_name' },
];

const readList = (params: URLSearchParams, key: string): string[] => [...new Set([...params.getAll(`${key}[]`), ...params.getAll(key).flatMap((value) => value.split('|'))].filter(Boolean))];

interface FilterGroupsProps {
    options: Record<FilterParam, string[]>;
    selected: Selected;
    onToggle: (param: FilterParam, value: string) => void;
    idPrefix: string;
}

const FilterGroups = ({ options, selected, onToggle, idPrefix }: FilterGroupsProps) => (
    <div className="flex flex-col gap-6">
        {GROUPS.map(({ param, title }) => {
            const list = options[param];
            if (list.length === 0) return null;

            return (
                <fieldset key={param}>
                    <legend className="mb-1.5 text-sm font-bold">{title}</legend>
                    {list.map((value) => (
                        <Checkbox key={value} label={value} checked={selected[param].includes(value)} onChange={() => onToggle(param, value)} id={`${idPrefix}-${param}-${value}`} />
                    ))}
                </fieldset>
            );
        })}
    </div>
);

const Jobs = () => {
    useDocumentTitle('Việc làm');
    const [params, setParams] = useSearchParams();
    const { toggle, isSaved } = useSavedJobs();

    const keyword = params.get('keyword') ?? '';
    const location = params.get('location') ?? '';
    const selected: Selected = { type: readList(params, 'type'), level: readList(params, 'level'), category: readList(params, 'category') };

    const [draftKeyword, setDraftKeyword] = useState(keyword);
    const [draftLocation, setDraftLocation] = useState(location);
    const [jobs, setJobs] = useState<Job[] | null>(null);
    const [error, setError] = useState('');
    const [visible, setVisible] = useState(PAGE_SIZE);
    const [sheet, setSheet] = useState<{ location: string; keyword: string; selected: Selected } | null>(null);
    const openSheet = () => setSheet({ location: draftLocation, keyword: draftKeyword, selected });

    // Keep the inputs in step with the URL (back/forward, chip removal, links from the landing page).
    useEffect(() => {
        setDraftKeyword(keyword);
        setDraftLocation(location);
    }, [keyword, location]);

    const activeRequest = useRef<AbortController | null>(null);
    const load = useCallback(async () => {
        activeRequest.current?.abort();
        const request = new AbortController();
        activeRequest.current = request;
        setError('');
        setJobs(null);
        const result = await fetchJobs({ keyword, location }, request.signal);
        if (request.signal.aborted) return;

        if (result.ok) setJobs(result.jobs.filter(isPublicJob));
        else {
            setJobs([]);
            setError(result.message || 'Không tải được danh sách việc làm.');
        }
    }, [keyword, location]);

    useEffect(() => {
        void load();
        return () => activeRequest.current?.abort();
    }, [load]);
    useEffect(() => {
        setVisible(PAGE_SIZE);
    }, [params]);

    const update = (changes: Record<string, string | string[]>) => {
        const next = new URLSearchParams(params);
        Object.entries(changes).forEach(([key, value]) => {
            next.delete(key);
            if (Array.isArray(value)) {
                next.delete(`${key}[]`);
                value.forEach((item) => next.append(`${key}[]`, item));
            } else if (value) next.set(key, value);
        });
        setParams(next, { replace: true });
    };

    const submitSearch = () => update({ keyword: cleanQuery(draftKeyword), location: cleanQuery(draftLocation) });

    const toggleFilter = (param: FilterParam, value: string) => {
        const list = selected[param];
        update({ [param]: list.includes(value) ? list.filter((item) => item !== value) : [...list, value] });
    };

    // Facet options come from the loaded jobs (plus anything already selected, so a chip can always be removed).
    const options = useMemo(() => {
        const result: Record<FilterParam, string[]> = { type: [], level: [], category: [] };
        GROUPS.forEach(({ param, field }) => {
            const counts = new Map<string, number>();
            (jobs ?? []).forEach((job) => job[field] && counts.set(job[field], (counts.get(job[field]) ?? 0) + 1));
            selected[param].forEach((value) => !counts.has(value) && counts.set(value, 0));
            result[param] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi')).map(([value]) => value);
        });
        return result;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `selected` is derived from `params`
    }, [jobs, params]);

    const results = useMemo(
        () => (jobs ?? []).filter((job) => GROUPS.every(({ param, field }) => selected[param].length === 0 || selected[param].includes(job[field] ?? ''))),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `selected` is derived from `params`
        [jobs, params],
    );

    const activeChips = [
        ...(keyword ? [{ key: 'keyword', label: `“${keyword}”`, remove: () => update({ keyword: '' }) }] : []),
        ...(location ? [{ key: 'location', label: location, remove: () => update({ location: '' }) }] : []),
        ...GROUPS.flatMap(({ param }) => selected[param].map((value) => ({ key: `${param}-${value}`, label: value, remove: () => toggleFilter(param, value) }))),
    ];

    const clearAll = () => setParams({}, { replace: true });

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <h1 className="mb-5 text-4xl md:mb-6 md:text-5xl">Việc làm</h1>

            <SearchBar
                keyword={draftKeyword}
                location={draftLocation}
                onKeywordChange={setDraftKeyword}
                onLocationChange={setDraftLocation}
                onSubmit={submitSearch}
                hideLocationOnMobile
                className="max-md:hidden"
            />

            <div className="flex gap-3 lg:hidden md:mt-4">
                <form
                    role="search"
                    onSubmit={(event) => {
                        event.preventDefault();
                        submitSearch();
                    }}
                    className="flex-1 md:hidden"
                >
                    <label className="sr-only" htmlFor="mobile-keyword">
                        Từ khoá
                    </label>
                    <input
                        id="mobile-keyword"
                        type="search"
                        value={draftKeyword}
                        onChange={(event) => setDraftKeyword(event.target.value)}
                        placeholder="Vị trí, kỹ năng"
                        enterKeyHint="search"
                        className="h-12 w-full rounded-control border-2 border-ink bg-surface px-4 text-base placeholder:text-muted focus-ring"
                    />
                </form>
                <Button variant="outline" size="lg" className="h-12 border-2" onClick={openSheet}>
                    <SlidersHorizontal className="size-4" aria-hidden="true" />
                    Lọc <span className="hidden md:inline">việc làm</span>
                </Button>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2 text-sm text-muted">
                {activeChips.length > 0 && <span>Đang lọc:</span>}
                {activeChips.map((chip) => (
                    <button key={chip.key} type="button" onClick={chip.remove} aria-label={`Bỏ lọc ${chip.label}`} className="rounded-pill focus-ring">
                        <Chip tone="ember" className="gap-1.5 hover:brightness-95">
                            {chip.label}
                            <X className="size-3.5" aria-hidden="true" />
                        </Chip>
                    </button>
                ))}
                {activeChips.length > 0 && (
                    <button type="button" onClick={clearAll} className="rounded-md px-1 font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">
                        Xóa tất cả
                    </button>
                )}
                <span className="tnum ml-auto" aria-live="polite">
                    {jobs === null || error ? '' : `${results.length} kết quả`}
                </span>
            </div>

            <div className="mt-6 grid items-start gap-6 lg:grid-cols-[240px_1fr]">
                <aside aria-label="Bộ lọc" className="hidden rounded-card border border-line bg-surface p-5 lg:block">
                    <FilterGroups options={options} selected={selected} onToggle={toggleFilter} idPrefix="side" />
                    {GROUPS.every(({ param }) => options[param].length === 0) && <p className="text-sm text-muted">Không có bộ lọc cho kết quả này.</p>}
                </aside>

                <section aria-label="Kết quả tìm kiếm">
                    {jobs === null ? (
                        <JobListSkeleton />
                    ) : error ? (
                        <ErrorState message={error} onRetry={load} className="rounded-card border border-line bg-surface" />
                    ) : results.length === 0 ? (
                        <EmptyState
                            icon={activeChips.length ? SearchX : Briefcase}
                            title={activeChips.length ? 'Không tìm thấy việc phù hợp' : 'Chưa có tin tuyển dụng'}
                            action={
                                activeChips.length > 0 && (
                                    <Button variant="outline" onClick={clearAll}>
                                        Xóa bộ lọc
                                    </Button>
                                )
                            }
                            className="rounded-card border border-line bg-surface"
                        >
                            {activeChips.length ? 'Thử đổi từ khoá hoặc bỏ bớt bộ lọc để xem thêm kết quả.' : 'Việc làm mới sẽ xuất hiện ở đây.'}
                        </EmptyState>
                    ) : (
                        <>
                            <ul className="flex flex-col gap-3">
                                {results.slice(0, visible).map((job) => (
                                    <li key={job.id}>
                                        <JobCard headingLevel={2} job={job} saved={isSaved(job.id)} onToggleSave={(item) => toggle(item.id)} />
                                    </li>
                                ))}
                            </ul>
                            {results.length > visible && (
                                <div className="mt-6 text-center">
                                    <Button variant="outline" size="lg" onClick={() => setVisible((count) => count + PAGE_SIZE)}>
                                        Xem thêm ({results.length - visible})
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </section>
            </div>

            {sheet && (
                <Dialog variant="sheet" size="md" title="Bộ lọc" onClose={() => setSheet(null)}>
                    <div className="flex flex-col gap-6">
                        <TextField label="Từ khoá" value={sheet.keyword} onChange={(event) => setSheet({ ...sheet, keyword: event.target.value })} />
                        <TextField label="Địa điểm" list="job-locations" placeholder="Toàn quốc" value={sheet.location} onChange={(event) => setSheet({ ...sheet, location: event.target.value })} />
                        <FilterGroups
                            options={options}
                            selected={sheet.selected}
                            onToggle={(param, value) => {
                                const list = sheet.selected[param];
                                setSheet({ ...sheet, selected: { ...sheet.selected, [param]: list.includes(value) ? list.filter((item) => item !== value) : [...list, value] } });
                            }}
                            idPrefix="sheet"
                        />
                        <div className="sticky -bottom-6 flex gap-3 border-t border-line bg-surface pb-6 pt-4">
                            <Button variant="outline" size="lg" className="flex-1" onClick={() => setSheet({ keyword: '', location: '', selected: { type: [], level: [], category: [] } })}>
                                Xóa tất cả
                            </Button>
                            <Button
                                size="lg"
                                className="flex-1"
                                onClick={() => {
                                    const keyword = cleanQuery(sheet.keyword),
                                        location = cleanQuery(sheet.location);
                                    setDraftKeyword(keyword);
                                    setDraftLocation(location);
                                    update({ ...sheet.selected, keyword, location });
                                    setSheet(null);
                                }}
                            >
                                Áp dụng
                            </Button>
                        </div>
                    </div>
                </Dialog>
            )}
        </div>
    );
};

export default Jobs;
