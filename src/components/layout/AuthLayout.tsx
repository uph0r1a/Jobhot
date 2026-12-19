import type { ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import Logo from '../ui/Logo';
import SkipLink from '../ui/SkipLink';

/** Shared frame for login / register / forgot-password: cream ground, logo, one white card. */
interface AuthCardProps {
    title: string;
    subtitle?: string;
    children: ReactNode;
    footer?: ReactNode;
    wide?: boolean;
}

export const AuthCard = ({ title, subtitle, children, footer, wide = false }: AuthCardProps) => (
    <div className={`mx-auto w-full ${wide ? 'max-w-xl' : 'max-w-md'}`}>
        <div className="rounded-[28px] border border-line bg-surface p-6 sm:p-9">
            <h1 className="text-[34px]">{title}</h1>
            {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-muted">{subtitle}</p>}
            <div className="mt-7">{children}</div>
        </div>
        {footer && <p className="mt-6 text-center text-[15px] text-muted">{footer}</p>}
    </div>
);

const AuthLayout = () => (
    <div className="flex min-h-screen flex-col bg-cream">
        <SkipLink />
        <header className="mx-auto w-full max-w-[1200px] px-4 pt-6 md:px-12">
            <Logo />
        </header>
        <main id="main" className="flex flex-1 items-start px-4 py-10 sm:items-center md:px-12">
            <Outlet />
        </main>
    </div>
);

export default AuthLayout;
