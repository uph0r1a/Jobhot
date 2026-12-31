import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import * as z from 'zod/mini';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import { REST_URL, SOCIAL_PROVIDERS } from '../../lib/config';

const linked = z.object({ providers: z.array(z.string()) });
const NAMES = { google: 'Google', facebook: 'Facebook', zalo: 'Zalo' } as const;

/** NEW-231: link an outside account while signed in; it then works on the sign-in page. */
const LinkedAccounts = () => {
    const { t } = useTranslation();
    const { data, error, reload } = useRest(SOCIAL_PROVIDERS.length ? '/me/account/external' : null, linked);
    if (!SOCIAL_PROVIDERS.length) return null;
    const result = new URLSearchParams(window.location.search).get('link');

    const unlink = async (id: string) => {
        await rest(`/me/account/external/${id}`, { method: 'DELETE' });
        reload();
    };

    return (
        <section aria-label={t('Tài khoản liên kết')} className="rounded-card border border-line bg-surface p-5">
            <h2 className="text-2xl">{t('Tài khoản liên kết')}</h2>
            {result && (
                <p role="status" className="mt-2 font-semibold">
                    {result === 'ok' ? t('Đã liên kết.') : t('Không liên kết được. Tài khoản này có thể đã được dùng.')}
                </p>
            )}
            {error && (
                <p role="alert" className="mt-2 text-danger">
                    {error}
                </p>
            )}
            {data && (
                <ul className="mt-3 flex flex-col gap-2">
                    {SOCIAL_PROVIDERS.map((id) => (
                        <li key={id} className="flex items-center justify-between gap-3">
                            <span className="font-bold">{NAMES[id]}</span>
                            {data.providers.includes(id) ? (
                                <button type="button" onClick={() => void unlink(id)} className="min-h-11 rounded-control border border-line-strong px-4 font-semibold focus-ring">
                                    {i18n.t('Bỏ liên kết {{id}}', { id: NAMES[id] })}
                                </button>
                            ) : (
                                <a href={`${REST_URL}/auth/external/${id}?link=true`} className="flex min-h-11 items-center rounded-control border border-line-strong px-4 font-semibold focus-ring">
                                    {i18n.t('Liên kết {{id}}', { id: NAMES[id] })}
                                </a>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};

export default LinkedAccounts;
