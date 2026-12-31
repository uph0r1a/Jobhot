import i18n from '../../i18n';
import { keepReturnPath } from '../../lib/returnTo';
import { REST_URL, SOCIAL_PROVIDERS, type SocialProvider } from '../../lib/config';

const PROVIDERS: Record<SocialProvider, { name: string; mark: string }> = {
    google: { name: 'Google', mark: 'G' },
    facebook: { name: 'Facebook', mark: 'f' },
    zalo: { name: 'Zalo', mark: 'Z' },
};

interface SocialSignInProps {
    /** Defaults to the providers the operator enabled (`VITE_SOCIAL_PROVIDERS`). */
    providers?: readonly SocialProvider[];
    /** The sentence the buttons carry: "Tiếp tục với Google" (sign-in) or "Đăng ký với Google". */
    verb?: string;
    /** The page to come back to after signing in (NEW-168). */
    from?: string | undefined;
}

/**
 * "Continue with …" buttons and the divider under them. Each is a plain link: signing in with an outside provider is a full-page
 * redirect to the API (`GET /auth/external/{provider}`, FEAT-18) and back. Renders nothing while no provider is enabled, so the page never
 * shows a button that cannot work.
 */
const SocialSignIn = ({ providers = SOCIAL_PROVIDERS, verb = i18n.t('Tiếp tục với'), from }: SocialSignInProps) => {
    if (providers.length === 0) return null;

    return (
        <div className="mb-6">
            <ul className="flex flex-col gap-3">
                {providers.map((id) => {
                    const { name, mark } = PROVIDERS[id];
                    return (
                        <li key={id}>
                            <a
                                href={`${REST_URL}/auth/external/${id}`}
                                onClick={() => keepReturnPath(from)}
                                className="flex min-h-12 w-full items-center justify-center gap-3 rounded-control border border-line-strong bg-surface px-4 text-[15px] font-bold text-ink hover:bg-sunken focus-ring"
                            >
                                <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-sunken font-display text-sm font-bold">
                                    {mark}
                                </span>
                                {verb} {name}
                            </a>
                        </li>
                    );
                })}
            </ul>
            <p className="mt-3 text-center text-[13px] text-muted">
                {i18n.t('Khi tiếp tục, bạn đồng ý với')}{' '}
                <a href="/terms" className="rounded-sm underline focus-ring">
                    {i18n.t('Điều khoản sử dụng')}
                </a>{' '}
                {i18n.t('và')}{' '}
                <a href="/privacy" className="rounded-sm underline focus-ring">
                    {i18n.t('Chính sách quyền riêng tư')}
                </a>
                {i18n.t('. Tài khoản mới là tài khoản ứng viên.')}
            </p>
            <div className="mt-6 flex items-center gap-3 text-[13px] text-muted" role="separator" aria-label={i18n.t('hoặc dùng email')}>
                <span aria-hidden="true" className="h-px flex-1 bg-line" />
                <span aria-hidden="true">{i18n.t('hoặc dùng email')}</span>
                <span aria-hidden="true" className="h-px flex-1 bg-line" />
            </div>
        </div>
    );
};

export default SocialSignIn;
