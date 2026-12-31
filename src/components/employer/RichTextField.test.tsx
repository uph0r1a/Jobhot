import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Editor } from '@tiptap/react';
import { describe, expect, it, vi } from 'vitest';
import RichTextField from './RichTextField';

/** Tiptap leaves the editor on its element; typing is driven through it because jsdom has no real text selection. */
const editorOf = async (name: RegExp) => ((await screen.findByRole('textbox', { name })) as HTMLElement & { editor: Editor }).editor;

describe('RichTextField', () => {
    it('shows stored formatting as formatting, not as markers, and does not rewrite it by opening', async () => {
        const onChange = vi.fn();
        render(<RichTextField label="Mô tả" value={'**Đậm** và _nghiêng_\n\n- một'} onChange={onChange} />);
        const box = await screen.findByRole('textbox', { name: /Mô tả/ });
        expect(box.querySelector('strong')).toHaveTextContent('Đậm');
        expect(box.querySelector('em')).toHaveTextContent('nghiêng');
        expect(box.querySelector('ul li')).toHaveTextContent('một');
        expect(box).not.toHaveTextContent('**');
        expect(onChange).not.toHaveBeenCalled();
    });

    it('formats from the toolbar, marks the button as pressed and reports the text to store', async () => {
        const onChange = vi.fn();
        render(<RichTextField label="Mô tả" value="gấp" onChange={onChange} />);
        const editor = await editorOf(/Mô tả/);
        act(() => void editor.commands.selectAll());
        await userEvent.click(screen.getByRole('button', { name: 'In đậm' }));
        expect(onChange).toHaveBeenLastCalledWith('**gấp**');
        expect(screen.getByRole('button', { name: 'In đậm' })).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(screen.getByRole('button', { name: 'Danh sách đánh số' }));
        expect(onChange).toHaveBeenLastCalledWith('1. **gấp**');
    });

    it('drops pasted markup it does not allow', async () => {
        const onChange = vi.fn();
        render(<RichTextField label="Mô tả" value="" onChange={onChange} />);
        const editor = await editorOf(/Mô tả/);
        act(() => void editor.commands.insertContent('<h1>Tiêu đề</h1><p><a href="javascript:alert(1)">bấm</a><img src=x onerror=alert(1)></p><script>alert(1)</script>'));
        expect(editor.getHTML()).not.toMatch(/<a|<img|<script|<h1|onerror|javascript:/);
        expect(onChange.mock.lastCall?.[0]).toContain('bấm');
    });

    it('offers no list buttons for the one-per-line fields', async () => {
        render(<RichTextField label="Yêu cầu" lines value={'- React\nSQL'} onChange={() => undefined} />);
        expect((await screen.findByRole('textbox', { name: /Yêu cầu/ })).querySelectorAll('p')).toHaveLength(2);
        expect(screen.queryByRole('button', { name: /Danh sách/ })).not.toBeInTheDocument();
    });
});
