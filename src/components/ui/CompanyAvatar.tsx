import { useState } from 'react';
import { firstLetter, cx } from '../../lib/format';

type CompanyAvatarSize = 'sm' | 'md' | 'lg';

const SIZES: Record<CompanyAvatarSize, string> = { sm: 'size-9 text-sm rounded-[10px]', md: 'size-11 text-base rounded-xl', lg: 'size-16 text-2xl rounded-2xl' };

/** Company logo with an initial fallback (also used when the image fails to load). */
interface CompanyAvatarProps {
    name?: string;
    logo?: string | null;
    size?: CompanyAvatarSize;
    className?: string;
}

const CompanyAvatar = ({ name = '', logo, size = 'md', className }: CompanyAvatarProps) => {
    const [failed, setFailed] = useState(false);
    const showImage = logo && !failed;

    return (
        <span className={cx('flex shrink-0 items-center justify-center overflow-hidden bg-ink font-bold text-cream', SIZES[size], className)} aria-hidden={showImage ? undefined : 'true'}>
            {showImage ? <img src={logo} alt={name} loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full bg-logo-plate object-cover" /> : firstLetter(name)}
        </span>
    );
};

export default CompanyAvatar;
