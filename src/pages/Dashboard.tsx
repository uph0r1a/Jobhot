import { useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutDashboard, Users, ClipboardList, FolderTree, MessageSquare, Star, ScrollText } from 'lucide-react';
import DashboardShell, { type DashboardTab } from '../components/dashboard/DashboardShell';
import OverviewTab, { type AdminTabId } from '../components/admin/OverviewTab';
import UsersTab from '../components/admin/UsersTab';
import JobsTab from '../components/admin/JobsTab';
import CategoriesTab from '../components/admin/CategoriesTab';
import MessagesTab from '../components/admin/MessagesTab';
import RatingsTab from '../components/admin/RatingsTab';
import AuditTab from '../components/admin/AuditTab';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useRest } from '../hooks/useRest';
import { signOut, useSession } from '../lib/auth';
import type { AdminStatsDto } from '../types/rest';

const TABS: DashboardTab<AdminTabId>[] = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'users', label: 'Quản lý người dùng', shortLabel: 'Người dùng', icon: Users },
    { id: 'jobs', label: 'Quản lý bài đăng', shortLabel: 'Bài đăng', icon: ClipboardList },
    { id: 'categories', label: 'Quản lý danh mục', shortLabel: 'Danh mục', icon: FolderTree },
    { id: 'messages', label: 'Liên hệ', icon: MessageSquare },
    { id: 'ratings', label: 'Đánh giá', icon: Star },
    { id: 'audit', label: 'Nhật ký', icon: ScrollText },
];

/**
 * Administrator screen. Talks to the ASP.NET Core REST API (`/api/v1/admin/*`): lists are paged and filtered on the
 * server, every write reports what it did, and a rejected token sends the user back to the login page (see `rest`).
 */
const Dashboard = () => {
    useDocumentTitle('Quản trị');
    const navigate = useNavigate();
    const session = useSession();
    const [tab, setTab] = useState<AdminTabId>('overview');
    /** Bumped after every write so the counters (and the job list) refetch. */
    const [version, setVersion] = useState(0);
    const stats = useRest<AdminStatsDto>('/admin/stats', { v: version });

    const changed = () => setVersion((value) => value + 1);
    const logout = () => {
        signOut();
        void navigate('/login');
    };

    const panels: Record<AdminTabId, ReactElement> = {
        overview: <OverviewTab stats={stats.data} error={stats.error} onRetry={stats.reload} onTab={setTab} />,
        users: <UsersTab onChanged={changed} />,
        jobs: <JobsTab stats={stats.data} onChanged={changed} version={version} />,
        categories: <CategoriesTab onChanged={changed} />,
        messages: <MessagesTab />,
        ratings: <RatingsTab />,
        audit: <AuditTab />,
    };

    const chips = stats.data ? [`${stats.data.activeJobs} tin đang tuyển`, `${stats.data.totalUsers} người dùng`] : [];

    return (
        <DashboardShell
            portal="Quản trị viên"
            tabs={TABS}
            activeTab={tab}
            onTab={setTab}
            userName={session.name || 'Quản trị viên'}
            userSub={session.email || 'admin@jobhot.vn'}
            avatar={session.avatar}
            onLogout={logout}
            chips={chips}
        >
            {panels[tab]}
        </DashboardShell>
    );
};

export default Dashboard;
