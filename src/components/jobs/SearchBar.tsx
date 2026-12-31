import i18n from '../../i18n';
import type { ReactNode } from 'react';
import { Search, MapPin } from 'lucide-react';
import { cx } from '../../lib/format';

export const LOCATION_SUGGESTIONS = ['Hà Nội', 'Hồ Chí Minh', 'Đà Nẵng', 'Hải Phòng', 'Cần Thơ'];

const fieldLabel = 'flex min-w-0 relative flex-col pl-11 pr-2 rounded-control focus-within:ring-2 focus-within:ring-focus py-1.5 text-xs text-muted';
const fieldInput = 'w-full min-w-0 border-0 bg-transparent p-0 text-base text-ink outline-none placeholder:text-muted';

/**
 * The 2 px ink search bar from the design: "Từ khoá" + "Địa điểm" + orange submit.
 * `hideLocationOnMobile` is used on /jobs, where phones get a keyword field + "Lọc" button instead.
 */
interface SearchBarProps {
    keyword: string;
    location: string;
    onKeywordChange: (value: string) => void;
    onLocationChange: (value: string) => void;
    onSubmit: () => void;
    hideLocationOnMobile?: boolean;
    /** Replaces the plain keyword box (the job search adds suggestions; the landing page stays small). */
    /** `field` wraps the input in the labelled box, so a tap anywhere in the box reaches it; anything else (the suggestion list) stays outside that label. */
    keywordInput?: (className: string, field: (input: ReactNode) => ReactNode) => ReactNode;
    className?: string;
}

const keywordField = (input: ReactNode, className?: string) => (
    <label className={cx(fieldLabel, className)}>
        <Search aria-hidden="true" className="absolute left-3 top-4 size-5 text-muted" /> <span aria-hidden="true">{i18n.t('Từ khoá')}</span>
        {input}
    </label>
);

const SearchBar = ({ keyword, location, onKeywordChange, onLocationChange, onSubmit, hideLocationOnMobile = false, keywordInput, className }: SearchBarProps) => (
    <form
        role="search"
        onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
        }}
        className={cx(
            'flex flex-col rounded-[20px] border-2 border-ink bg-surface p-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus md:flex-row md:items-center md:gap-1',
            className,
        )}
    >
        {keywordInput ? (
            <div className="relative min-w-0 md:flex-[3]">{keywordInput(fieldInput, keywordField)}</div>
        ) : (
            keywordField(
                <input
                    type="search"
                    aria-label={i18n.t('Từ khoá')}
                    value={keyword}
                    onChange={(event) => onKeywordChange(event.target.value)}
                    placeholder={i18n.t('Vị trí, kỹ năng, công ty')}
                    className={fieldInput}
                    autoComplete="off"
                    enterKeyHint="search"
                />,
                'md:flex-[3]',
            )
        )}

        <span aria-hidden="true" className={cx('mx-3 h-px bg-line md:mx-0 md:h-9 md:w-px', hideLocationOnMobile && 'hidden md:block')} />

        <label className={cx(fieldLabel, 'md:flex-[2]', hideLocationOnMobile && 'hidden md:flex')}>
            <MapPin aria-hidden="true" className="absolute left-3 top-4 size-5 text-muted" /> {i18n.t('Địa điểm')}
            <input
                type="text"
                list="job-locations"
                value={location}
                onChange={(event) => onLocationChange(event.target.value)}
                placeholder={i18n.t('Toàn quốc')}
                className={fieldInput}
                autoComplete="off"
            />
        </label>

        <datalist id="job-locations">
            {LOCATION_SUGGESTIONS.map((place) => (
                <option key={place} value={place} />
            ))}
        </datalist>

        <button
            type="submit"
            className={cx(
                'mt-1.5 h-[52px] shrink-0 rounded-control bg-ember px-7 text-[15px] font-bold text-on-ember hover:brightness-95 focus-ring md:ml-1 md:mt-0',
                hideLocationOnMobile && 'hidden md:block',
            )}
        >
            {i18n.t('Tìm việc')}
        </button>
    </form>
);

export default SearchBar;
