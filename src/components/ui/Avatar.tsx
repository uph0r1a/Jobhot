import { useState } from 'react';
import { initials, cx } from '../../lib/format';

type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZES: Record<AvatarSize, string> = { sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-16 text-xl', xl: 'size-20 text-2xl' };

interface AvatarProps {
    name?: string;
    src?: string | null;
    size?: AvatarSize;
    className?: string;
}

/** People avatars are neutral (one saturated colour on the whole site, see direction.md §9). */
const Avatar = ({ name = '', src, size = 'md', className }: AvatarProps) => {
    const [failed, setFailed] = useState(false);

    return src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className={cx('shrink-0 rounded-full border border-line object-cover', SIZES[size], className)} />
    ) : (
        <span aria-hidden="true" className={cx('flex shrink-0 items-center justify-center rounded-full border border-line bg-sunken font-bold text-ink', SIZES[size], className)}>
            {initials(name)}
        </span>
    );
};

export default Avatar;
