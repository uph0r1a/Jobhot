import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Pagination from './Pagination';

describe('Pagination', () => {
    it('renders nothing when everything fits on one page', () => {
        const { container } = render(<Pagination page={1} pageSize={10} total={10} onPage={() => undefined} />);
        expect(container).toBeEmptyDOMElement();
    });

    it('shows the position, disables the ends and pages forward and back', async () => {
        const onPage = vi.fn();
        const { rerender } = render(<Pagination page={1} pageSize={10} total={25} onPage={onPage} />);

        expect(screen.getByText(/Trang 1 \/ 3/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Trước/ })).toBeDisabled();

        await userEvent.click(screen.getByRole('button', { name: /Sau/ }));
        expect(onPage).toHaveBeenCalledWith(2);

        rerender(<Pagination page={3} pageSize={10} total={25} onPage={onPage} />);
        expect(screen.getByRole('button', { name: /Sau/ })).toBeDisabled();
        await userEvent.click(screen.getByRole('button', { name: /Trước/ }));
        expect(onPage).toHaveBeenCalledWith(2);
    });
});
