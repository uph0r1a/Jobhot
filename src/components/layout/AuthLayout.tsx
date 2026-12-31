import i18n from '../../i18n';
import { useEffect, useRef, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import Logo from '../ui/Logo';
import SkipLink from '../ui/SkipLink';

/**
 * One split frame for login, register and password reset (UI-10): a dark brand band on the left from 1024 px, the form on the cream
 * ground on the right. Below 1024 px the band is gone and the logo sits above the form. The form is not boxed in a second card.
 */
interface AuthCardProps {
    title: string;
    subtitle?: string;
    children?: ReactNode;
    footer?: ReactNode;
    wide?: boolean;
}

export const AuthCard = ({ title, subtitle, children, footer, wide = false }: AuthCardProps) => (
    <div className={`mx-auto w-full ${wide ? 'max-w-xl' : 'max-w-md'}`}>
        <h1 className="text-[32px] sm:text-[34px]">{title}</h1>
        {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-muted">{subtitle}</p>}
        {children && <div className="mt-7">{children}</div>}
        {footer && <p className="mt-8 text-[15px] text-muted">{footer}</p>}
    </div>
);

interface AuthResultProps {
    tone: 'success' | 'failure';
    title: string;
    children?: ReactNode;
    actions: ReactNode;
}

/**
 * The end of a flow: a big mark, a heading and the next action. Focus moves to the heading when it appears, so a keyboard or screen
 * reader user lands on the outcome; a failure is announced as an alert, a success as a status.
 */
export const AuthResult = ({ tone, title, children, actions }: AuthResultProps) => {
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => heading.current?.focus(), []);
    const Icon = tone === 'success' ? CheckCircle2 : XCircle;

    return (
        <div className="mx-auto w-full max-w-md" role={tone === 'failure' ? 'alert' : 'status'}>
            <span className={`flex size-14 items-center justify-center rounded-full ${tone === 'success' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                <Icon className="size-8" aria-hidden="true" />
            </span>
            <h1 ref={heading} tabIndex={-1} className="mt-6 text-[32px] outline-none sm:text-[34px]">
                {title}
            </h1>
            {children && <div className="mt-2 text-[15px] leading-relaxed text-muted">{children}</div>}
            <div className="mt-8 flex flex-col gap-3">{actions}</div>
        </div>
    );
};

const POINTS = ['Việc làm được duyệt trước khi hiển thị', 'Ứng tuyển một lần chạm bằng CV đã lưu', 'Nhà tuyển dụng đăng tin và nhận hồ sơ ngay'];

const AuthLayout = () => (
    <div className="min-h-dvh bg-cream lg:grid lg:grid-cols-[5fr_6fr]">
        <SkipLink />
        <aside aria-label={i18n.t('Giới thiệu JobHot')} className="hidden flex-col justify-between bg-band p-12 text-on-band lg:flex xl:p-16">
            <Logo onDark />
            <div>
                <p className="font-display text-[40px] font-bold leading-[1.15] tracking-[-0.02em]">{i18n.t('Việc làm phù hợp, bắt đầu từ một lần đăng nhập.')}</p>
                <ul className="mt-8 flex flex-col gap-3 text-[16px]">
                    {POINTS.map((point) => (
                        <li key={point} className="flex items-start gap-3">
                            <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-ember" />
                            {i18n.t(point)}
                        </li>
                    ))}
                </ul>
            </div>
            <p className="text-sm">{i18n.t('JobHot · Nền tảng việc làm Việt Nam')}</p>
        </aside>
        <div className="flex min-h-dvh flex-col">
            <header className="px-page pt-6 lg:hidden">
                <Logo />
            </header>
            <main id="main" className="flex flex-1 items-start px-page py-10 sm:items-center lg:px-16">
                <Outlet />
            </main>
        </div>
    </div>
);

export default AuthLayout;
