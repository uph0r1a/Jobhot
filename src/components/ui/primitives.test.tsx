import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Button from './Button';
import Dialog from './Dialog';
import { Checkbox, SelectField, TextArea, TextField } from './Field';
import { ToastProvider, useToast } from './Toast';

describe('shared primitives (DES-04)', () => {
    it('keeps a loading button disabled even when the caller passes disabled={false}', () => {
        render(
            <Button loading disabled={false}>
                Lưu
            </Button>,
        );
        expect(screen.getByRole('button', { name: 'Lưu' })).toBeDisabled();
    });

    // NEW-180: every id a control points at must exist, whichever of hint and error is showing
    it.each([
        ['input', TextField],
        ['select', SelectField],
        ['textarea', TextArea],
    ] as const)('describes a %s only by text that is on the page', (_, Control) => {
        const described = () =>
            (screen.getByLabelText('Trường').getAttribute('aria-describedby') ?? '')
                .split(' ')
                .filter(Boolean)
                .map((id) => document.getElementById(id)?.textContent);
        const view = render(<Control label="Trường" hint="Gợi ý." />);
        expect(described()).toEqual(['Gợi ý.']);
        view.rerender(<Control label="Trường" hint="Gợi ý." error="Sai rồi." />);
        expect(described()).toEqual(['Sai rồi.']);
        expect(screen.getByLabelText('Trường')).toHaveAttribute('aria-invalid', 'true');
        view.rerender(<Control label="Trường" />);
        expect(screen.getByLabelText('Trường')).not.toHaveAttribute('aria-describedby');
    });

    it('wires a checkbox error to the box', () => {
        render(<Checkbox label="Đồng ý" error="Vui lòng đồng ý." />);
        const box = screen.getByRole('checkbox', { name: 'Đồng ý' });
        expect(box).toHaveAttribute('aria-invalid', 'true');
        expect(box).toHaveAccessibleDescription('Vui lòng đồng ý.');
        expect(screen.getByRole('alert')).toHaveTextContent('Vui lòng đồng ý.');
    });

    it('keeps the page scroll locked until the last dialog closes (NEW-170)', () => {
        const Two = ({ first, second }: { first: boolean; second: boolean }) => (
            <>
                {first && <Dialog title="Một">a</Dialog>}
                {second && <Dialog title="Hai">b</Dialog>}
            </>
        );
        const view = render(<Two first second />);
        view.rerender(<Two first={false} second />);
        expect(document.body).toHaveClass('overflow-hidden');
        view.rerender(<Two first={false} second={false} />);
        expect(document.body).not.toHaveClass('overflow-hidden');
    });

    it('announces a toast and removes it after 3.5 seconds', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const Trigger = () => {
            const toast = useToast();
            return <Button onClick={() => toast('Đã lưu.')}>Lưu</Button>;
        };
        render(
            <ToastProvider>
                <Trigger />
            </ToastProvider>,
        );
        await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button'));
        expect(screen.getByRole('status')).toHaveTextContent('Đã lưu.');
        await vi.advanceTimersByTimeAsync(3600);
        expect(screen.queryByText('Đã lưu.')).not.toBeInTheDocument();
        vi.useRealTimers();
    });
});
