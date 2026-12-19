import { useState, type ComponentProps } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { TextField } from './Field';
import { cx } from '../../lib/format';

export const PasswordField = (props: Omit<ComponentProps<typeof TextField>, 'type' | 'trailing'>) => {
    const [visible, setVisible] = useState(false);

    return (
        <TextField
            {...props}
            type={visible ? 'text' : 'password'}
            trailing={
                <button type="button" onClick={() => setVisible((value) => !value)} aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} aria-pressed={visible} className="flex size-11 items-center justify-center rounded-control text-muted hover:text-ink focus-ring">
                    {visible ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
                </button>
            }
        />
    );
};

const LEVELS: ReadonlyArray<{ label: string; bar: string }> = [
    // index = score (0–4)
    { label: '', bar: 'bg-line' },
    { label: 'Yếu', bar: 'bg-danger' },
    { label: 'Trung bình', bar: 'bg-warn-ink' },
    { label: 'Tốt', bar: 'bg-info' },
    { label: 'Mạnh', bar: 'bg-success' },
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
            {score > 0 && <p className="mt-1.5 text-[13px] text-muted">Độ mạnh: <span className="font-bold text-ink">{level?.label}</span></p>}
        </div>
    );
};
