import i18n from '../../i18n';
import type { ReactNode } from 'react';
import { useCombobox } from 'downshift';
import { cx } from '../../lib/format';
import { suggest } from '../../lib/searchText';

interface KeywordInputProps {
    value: string;
    onChange: (value: string) => void;
    /** Called with a picked suggestion, to search at once. */
    onPick: (value: string) => void;
    /** Job titles, companies and categories to suggest from. */
    words: readonly string[];
    className: string;
    placeholder: string;
    /** Puts the input in its labelled box; the list stays outside it. */
    field?: ((input: ReactNode) => ReactNode) | undefined;
}

/** The keyword box with suggestions (FEAT-08). Free text stays allowed: Enter with no suggestion highlighted submits the form as typed. */
const KeywordInput = ({ value, onChange, onPick, words, className, placeholder, field = (input) => input }: KeywordInputProps) => {
    const items = suggest(value, words);
    const { isOpen, getInputProps, getMenuProps, getItemProps, highlightedIndex } = useCombobox({
        items,
        inputValue: value,
        selectedItem: null,
        onSelectedItemChange: ({ selectedItem }) => selectedItem && onPick(selectedItem),
        // leaving the box must not turn a highlighted suggestion into a search
        stateReducer: (_state, { type, changes }) => (type === useCombobox.stateChangeTypes.InputBlur ? { ...changes, selectedItem: null } : changes),
    });
    const open = isOpen && items.length > 0;

    return (
        <>
            {field(
                <input
                    {...getInputProps({
                        'aria-label': i18n.t('Từ khoá'),
                        // from the input itself, not onInputValueChange: that one reports late, and a controlled box then drops the letters typed in between
                        onChange: (event) => onChange((event.target as HTMLInputElement).value),
                        onKeyDown: (event) => {
                            // downshift swallows Enter while it thinks the list is open, even an empty one: with nothing highlighted the form submits as typed
                            if (event.key === 'Enter' && (!open || highlightedIndex < 0)) (event.nativeEvent as KeyboardEvent & { preventDownshiftDefault?: boolean }).preventDownshiftDefault = true;
                        },
                    })}
                    {...{ 'aria-expanded': open }}
                    type="search"
                    className={className}
                    placeholder={placeholder}
                    autoComplete="off"
                    enterKeyHint="search"
                />,
            )}
            <ul
                {...getMenuProps({ 'aria-label': i18n.t('Gợi ý tìm kiếm') }, { suppressRefError: true })}
                className={cx('absolute left-0 top-full z-40 mt-1 w-full min-w-64 rounded-control border border-line bg-surface p-1 text-sm text-ink shadow-(--shadow-sheet)', !open && 'hidden')}
            >
                {open &&
                    items.map((item, index) => (
                        <li key={item} {...getItemProps({ item, index })} className={cx('flex min-h-11 cursor-pointer items-center rounded-md px-3', highlightedIndex === index && 'bg-sunken')}>
                            {item}
                        </li>
                    ))}
            </ul>
        </>
    );
};

export default KeywordInput;
