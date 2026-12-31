import i18n from '../../i18n';
import { useId } from 'react';
import { Extension, InputRule } from '@tiptap/core';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import HardBreak from '@tiptap/extension-hard-break';
import { BulletList, ListItem, ListKeymap, OrderedList } from '@tiptap/extension-list';
import { Placeholder, UndoRedo } from '@tiptap/extensions';
import { Bold as BoldIcon, Italic as ItalicIcon, List, ListOrdered } from 'lucide-react';
import { fromDoc, toDoc } from '../../lib/richTextDoc';
import { preparePastedHtml } from '../../lib/pastedHtml';
import { cx } from '../../lib/format';

export interface RichTextFieldProps {
    label: string;
    /** The stored text (lib/richText.ts). Read once when the editor opens; after that the editor is the source. */
    value: string;
    onChange: (value: string) => void;
    /** One bullet per line on the public page (requirements, benefits…): the editor shows each line as a bullet. */
    lines?: boolean;
    required?: boolean;
    error?: string | undefined;
    placeholder?: string;
}

// The schema is the sanitiser: only these nodes and marks can exist, so anything else pasted in (links, images, styles) is dropped.
const BASE = [Document, Paragraph, Text, Bold, Italic, UndoRedo];
const BLOCKS = [HardBreak, BulletList, OrderedList, ListItem.extend({ content: 'paragraph' }), ListKeymap];

// In a one-per-line field each line already is a bullet: a "- " typed out of habit would show a second one, so it goes.
const NoTypedBullet = Extension.create({
    name: 'noTypedBullet',
    addInputRules: () => [new InputRule({ find: /^\s*[-•]\s$/, handler: ({ state, range }) => void state.tr.delete(range.from, range.to) })],
});

const TOOL = 'inline-flex size-11 items-center justify-center rounded-control text-ink hover:bg-sunken focus-ring aria-pressed:bg-ink aria-pressed:text-cream';
const CONTENT = 'min-h-28 rounded-b-control px-4 py-3 text-base leading-relaxed text-ink focus-ring [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6';

const RichTextField = ({ label, value, onChange, lines = false, required, error, placeholder }: RichTextFieldProps) => {
    const id = useId();
    const editor = useEditor({
        extensions: [...BASE, ...(lines ? [NoTypedBullet] : BLOCKS), Placeholder.configure({ placeholder: placeholder ?? '' })],
        content: toDoc(value, lines),
        // The app's CSP allows no injected <style>: the editor's few rules are in index.css.
        injectCSS: false,
        editorProps: {
            transformPastedHTML: preparePastedHtml,
            attributes: {
                role: 'textbox',
                'aria-multiline': 'true',
                'aria-labelledby': `${id}-label`,
                ...(required && { 'aria-required': 'true' }),
                ...(error && { 'aria-invalid': 'true', 'aria-describedby': `${id}-error` }),
                class: cx(CONTENT, lines ? '[&>p]:ml-5 [&>p]:list-item [&>p]:list-disc' : '[&>*+*]:mt-3'),
            },
        },
        onUpdate: ({ editor: current }) => onChange(fromDoc(current.getJSON(), lines)),
    });
    const active = useEditorState({
        editor,
        selector: ({ editor: current }) => ({
            bold: !!current?.isActive('bold'),
            italic: !!current?.isActive('italic'),
            bulletList: !!current?.isActive('bulletList'),
            orderedList: !!current?.isActive('orderedList'),
        }),
    });

    const tools = [
        { name: i18n.t('In đậm'), icon: BoldIcon, on: active?.bold, run: () => editor?.chain().focus().toggleMark('bold').run() },
        { name: i18n.t('In nghiêng'), icon: ItalicIcon, on: active?.italic, run: () => editor?.chain().focus().toggleMark('italic').run() },
        ...(lines
            ? []
            : [
                  { name: i18n.t('Danh sách dấu đầu dòng'), icon: List, on: active?.bulletList, run: () => editor?.chain().focus().toggleList('bulletList', 'listItem').run() },
                  { name: i18n.t('Danh sách đánh số'), icon: ListOrdered, on: active?.orderedList, run: () => editor?.chain().focus().toggleList('orderedList', 'listItem').run() },
              ]),
    ];

    return (
        <div className="flex flex-col gap-1.5">
            {/* A contenteditable box cannot be the target of <label>: it is named by this text, and a click on it moves there. */}
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
            <span id={`${id}-label`} className="text-sm font-semibold text-ink" onClick={() => editor?.commands.focus()}>
                {label}
                {required ? (
                    <span className="text-danger" aria-hidden="true">
                        {' '}
                        *
                    </span>
                ) : (
                    <span className="font-normal text-muted"> {i18n.t('(tuỳ chọn)')}</span>
                )}
            </span>
            <div className={cx('rounded-control border bg-surface', error ? 'border-danger' : 'border-line-strong')}>
                <div role="group" aria-label={i18n.t('Định dạng')} className="flex flex-wrap gap-1 border-b border-line px-1">
                    {tools.map(({ name, icon: Icon, on, run }) => (
                        // Keeping the pointer from taking focus keeps the text selected while the button is pressed.
                        <button key={name} type="button" title={name} aria-label={name} aria-pressed={!!on} onMouseDown={(event) => event.preventDefault()} onClick={run} className={TOOL}>
                            <Icon className="size-4" aria-hidden="true" />
                        </button>
                    ))}
                </div>
                <EditorContent editor={editor} className="break-words" />
            </div>
            {error && (
                <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-danger">
                    {error}
                </p>
            )}
        </div>
    );
};

export default RichTextField;
