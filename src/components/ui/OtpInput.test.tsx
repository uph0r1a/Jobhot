import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OtpInput from './OtpInput';

const Harness = ({ onComplete, error }: { onComplete?: (code: string) => void; error?: string }) => {
    const [value, setValue] = useState('');
    return (
        <>
            <OtpInput value={value} onChange={setValue} onComplete={onComplete} error={error} />
            <output data-testid="code">{value}</output>
        </>
    );
};

const box = (n: number) => screen.getByLabelText(`Chữ số ${n}`);
const code = () => screen.getByTestId('code').textContent;

describe('OtpInput (UI-10)', () => {
    it('moves to the next box after each digit and calls onComplete once, with the whole code', async () => {
        const onComplete = vi.fn();
        render(<Harness onComplete={onComplete} />);

        await userEvent.click(box(1));
        await userEvent.keyboard('123456');

        expect(code()).toBe('123456');
        expect(box(6)).toHaveFocus();
        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(onComplete).toHaveBeenCalledWith('123456');
    });

    it('ignores letters and symbols', async () => {
        render(<Harness />);
        await userEvent.click(box(1));
        await userEvent.keyboard('a1-b2');
        expect(code()).toBe('12');
        expect(box(3)).toHaveFocus();
    });

    it('fills every box from one paste, wherever it lands, and drops what is not a digit', async () => {
        const onComplete = vi.fn();
        render(<Harness onComplete={onComplete} />);

        await userEvent.click(box(1));
        await userEvent.paste('12 34-56');
        expect(code()).toBe('123456');
        expect(onComplete).toHaveBeenCalledWith('123456');

        await userEvent.click(box(4));
        await userEvent.paste('987654');
        expect(code()).toBe('987654'); // a whole code replaces the old one even when pasted in the middle
    });

    it('takes a partial paste from the box it was pasted into', async () => {
        render(<Harness />);
        await userEvent.click(box(1));
        await userEvent.keyboard('12');
        await userEvent.click(box(3));
        await userEvent.paste('34');
        expect(code()).toBe('1234');
        expect(box(5)).toHaveFocus();
    });

    it('accepts a one-time-code autofill that arrives as several characters in the first box', async () => {
        const onComplete = vi.fn();
        render(<Harness onComplete={onComplete} />);
        expect(box(1)).toHaveAttribute('autocomplete', 'one-time-code');

        await userEvent.click(box(1));
        await userEvent.type(box(1), '246810', { skipClick: true });
        expect(code()).toBe('246810');
    });

    it('Backspace on the empty box after the code deletes the last digit and keeps stepping back', async () => {
        render(<Harness />);
        await userEvent.click(box(1));
        await userEvent.keyboard('123');
        expect(box(4)).toHaveFocus();

        await userEvent.keyboard('{Backspace}');
        expect(code()).toBe('12');
        expect(box(3)).toHaveFocus();

        await userEvent.keyboard('{Backspace}{Backspace}');
        expect(code()).toBe('');
        expect(box(1)).toHaveFocus();
    });

    it('arrow keys, Home and End move between boxes', async () => {
        render(<Harness />);
        await userEvent.click(box(1));
        await userEvent.keyboard('1234{ArrowLeft}{ArrowLeft}');
        expect(box(3)).toHaveFocus();
        await userEvent.keyboard('{Home}');
        expect(box(1)).toHaveFocus();
        await userEvent.keyboard('{End}');
        expect(box(5)).toHaveFocus();
    });

    it('does not let focus skip ahead of the code typed so far', async () => {
        render(<Harness />);
        await userEvent.click(box(1));
        await userEvent.keyboard('12');
        await userEvent.click(box(6));
        expect(box(3)).toHaveFocus();
    });

    it('announces the error and links it to every box', () => {
        render(<Harness error="Mã OTP không đúng." />);
        expect(screen.getByRole('alert')).toHaveTextContent('Mã OTP không đúng.');
        for (let n = 1; n <= 6; n += 1) {
            expect(box(n)).toHaveAttribute('aria-invalid', 'true');
            expect(box(n)).toHaveAccessibleDescription('Mã OTP không đúng.');
        }
        expect(screen.getByRole('group', { name: 'Mã xác minh' })).toBeInTheDocument();
    });
});
