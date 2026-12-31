import i18n from '../i18n';
import { useState, type ReactElement } from 'react';
import { useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { LayoutDashboard, Users, ClipboardList, FolderTree, MessageSquare, Star, ScrollText, Flag } from 'lucide-react';
import DashboardShell, { type DashboardTab } from '../components/dashboard/DashboardShell';
import OverviewTab, { type AdminTabId } from '../components/admin/OverviewTab';
import UsersTab from '../components/admin/UsersTab';
import JobsTab from '../components/admin/JobsTab';
import CategoriesTab from '../components/admin/CategoriesTab';
import MessagesTab from '../components/admin/MessagesTab';
import RatingsTab from '../components/admin/RatingsTab';
import ReportsTab from '../components/admin/ReportsTab';
import AuditTab from '../components/admin/AuditTab';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useRest } from '../hooks/useRest';
import { signOut, useSession } from '../lib/auth';
import * as schemas from '../lib/apiSchemas';
import * as api from '../lib/api.generated';

const TABS: DashboardTab<AdminTabId>[] = [
    {
        id: 'overview',
        get label() {
            return i18n.t('Tổng quan');
        },
        icon: LayoutDashboard,
    },
    {
        id: 'users',
        get label() {
            return i18n.t('Quản lý người dùng');
        },
        get shortLabel() {
            return i18n.t('Người dùng');
        },
        icon: Users,
    },
    {
        id: 'jobs',
        get label() {
            return i18n.t('Quản lý bài đăng');
        },
        get shortLabel() {
            return i18n.t('Bài đăng');
        },
        icon: ClipboardList,
    },
    {
        id: 'categories',
        get label() {
            return i18n.t('Quản lý danh mục');
        },
        get shortLabel() {
            return i18n.t('Danh mục');
        },
        icon: FolderTree,
    },
    {
        id: 'messages',
        get label() {
            return i18n.t('Liên hệ');
        },
        icon: MessageSquare,
    },
    {
        id: 'ratings',
        get label() {
            return i18n.t('Đánh giá');
        },
        icon: Star,
    },
    {
        id: 'reports',
        get label() {
            return i18n.t('Báo cáo');
        },
        icon: Flag,
    },
    {
        id: 'audit',
        get label() {
            return i18n.t('Nhật ký');
        },
        icon: ScrollText,
    },
];

/**
 * Administrator screen. Talks to the ASP.NET Core REST API (`/api/v1/admin/*`): lists are paged and filtered on the
 * server, every write reports what it did, and a rejected token sends the user back to the login page (see `rest`).
 */
const Dashboard = () => {
    useDocumentTitle(i18n.t('Quản trị'));
    const navigate = useNavigate();
    const session = useSession();
    // FEAT-29: the open tab is in the address. Changing tab drops the previous list's filters and can be undone with Back.
    const [params, setParams] = useSearchParams();
    const tab = TABS.find((item) => item.id === params.get('tab'))?.id ?? 'overview';
    const setTab = (next: AdminTabId) => {
        if (next !== tab) setParams(next === 'overview' ? {} : { tab: next });
    };
    /** Bumped after every write so the counters (and the job list) refetch. */
    const [version, setVersion] = useState(0);
    const stats = useRest('/admin/stats', schemas.adminStats, { v: version });
    // FEAT-18: administration needs two-step sign-in; the API refuses until it is on.
    const twoFactor = useRest('/me/account/2fa', api.twoFactorStatusDto);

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
        reports: <ReportsTab onChanged={changed} />,
        audit: <AuditTab />,
    };

    const chips = stats.data ? [i18n.t('{{v0}} tin đang tuyển', { v0: stats.data.openJobs }), i18n.t('{{v0}} người dùng', { v0: stats.data.totalUsers })] : [];

    if (twoFactor.data?.required && !twoFactor.data.enabled) return <Navigate to="/settings" replace />;

    return (
        <DashboardShell
            portal={i18n.t('Quản trị viên')}
            tabs={TABS}
            activeTab={tab}
            onTab={setTab}
            userName={session.name || i18n.t('Quản trị viên')}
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
