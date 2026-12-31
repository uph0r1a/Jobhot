import i18n from '../../i18n';
import { Link } from 'react-router-dom';
import { cx } from '../../lib/format';

export const FlameMark = ({ className = 'size-[22px]' }: { className?: string }) => (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
        <path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z" className="fill-ember" />
    </svg>
);

interface LogoProps {
    to?: string;
    className?: string;
    textClassName?: string;
    onDark?: boolean;
}

const Logo = ({ to = '/', className, textClassName = 'text-2xl', onDark = false }: LogoProps) => (
    <Link to={to} aria-label={i18n.t('JobHot — trang chủ')} className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-md font-display font-bold tracking-[-0.02em] focus-ring', onDark ? 'text-on-band' : 'text-ink', textClassName, className)}>
        <FlameMark />
        JobHot
    </Link>
);

export default Logo;
