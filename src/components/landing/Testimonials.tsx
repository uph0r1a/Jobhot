import i18n from '../../i18n';
import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { rest } from '../../lib/api';
import { nfc } from '../../lib/format';
import type { FeaturedRatingDto } from '../../types/rest';
import * as schemas from '../../lib/apiSchemas';

const Stars = ({ value }: { value: number }) => (
    <span role="img" aria-label={i18n.t('{{value}} trên 5 sao', { value })} className="flex gap-0.5 text-ember-deep">
        {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={n <= value ? 'size-4 fill-current' : 'size-4'} aria-hidden="true" />
        ))}
    </span>
);

/**
 * What people said about JobHot, from the ratings the operator chose to publish (`GET /ratings/featured`, FEAT-36). Nothing is written here by hand and nothing is made up:
 * while that endpoint is missing, fails, or has no comment to show, the whole section is absent.
 */
const Testimonials = () => {
    const [items, setItems] = useState<FeaturedRatingDto[]>([]);

    useEffect(() => {
        let cancelled = false;
        void rest('/ratings/featured', { schema: schemas.featuredRatings, auth: false }).then((result) => {
            if (cancelled || !result.ok || !Array.isArray(result.data)) return;
            setItems(result.data.filter((item) => item.comment?.trim() && item.rating >= 1 && item.rating <= 5).slice(0, 3));
        });
        return () => {
            cancelled = true;
        };
    }, []);

    if (items.length === 0) return null;

    return (
        <section aria-labelledby="testimonials" className="mx-auto max-w-wide px-5 pb-16 md:px-12 md:pb-[72px]">
            <h2 id="testimonials" className="mb-6 text-[32px] md:text-4xl">
                {i18n.t('Người dùng nói gì')}
            </h2>
            <ul className="grid gap-4 md:grid-cols-3">
                {items.map((item) => (
                    <li key={item.id} className="rounded-card border border-line bg-surface p-6">
                        <Stars value={item.rating} />
                        <blockquote className="reading mt-3 break-words text-muted">{nfc(item.comment)}</blockquote>
                        <p className="mt-4 text-sm font-semibold">{i18n.t('Người dùng JobHot')}</p>
                    </li>
                ))}
            </ul>
        </section>
    );
};

export default Testimonials;
