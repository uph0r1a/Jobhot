import SkipLink from '../ui/SkipLink';
import type { ReactNode } from 'react';
import { LogOut, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import Logo from '../ui/Logo';
import Avatar from '../ui/Avatar';
import Chip from '../ui/Chip';
import { cx } from '../../lib/format';

/**
 * Employer / admin frame: flat, solid, glass-free (direction.md §6). Sidebar on desktop,
 * a scrolling tab strip on phones. Tabs are plain buttons with aria-current.
 */
export interface DashboardTab<Id extends string = string> {
    id: Id;
    label: string;
    icon: LucideIcon;
}

interface DashboardShellProps<Id extends string> {
    portal: string;
    tabs: DashboardTab<Id>[];
    activeTab: Id;
    onTab: (id: Id) => void;
    chips?: string[];
    userName: string;
    userSub: string;
    avatar?: string | null;
    onLogout: () => void;
    children: ReactNode;
}

const DashboardShell = <Id extends string>({ portal, tabs, activeTab, onTab, chips = [], userName, userSub, avatar, onLogout, children }: DashboardShellProps<Id>) => {
    const active = tabs.find((tab) => tab.id === activeTab);

    return (
        <div className="flex min-h-screen flex-col bg-cream lg:h-screen lg:flex-row lg:overflow-hidden">
            <SkipLink />
            <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface lg:flex">
                <div className="border-b border-line px-5 py-5">
                    <Logo />
                    <p className="mt-1 text-xs text-muted">{portal}</p>
                </div>

                <nav aria-label={portal} className="flex-1 space-y-1 overflow-y-auto p-3">
                    {tabs.map(({ id, label, icon: Icon }) => (
                        <button key={id} type="button" aria-current={activeTab === id ? 'page' : undefined} onClick={() => onTab(id)} className={cx('flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-sm font-semibold focus-ring', activeTab === id ? 'bg-ink text-cream' : 'text-ink hover:bg-sunken')}>
                            <Icon className="size-5" aria-hidden="true" />{label}
                        </button>
                    ))}
                </nav>

                <div className="border-t border-line p-3">
                    <div className="flex items-center gap-3 px-2 py-2">
                        <Avatar name={userName} src={avatar} />
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold">{userName}</p>
                            <p className="truncate text-xs text-muted">{userSub}</p>
                        </div>
                    </div>
                    <button type="button" onClick={onLogout} className="mt-1 flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-sm font-semibold text-danger hover:bg-danger-soft focus-ring">
                        <LogOut className="size-5" aria-hidden="true" />Đăng xuất
                    </button>
                </div>
            </aside>

            <div className="flex min-w-0 flex-1 flex-col lg:overflow-hidden">
                <header className="border-b border-line bg-surface">
                    <div className="flex items-center justify-between gap-3 px-4 py-3 lg:hidden">
                        <Logo textClassName="text-xl" />
                        <button type="button" onClick={onLogout} aria-label="Đăng xuất" className="flex size-11 items-center justify-center rounded-control text-danger hover:bg-danger-soft focus-ring"><LogOut className="size-5" aria-hidden="true" /></button>
                    </div>

                    <nav aria-label={portal} className="flex gap-1 overflow-x-auto px-3 pb-3 lg:hidden">
                        {tabs.map(({ id, label, icon: Icon }) => (
                            <button key={id} type="button" aria-current={activeTab === id ? 'page' : undefined} onClick={() => onTab(id)} className={cx('flex min-h-11 shrink-0 items-center gap-2 rounded-control px-3.5 text-sm font-semibold focus-ring', activeTab === id ? 'bg-ink text-cream' : 'text-ink hover:bg-sunken')}>
                                <Icon className="size-4" aria-hidden="true" />{label}
                            </button>
                        ))}
                    </nav>

                    {/* The heading of the page on a phone, where the visible one below is hidden (UI-16: every page has an h1). */}
                    <h1 className="sr-only lg:hidden">{active?.label}</h1>
                    <div className="hidden items-center justify-between gap-4 px-6 py-4 lg:flex">
                        <div>
                            <p className="text-xs text-muted">{portal}</p>
                            <h1 className="mt-0.5 font-sans text-xl tracking-normal">{active?.label}</h1>
                        </div>
                        <div className="flex items-center gap-2">
                            {chips.map((chip) => <Chip key={chip} tone="sunken">{chip}</Chip>)}
                            <Link to="/" className="ml-2 rounded-md text-sm font-semibold text-ember-deep underline-offset-4 hover:underline focus-ring">Xem trang chủ</Link>
                        </div>
                    </div>
                </header>

                <main id="main" className="flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
            </div>
        </div>
    );
};

export default DashboardShell;
