import i18n from '../../i18n';
import { forwardRef, useState, type ComponentPropsWithoutRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { TextField } from './Field';
import { cx } from '../../lib/format';

export const PasswordField = forwardRef<HTMLInputElement, Omit<ComponentPropsWithoutRef<typeof TextField>, 'type' | 'trailing'>>((props, ref) => {
    const [visible, setVisible] = useState(false);

    return (
        <TextField
            {...props}
            ref={ref}
            type={visible ? 'text' : 'password'}
            trailing={
                <button type="button" onClick={() => setVisible((value) => !value)} aria-label={visible ? i18n.t('Ẩn mật khẩu') : i18n.t('Hiện mật khẩu')} aria-pressed={visible} className="flex size-11 items-center justify-center rounded-control text-muted hover:text-ink focus-ring">
                    {visible ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
                </button>
            }
        />
    );
});
PasswordField.displayName = 'PasswordField';

const LEVELS: ReadonlyArray<{ label: string; bar: string }> = [
    // index = score (0–4)
    { label: '', bar: 'bg-line' },
    { get label() {
        return i18n.t('Yếu');
    }, bar: 'bg-danger' },
    { get label() {
        return i18n.t('Trung bình');
    }, bar: 'bg-warn-ink' },
    { get label() {
        return i18n.t('Tốt');
    }, bar: 'bg-info' },
    { get label() {
        return i18n.t('Mạnh');
    }, bar: 'bg-success' },
];

export const passwordScore = (password: string): number =>
    (password.length >= 8 ? 1 : 0) + (/[A-Z]/.test(password) ? 1 : 0) + (/[0-9]/.test(password) ? 1 : 0) + (/[^A-Za-z0-9]/.test(password) ? 1 : 0);

/** The label is text, so the meter never relies on colour alone. */
export const PasswordStrength = ({ password }: { password: string }) => {
    if (!password) return null;
    const score = passwordScore(password);
    const level = LEVELS[score];

    return (
        <div className="-mt-2" aria-live="polite">
            <div className="flex gap-1" aria-hidden="true">
                {[1, 2, 3, 4].map((index) => <span key={index} className={cx('h-1.5 flex-1 rounded-pill', index <= score ? level?.bar : 'bg-line')} />)}
            </div>
            {score > 0 && <p className="mt-1.5 text-[13px] text-muted">{i18n.t('Độ mạnh:')}{' '}<span className="font-bold text-ink">{level?.label}</span></p>}
        </div>
    );
};
