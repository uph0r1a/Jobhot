import i18n from '../../i18n';
import { useState, type FormEvent } from 'react';
import * as z from 'zod/mini';
import Button from '../ui/Button';
import { TextField } from '../ui/Field';
import { Notice } from '../ui/States';
import { rest } from '../../lib/api';

export const savedListsSchema = z.object({
    lists: z.array(z.object({ id: z.int(), name: z.string(), count: z.int() })),
    unsorted: z.int(),
});
export type SavedLists = z.infer<typeof savedListsSchema>;

/** `null` = every saved job, `0` = the ones in no list. */
export type SavedView = number | null;

interface Props {
    data: SavedLists;
    view: SavedView;
    onView: (view: SavedView) => void;
    onChanged: () => Promise<unknown>;
}

/** NEW-155: choose which saved jobs to see, and manage the private lists. */
const SavedListBar = ({ data, view, onView, onChanged }: Props) => {
    const [form, setForm] = useState<'create' | 'rename' | 'delete' | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const current = data.lists.find((list) => list.id === view);
    const all = data.unsorted + data.lists.reduce((sum, list) => sum + list.count, 0);
    const views = [{ id: null, name: i18n.t('Tất cả'), count: all }, { id: 0, name: i18n.t('Chưa phân loại'), count: data.unsorted }, ...data.lists];

    const open = (next: typeof form) => {
        setError('');
        setForm(next);
    };

    const send = async (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: object) => {
        setBusy(true);
        setError('');
        const result = await rest(path, { method, body });
        setBusy(false);
        if (!result.ok) return setError(result.message || i18n.t('Không lưu được. Hãy thử lại.'));
        setForm(null);
        if (method === 'DELETE') onView(null);
        await onChanged();
    };

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get('name');
        const name = typeof value === 'string' ? value : '';
        if (form === 'rename' && current) void send(`/me/saved-lists/${current.id}`, 'PATCH', { name });
        else void send('/me/saved-lists', 'POST', { name });
    };

    return (
        <section aria-label={i18n.t('Danh sách việc đã lưu')} className="mb-4">
            <div className="flex flex-wrap gap-2">
                {views.map((item) => (
                    <Button
                        key={item.id ?? 'all'}
                        size="sm"
                        variant={view === item.id ? 'primary' : 'secondary'}
                        className="h-11 max-w-full break-all"
                        aria-pressed={view === item.id}
                        onClick={() => {
                            open(null);
                            onView(item.id);
                        }}
                    >
                        {item.name} ({item.count})
                    </Button>
                ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" className="h-11" onClick={() => open('create')}>
                    {i18n.t('Tạo danh sách')}
                </Button>
                {current && (
                    <>
                        <Button variant="ghost" size="sm" className="h-11" onClick={() => open('rename')}>
                            {i18n.t('Đổi tên')}
                        </Button>
                        <Button variant="ghost" size="sm" className="h-11" onClick={() => open('delete')}>
                            {i18n.t('Xoá danh sách')}
                        </Button>
                    </>
                )}
                <p className="text-[13px] text-muted">{i18n.t('Chỉ bạn xem được tên danh sách.')}</p>
            </div>
            {(form === 'create' || (form === 'rename' && current)) && (
                <form key={form} onSubmit={submit} className="mt-2 flex flex-wrap items-end gap-2">
                    <TextField label={i18n.t('Tên danh sách')} name="name" maxLength={50} required defaultValue={form === 'rename' ? current?.name : ''} />
                    <Button type="submit" loading={busy}>
                        {i18n.t('Lưu')}
                    </Button>
                    <Button variant="ghost" onClick={() => open(null)}>
                        {i18n.t('Huỷ')}
                    </Button>
                </form>
            )}
            {form === 'delete' && current && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <p>
                        {i18n.t('Xoá “')}
                        {current.name}
                        {i18n.t('”? Các việc làm vẫn được lưu.')}
                    </p>
                    <Button variant="secondary" loading={busy} onClick={() => void send(`/me/saved-lists/${current.id}`, 'DELETE')}>
                        {i18n.t('Xoá')}
                    </Button>
                    <Button variant="ghost" onClick={() => open(null)}>
                        {i18n.t('Huỷ')}
                    </Button>
                </div>
            )}
            {error && <Notice className="mt-2">{error}</Notice>}
        </section>
    );
};

export default SavedListBar;
