import { useState } from 'react';
import Pagination from '../dashboard/Pagination';
import { ADMIN_PAGE_SIZE } from './constants';
import { FolderTree, Plus } from 'lucide-react';
import { PageHead, ConfirmDialog } from '../dashboard/kit';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { TextField } from '../ui/Field';
import { EmptyState, ErrorState, Notice } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../../providers/AppProviders';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import { cleanQuery, cx } from '../../lib/format';
import type { Paged } from '../../lib/api';
import type { AdminCategoryRow } from '../../types/rest';
import { CATEGORY_ICON_OPTIONS, CategoryIcon, DEFAULT_CATEGORY_ICON as DEFAULT_ICON, categoryIconOption } from '../../lib/categoryIcons';

interface CategoryForm {
    id: number | null;
    name: string;
    icon: string;
}

const CategoriesTab = ({ onChanged }: { onChanged: () => void }) => {
    const toast = useToast();
    const [page, setPage] = useState(1);
    const list = useRest<Paged<AdminCategoryRow>>('/admin/categories', { page, pageSize: ADMIN_PAGE_SIZE });
    const [modal, setModal] = useState<'add' | 'edit' | null>(null);
    const [form, setForm] = useState<CategoryForm>({ id: null, name: '', icon: DEFAULT_ICON });
    const [saving, setSaving] = useState(false);
    const [nameError, setNameError] = useState('');
    const [serverError, setServerError] = useState('');
    const [removing, setRemoving] = useState<AdminCategoryRow | null>(null);
    const [removingBusy, setRemovingBusy] = useState(false);

    const open = (mode: 'add' | 'edit', values: CategoryForm) => {
        setForm(values);
        setNameError('');
        setServerError('');
        setModal(mode);
    };

    const save = async () => {
        const name = cleanQuery(form.name);
        if (!name) return setNameError('Tên danh mục không được để trống.');

        setSaving(true);
        const body = { name, icon: form.icon };
        const result = modal === 'add' ? await rest('/admin/categories', { method: 'POST', body }) : await rest(`/admin/categories/${form.id}`, { method: 'PUT', body });
        setSaving(false);

        if (!result.ok) {
            // A taken name belongs on the name field; anything else is a general failure.
            if (result.code === 'category.name_taken') setNameError(result.message || 'Danh mục đã tồn tại.');
            else setServerError(result.message || 'Có lỗi xảy ra. Vui lòng thử lại.');
            return;
        }

        toast(modal === 'add' ? 'Đã thêm danh mục' : 'Đã cập nhật danh mục');
        setModal(null);
        list.reload();
        onChanged();
    };

    const cats = list.data?.items ?? [];

    const remove = async () => {
        if (!removing) return;
        setRemovingBusy(true);
        const result = await rest(`/admin/categories/${removing.id}`, { method: 'DELETE' });
        setRemovingBusy(false);
        setRemoving(null);

        if (!result.ok) return toast(result.message || 'Không thể xóa danh mục', 'error');
        toast('Đã xóa danh mục');
        // Deleting the only card of the last page leaves that page empty: go back one.
        if (cats.length === 1 && page > 1) setPage(page - 1);
        else list.reload();
        onChanged();
    };

    return (
        <>
            <PageHead
                title="Quản lý danh mục"
                sub={list.data ? `${list.data.total} danh mục hiện có` : undefined}
                action={
                    <Button onClick={() => open('add', { id: null, name: '', icon: DEFAULT_ICON })}>
                        <Plus className="size-4" aria-hidden="true" />
                        Thêm danh mục
                    </Button>
                }
            />

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-16" />
                    <Skeleton className="h-16" />
                </div>
            ) : cats.length === 0 ? (
                <EmptyState icon={FolderTree} title="Chưa có danh mục" className="rounded-card border border-line bg-surface">
                    Nhấn “Thêm danh mục” để bắt đầu.
                </EmptyState>
            ) : (
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {cats.map((c) => (
                        <li key={c.id} className="flex items-center gap-3 rounded-card border border-line bg-surface p-4">
                            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-sunken" aria-hidden="true">
                                <CategoryIcon icon={c.icon} className="size-6" />
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold">{c.name}</p>
                                <p className="tnum text-xs text-muted">{c.jobCount} bài đăng</p>
                            </div>
                            <div className="flex shrink-0 gap-2">
                                <Button variant="soft" size="sm" aria-label={`Sửa danh mục ${c.name}`} onClick={() => open('edit', { id: c.id, name: c.name, icon: categoryIconOption(c.icon).key })}>
                                    Sửa
                                </Button>
                                <Button variant="dangerSoft" size="sm" aria-label={`Xóa danh mục ${c.name}`} onClick={() => setRemoving(c)}>
                                    Xóa
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}

            {modal && (
                <Dialog title={modal === 'add' ? 'Thêm danh mục mới' : 'Chỉnh sửa danh mục'} onClose={() => setModal(null)}>
                    <div className="flex flex-col gap-5">
                        {serverError && <Notice>{serverError}</Notice>}
                        <TextField
                            label="Tên danh mục"
                            required
                            value={form.name}
                            error={nameError}
                            maxLength={100}
                            onChange={(event) => {
                                setForm((f) => ({ ...f, name: event.target.value }));
                                setNameError('');
                            }}
                            placeholder="Ví dụ: Công nghệ thông tin"
                        />
                        <fieldset>
                            <legend className="mb-2 text-sm font-semibold">Biểu tượng</legend>
                            <div className="flex flex-wrap gap-2">
                                {CATEGORY_ICON_OPTIONS.map(({ key, label, Icon }) => (
                                    <button
                                        key={key}
                                        type="button"
                                        aria-label={`Chọn biểu tượng ${label}`}
                                        aria-pressed={form.icon === key}
                                        onClick={() => setForm((f) => ({ ...f, icon: key }))}
                                        className={cx(
                                            'flex size-11 items-center justify-center rounded-control border-2 focus-ring',
                                            form.icon === key ? 'border-ink bg-sunken' : 'border-line hover:bg-sunken',
                                        )}
                                    >
                                        <Icon className="size-5" aria-hidden="true" />
                                    </button>
                                ))}
                            </div>
                        </fieldset>
                        <div className="flex items-center gap-3 rounded-control bg-sunken px-4 py-3">
                            <CategoryIcon icon={form.icon} className="size-5" />
                            <span className="text-sm font-bold">{form.name || 'Xem trước danh mục'}</span>
                        </div>
                        <div className="flex justify-end gap-3">
                            <Button variant="outline" onClick={() => setModal(null)}>
                                Hủy
                            </Button>
                            <Button loading={saving} onClick={() => void save()}>
                                {modal === 'add' ? 'Thêm danh mục' : 'Lưu thay đổi'}
                            </Button>
                        </div>
                    </div>
                </Dialog>
            )}

            {removing && (
                <ConfirmDialog title="Xóa danh mục?" confirmLabel="Xóa danh mục" loading={removingBusy} onClose={() => setRemoving(null)} onConfirm={() => void remove()}>
                    Xóa danh mục <strong className="text-ink">“{removing.name}”</strong>?{' '}
                    {removing.jobCount > 0 ? `${removing.jobCount} bài đăng thuộc danh mục này sẽ không còn danh mục.` : 'Danh mục này chưa có bài đăng nào.'}
                </ConfirmDialog>
            )}
        </>
    );
};

export default CategoriesTab;
