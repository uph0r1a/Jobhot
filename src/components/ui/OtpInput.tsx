import i18n from '../../i18n';
import { useEffect, useId, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cx } from '../../lib/format';

interface OtpInputProps {
    /** The digits typed so far, `''` to `length` characters. Boxes fill left to right, so there are never gaps. */
    value: string;
    onChange: (value: string) => void;
    /** Called once when a keystroke, a paste or a one-time-code autofill makes the code complete. */
    onComplete?: (code: string) => void;
    length?: number;
    label?: string;
    error?: string | undefined;
    disabled?: boolean;
    /** Moves focus to the first box when the component appears (the page just changed step, so the person is not left on a button that is gone). */
    focusOnMount?: boolean;
}

const digitsOf = (text: string) => text.replace(/\D/g, '');

/**
 * One box per digit. Typing advances, Backspace steps back, the arrows, Home and End move, and pasting a code (or the phone's one-time-code
 * autofill, which arrives as several characters in the first box) fills every box at once. A box past the end of the code hands focus
 * to the first empty one, so the code can only be built in order. The error text is announced and linked to every box.
 */
const OtpInput = ({ value, onChange, onComplete, length = 6, label = i18n.t('Mã xác minh'), error, disabled, focusOnMount }: OtpInputProps) => {
    const id = useId();
    const refs = useRef<Array<HTMLInputElement | null>>([]);
    const latest = useRef(value);
    useEffect(() => {
        latest.current = value;
    }, [value]);
    useEffect(() => {
        if (focusOnMount) refs.current[0]?.focus();
    }, [focusOnMount]);

    const focusAt = (index: number) => {
        const box = refs.current[Math.max(0, Math.min(length - 1, index))];
        box?.focus();
        box?.select();
    };

    const commit = (next: string, focusIndex: number) => {
        const code = next.slice(0, length);
        const previous = latest.current;
        latest.current = code; // before focus moves: the next box reads it in its focus handler, ahead of the re-render
        onChange(code);
        focusAt(focusIndex);
        if (code.length === length && code !== previous) onComplete?.(code);
    };

    const insert = (index: number, raw: string) => {
        const digits = digitsOf(raw);
        if (!digits) return;
        const next = (latest.current.slice(0, index) + digits + latest.current.slice(index + digits.length)).slice(0, length);
        commit(next, index + digits.length);
    };

    const remove = (index: number) => {
        const at = latest.current[index] !== undefined ? index : index - 1;
        if (at < 0) return;
        commit(latest.current.slice(0, at) + latest.current.slice(at + 1), at);
    };

    const keyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
        switch (event.key) {
            case 'Backspace':
                event.preventDefault();
                remove(index);
                break;
            case 'Delete':
                event.preventDefault();
                if (latest.current[index] !== undefined) commit(latest.current.slice(0, index) + latest.current.slice(index + 1), index);
                break;
            case 'ArrowLeft':
                event.preventDefault();
                focusAt(index - 1);
                break;
            case 'ArrowRight':
                event.preventDefault();
                focusAt(Math.min(index + 1, latest.current.length));
                break;
            case 'Home':
                event.preventDefault();
                focusAt(0);
                break;
            case 'End':
                event.preventDefault();
                focusAt(Math.min(latest.current.length, length - 1));
                break;
            default:
        }
    };

    const paste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
        event.preventDefault();
        const digits = digitsOf(event.clipboardData.getData('text'));
        if (!digits) return;
        // a full code replaces everything, wherever it is pasted; a partial one goes in from the box it was pasted into
        if (digits.length >= length) commit(digits, length - 1);
        else insert(index, digits);
    };

    const errorId = `${id}-error`;

    return (
        <div>
            <div role="group" aria-label={label} className="flex justify-between gap-2 sm:gap-3">
                {Array.from({ length }, (_, index) => (
                    <input
                        key={index}
                        ref={(element) => {
                            refs.current[index] = element;
                        }}
                        value={value[index] ?? ''}
                        onChange={(event) => (event.target.value === '' ? remove(index) : insert(index, event.target.value))}
                        onKeyDown={(event) => keyDown(index, event)}
                        onPaste={(event) => paste(index, event)}
                        onFocus={(event) => {
                            if (index > latest.current.length) focusAt(latest.current.length);
                            else event.target.select();
                        }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        disabled={disabled}
                        aria-label={i18n.t('Chữ số {{v0}}', { v0: index + 1 })}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? errorId : undefined}
                        className={cx(
                            'tnum h-14 w-full min-w-0 rounded-control border bg-surface text-center text-2xl font-bold text-ink focus-ring disabled:bg-sunken disabled:text-muted',
                            error ? 'border-danger' : 'border-line-strong',
                        )}
                    />
                ))}
            </div>
            {error && (
                <p id={errorId} role="alert" className="mt-2 text-[13px] font-medium text-danger">
                    {error}
                </p>
            )}
        </div>
    );
};

export default OtpInput;
