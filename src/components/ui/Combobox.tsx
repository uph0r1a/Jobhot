import i18n from '../../i18n';
import { useState } from 'react';
import { useCombobox } from 'downshift';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

interface ComboboxProps {
    label: string;
    options: readonly string[];
    value: string;
    /** Called with a listed option, or '' when the box is emptied. */
    onChange: (value: string) => void;
    placeholder?: string;
    emptyText?: string;
    initialIsOpen?: boolean;
}

// Vietnamese is often typed without its marks: "da nang" must find "Đà Nẵng".
const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');

/** A list to pick one value from, filtered by typing (WAI-ARIA combobox, from downshift). */
const Combobox = ({ label, options, value, onChange, placeholder, emptyText = i18n.t('Không có lựa chọn phù hợp.'), initialIsOpen = false }: ComboboxProps) => {
    const [query, setQuery] = useState<string | null>(null);
    const items = query ? options.filter((option) => fold(option).includes(fold(query.trim()))) : [...options];
    const { isOpen, getLabelProps, getInputProps, getMenuProps, getItemProps, getToggleButtonProps, highlightedIndex } = useCombobox({
        items,
        initialIsOpen,
        selectedItem: value || null,
        inputValue: query ?? value,
        onSelectedItemChange: ({ selectedItem }) => onChange(selectedItem ?? ''),
        // Text that is not an option is dropped on leaving: the box then shows the real value again.
        onIsOpenChange: ({ isOpen: open }) => !open && setQuery(null),
    });

    return (
        <div className="relative">
            <label {...getLabelProps()} className="mb-1.5 block text-sm font-bold">
                {label}
            </label>
            <div className="relative">
                <input
                    {...getInputProps({
                        // straight from the input: onInputValueChange reports late and a controlled box then drops letters
                        onChange: (event) => {
                            const next = (event.target as HTMLInputElement).value;
                            setQuery(next);
                            if (!next) onChange('');
                        },
                    })}
                    placeholder={placeholder}
                    className="h-12 w-full rounded-control border border-line-strong bg-surface pl-4 pr-12 text-base text-ink placeholder:text-muted focus-ring"
                />
                <button
                    type="button"
                    {...getToggleButtonProps()}
                    aria-label={i18n.t('Mở danh sách {{v0}}', { v0: label })}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-control text-muted focus-ring"
                >
                    <ChevronDown className="size-5" aria-hidden="true" />
                </button>
            </div>
            <div className={cn('absolute z-40 mt-1 w-full rounded-control border border-line bg-surface p-1 shadow-(--shadow-sheet)', !isOpen && 'hidden')}>
                <ul {...getMenuProps()} className="max-h-60 overflow-y-auto">
                    {isOpen &&
                        items.map((item, index) => (
                            <li
                                key={item}
                                {...getItemProps({ item, index })}
                                className={cn('flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm', highlightedIndex === index && 'bg-sunken', item === value && 'font-bold')}
                            >
                                {item}
                            </li>
                        ))}
                </ul>
                {isOpen && items.length === 0 && (
                    <p role="status" className="px-3 py-3 text-sm text-muted">
                        {emptyText}
                    </p>
                )}
            </div>
        </div>
    );
};

export default Combobox;
