import type { LucideIcon } from 'lucide-react';
import { Users, ClipboardList, FolderTree, Briefcase, CheckCircle2, Clock3, Building2, Search, Send, ChevronRight } from 'lucide-react';
import { PageHead, Panel, StatCard, LinkButton, BarRow } from '../dashboard/kit';
import { ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import type { AdminStatsDto } from '../../types/rest';

export type AdminTabId = 'overview' | 'users' | 'jobs' | 'categories' | 'messages' | 'ratings' | 'audit';

interface OverviewTabProps {
    stats: AdminStatsDto | undefined;
    error: string;
    onRetry: () => void;
    onTab: (tab: AdminTabId) => void;
}

const OverviewTab = ({ stats, error, onRetry, onTab }: OverviewTabProps) => {
    if (error && !stats) return <ErrorState message={error} onRetry={onRetry} className="rounded-card border border-line bg-surface" />;
    if (!stats)
        return (
            <div className="space-y-4" role="status" aria-label="Đang tải">
                <Skeleton className="h-24" />
                <Skeleton className="h-64" />
            </div>
        );

    const cards = [
        { label: 'Tổng bài đăng', value: stats.totalJobs, icon: Briefcase },
        { label: 'Đang tuyển', value: stats.activeJobs, icon: CheckCircle2 },
        { label: 'Chờ duyệt', value: stats.pendingJobs, icon: Clock3 },
        { label: 'Tổng người dùng', value: stats.totalUsers, icon: Users },
        { label: 'Nhà tuyển dụng', value: stats.totalEmployers, icon: Building2 },
        { label: 'Người tìm việc', value: stats.totalSeekers, icon: Search },
        { label: 'Danh mục', value: stats.totalCategories, icon: FolderTree },
        { label: 'Lượt ứng tuyển', value: stats.totalApplications, icon: Send },
    ];
    const max = Math.max(...stats.categoryStats.map((c) => c.jobCount), 1);
    const quick: Array<{ tab: AdminTabId; label: string; sub: string; icon: LucideIcon }> = [
        { tab: 'users', label: 'Quản lý người dùng', sub: 'Xem, khóa, xóa tài khoản', icon: Users },
        { tab: 'jobs', label: 'Quản lý bài đăng', sub: stats.pendingJobs > 0 ? `${stats.pendingJobs} bài đang chờ duyệt` : 'Duyệt, đóng, xóa bài đăng', icon: ClipboardList },
        { tab: 'categories', label: 'Quản lý danh mục', sub: 'Thêm, sửa, xóa danh mục', icon: FolderTree },
    ];

    return (
        <>
            <PageHead title="Tổng quan" sub="Tình hình hệ thống." />
            <div className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
                {cards.map((card) => (
                    <StatCard key={card.label} {...card} />
                ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
                <Panel title="Bài đăng theo danh mục" action={<LinkButton onClick={() => onTab('categories')}>Xem tất cả</LinkButton>}>
                    {stats.categoryStats.length === 0 ? (
                        <p className="py-4 text-sm text-muted">Chưa có dữ liệu.</p>
                    ) : (
                        stats.categoryStats.slice(0, 7).map((c) => <BarRow key={c.name} label={c.name} value={c.jobCount} max={max} />)
                    )}
                </Panel>
                <Panel title="Thao tác nhanh">
                    <ul className="-mx-2">
                        {quick.map(({ tab, label, sub, icon: Icon }) => (
                            <li key={tab}>
                                <button type="button" onClick={() => onTab(tab)} className="flex min-h-14 w-full items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-sunken focus-ring">
                                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sunken">
                                        <Icon className="size-5" aria-hidden="true" />
                                    </span>
                                    <span className="flex-1">
                                        <span className="block text-sm font-bold">{label}</span>
                                        <span className="block text-xs text-muted">{sub}</span>
                                    </span>
                                    <ChevronRight className="size-4 text-muted" aria-hidden="true" />
                                </button>
                            </li>
                        ))}
                    </ul>
                </Panel>
            </div>
        </>
    );
};

export default OverviewTab;
