import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import Button from './Button';
import Card from './Card';
import Combobox from './Combobox';
import DropdownMenu from './DropdownMenu';
import FileDropzone from './FileDropzone';
import RadioGroup from './RadioGroup';
import Stepper from './Stepper';
import Switch from './Switch';
import Tabs from './Tabs';

const City = ({ onChange }: { onChange: (value: string) => void }) => {
    const [value, setValue] = useState('');
    return (
        <Combobox
            label="Tỉnh thành"
            options={['Hà Nội', 'Đà Nẵng']}
            value={value}
            onChange={(next) => {
                setValue(next);
                onChange(next);
            }}
        />
    );
};

describe('component library (UI-05)', () => {
    it('a className replaces the class it conflicts with, custom radius names included', () => {
        render(
            <Card className="rounded-pill p-2">
                <p>Nội dung</p>
            </Card>,
        );
        const classes = screen.getByText('Nội dung').parentElement?.className.split(' ');
        expect(classes).toEqual(expect.arrayContaining(['rounded-pill', 'p-2']));
        expect(classes).not.toContain('rounded-card');
        expect(classes).not.toContain('p-5');
    });

    it('combobox: finds Vietnamese names typed without marks, and picks with the keyboard', async () => {
        const onChange = vi.fn();
        render(<City onChange={onChange} />);
        const input = screen.getByRole('combobox', { name: 'Tỉnh thành' });
        await userEvent.type(input, 'da nang');
        expect(screen.getAllByRole('option')).toHaveLength(1);
        await userEvent.keyboard('{ArrowDown}{Enter}');
        expect(onChange).toHaveBeenLastCalledWith('Đà Nẵng');
        expect(input).toHaveValue('Đà Nẵng');
    });

    it('combobox: says when nothing matches and keeps no free text', async () => {
        render(<City onChange={() => {}} />);
        const input = screen.getByRole('combobox');
        await userEvent.type(input, 'zzz');
        expect(screen.getByRole('status')).toHaveTextContent('Không có lựa chọn');
        await userEvent.tab();
        expect(input).toHaveValue('');
    });

    it('tabs move with the arrow keys', async () => {
        render(
            <Tabs
                label="Phần"
                tabs={[
                    { value: 'a', label: 'Một', content: 'nội dung một' },
                    { value: 'b', label: 'Hai', content: 'nội dung hai' },
                ]}
            />,
        );
        screen.getByRole('tab', { name: 'Một' }).focus();
        await userEvent.keyboard('{ArrowRight}');
        expect(screen.getByRole('tab', { name: 'Hai' })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('tabpanel')).toHaveTextContent('nội dung hai');
    });

    it('switch and radio are operable by their labels', async () => {
        const toggle = vi.fn();
        const pick = vi.fn();
        render(
            <>
                <Switch label="Gửi e-mail" checked={false} onCheckedChange={toggle} />
                <RadioGroup legend="Loại" options={[{ value: 'full', label: 'Toàn thời gian' }]} onValueChange={pick} />
            </>,
        );
        await userEvent.click(screen.getByText('Gửi e-mail'));
        await userEvent.click(screen.getByRole('radio', { name: 'Toàn thời gian' }));
        expect(toggle).toHaveBeenCalledWith(true);
        expect(pick).toHaveBeenCalledWith('full');
    });

    it('dropdown: opens from the keyboard and runs the chosen action', async () => {
        const remove = vi.fn();
        render(<DropdownMenu trigger={<Button>Thao tác</Button>} items={[{ label: 'Xoá', onSelect: remove, danger: true }]} />);
        screen.getByRole('button', { name: 'Thao tác' }).focus();
        await userEvent.keyboard('{Enter}');
        expect(screen.getByRole('menuitem', { name: 'Xoá' })).toHaveFocus();
        await userEvent.keyboard('{Enter}');
        expect(remove).toHaveBeenCalledOnce();
    });

    it('dropzone: takes an allowed file and refuses the wrong type or size', () => {
        const onFile = vi.fn();
        render(<FileDropzone label="Tải CV" accept=".pdf" maxBytes={10} onFile={onFile} />);
        const zone = screen.getByText('Tải CV').closest('label') as HTMLElement;
        const drop = (file: File) => fireEvent.drop(zone, { dataTransfer: { files: [file] } });
        drop(new File(['x'], 'cv.exe'));
        expect(screen.getByRole('alert')).toHaveTextContent('.pdf');
        drop(new File(['x'.repeat(11)], 'cv.pdf'));
        expect(screen.getByRole('alert')).toHaveTextContent('MB');
        drop(new File(['x'], 'CV.PDF'));
        expect(onFile).toHaveBeenCalledOnce();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('stepper marks the current step', () => {
        render(<Stepper label="Đăng tin" steps={['Thông tin', 'Xem lại']} current={1} />);
        expect(screen.getAllByRole('listitem')[1]).toHaveAttribute('aria-current', 'step');
        expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('(đã xong)');
    });
});
