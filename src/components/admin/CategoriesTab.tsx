import i18n from '../../i18n';
import { fromUrl, pageFromUrl, useUrlFilters } from '../../hooks/useUrlFilters';
import SortSelect from './SortSelect';
import { useState } from 'react';
import Pagination from '../dashboard/Pagination';
import { ADMIN_PAGE_SIZE } from './constants';
import { FolderTree, Plus } from 'lucide-react';
import { PageHead, ConfirmDialog } from '../dashboard/kit';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { DenseInput, SelectField, TextField } from '../ui/Field';
import { useDebounced } from '../../hooks/useDebounced';
import { EmptyState, ErrorState, Notice } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import { categorySchema } from '../../lib/formSchemas';
import { fieldErrors } from '../../lib/zod';
import { cleanQuery, cx } from '../../lib/format';
import type { AdminCategoryRow } from '../../types/rest';
import { CATEGORY_ICON_OPTIONS, CategoryIcon, DEFAULT_CATEGORY_ICON as DEFAULT_ICON, categoryIconOption } from '../../lib/categoryIcons';
import * as schemas from '../../lib/apiSchemas';
import type { CategoryBody } from '../../lib/api.generated';

interface CategoryForm {
    id: number | null;
    name: string;
    icon: string;
    version?: string;
}

const CategoriesTab = ({ onChanged }: { onChanged: () => void }) => {
    const toast = useToast();
    const [page, setPage] = useState(pageFromUrl);
    const [search, setSearch] = useState(() => fromUrl('q', ''));
    const [sort, setSort] = useState(() => fromUrl('sort', 'id', ['id', 'name', '-jobs']));
    const term = useDebounced(cleanQuery(search));
    useUrlFilters({ q: [search, ''], sort: [sort, 'id'], page: [page, 1] });
    const list = useRest('/admin/categories', schemas.paged(schemas.adminCategory), { search: term || undefined, sort, page, pageSize: ADMIN_PAGE_SIZE });
    const [modal, setModal] = useState<'add' | 'edit' | null>(null);
    const [form, setForm] = useState<CategoryForm>({ id: null, name: '', icon: DEFAULT_ICON });
    const [saving, setSaving] = useState(false);
    const [nameError, setNameError] = useState('');
    const [serverError, setServerError] = useState('');
    const [removing, setRemoving] = useState<AdminCategoryRow | null>(null);
    const [removingBusy, setRemovingBusy] = useState(false);
    // NEW-21: a category with postings is deleted only with another one to take them.
    const [replacement, setReplacement] = useState('');
    const needsReplacement = !!removing && removing.jobCount > 0;
    const others = useRest(needsReplacement ? '/categories' : null, schemas.paged(schemas.category), { pageSize: 100 });
    const choices = (others.data?.items ?? []).filter((c) => c.id !== removing?.id);

    const open = (mode: 'add' | 'edit', values: CategoryForm) => {
        setForm(values);
        setNameError('');
        setServerError('');
        setModal(mode);
    };

    const save = async () => {
        const name = cleanQuery(form.name);
        const invalid = fieldErrors(categorySchema, { name }).name;
        if (invalid) return setNameError(invalid);

        setSaving(true);
        const body = { name, icon: form.icon } satisfies CategoryBody;
        const result =
            modal === 'add' ? await rest('/admin/categories', { method: 'POST', body }) : await rest(`/admin/categories/${form.id}`, { method: 'PUT', body: { ...body, version: form.version } });
        setSaving(false);

        if (!result.ok) {
            // A taken name belongs on the name field; anything else is a general failure.
            if (result.code === 'admin.stale') {
                setModal(null);
                list.reload();
                toast(result.message || i18n.t('Bản ghi đã được thay đổi.'), 'error');
            } else if (result.code === 'category.name_taken') setNameError(result.message || i18n.t('Danh mục đã tồn tại.'));
            else setServerError(result.message || i18n.t('Có lỗi xảy ra. Vui lòng thử lại.'));
            return;
        }

        toast(modal === 'add' ? i18n.t('Đã thêm danh mục') : i18n.t('Đã cập nhật danh mục'));
        setModal(null);
        list.reload();
        onChanged();
    };

    const cats = list.data?.items ?? [];

    const remove = async () => {
        if (!removing) return;
        setRemovingBusy(true);
        const result = await rest(`/admin/categories/${removing.id}`, { method: 'DELETE', query: needsReplacement ? { replacementId: replacement } : undefined });
        setRemovingBusy(false);
        setRemoving(null);

        if (!result.ok) {
            // The counts on screen were old (a posting joined, or the replacement went): show the current ones.
            list.reload();
            others.reload();
            return toast(result.message || i18n.t('Không thể xóa danh mục'), 'error');
        }
        toast(i18n.t('Đã xóa danh mục'));
        // Deleting the only card of the last page leaves that page empty: go back one.
        if (cats.length === 1 && page > 1) setPage(page - 1);
        else list.reload();
        onChanged();
    };

    return (
        <>
            <PageHead
                title={i18n.t('Quản lý danh mục')}
                sub={list.data ? i18n.t('{{total}} danh mục {{value}}', { total: list.data.total, value: term ? i18n.t('phù hợp') : i18n.t('hiện có') }) : undefined}
                action={
                    <Button onClick={() => open('add', { id: null, name: '', icon: DEFAULT_ICON })}>
                        <Plus className="size-4" aria-hidden="true" />
                        {i18n.t('Thêm danh mục')}
                    </Button>
                }
            />

            <div className="mb-4 flex flex-wrap gap-3">
                <DenseInput
                    aria-label={i18n.t('Tìm danh mục')}
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder={i18n.t('Tìm theo tên')}
                    className="max-w-xs"
                />
                <SortSelect
                    value={sort}
                    onChange={(value) => {
                        setSort(value);
                        setPage(1);
                    }}
                    options={[
                        ['id', i18n.t('Thứ tự tạo')],
                        ['name', i18n.t('Tên A → Z')],
                        ['-jobs', i18n.t('Nhiều tin nhất')],
                    ]}
                />
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label={i18n.t('Đang tải')}>
                    <Skeleton className="h-16" />
                    <Skeleton className="h-16" />
                </div>
            ) : cats.length === 0 ? (
                <EmptyState icon={FolderTree} title={term ? i18n.t('Không tìm thấy danh mục') : i18n.t('Chưa có danh mục')} className="rounded-card border border-line bg-surface">
                    {term ? i18n.t('Thử đổi từ khóa tìm kiếm.') : i18n.t('Nhấn “Thêm danh mục” để bắt đầu.')}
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
                                <p className="tnum text-xs text-muted">{i18n.t('{{jobCount}} bài đăng', { jobCount: c.jobCount })}</p>
                            </div>
                            <div className="flex shrink-0 gap-2">
                                <Button
                                    variant="soft"
                                    size="sm"
                                    className="h-11 lg:h-9"
                                    aria-label={i18n.t('Sửa danh mục {{name}}', { name: c.name })}
                                    onClick={() => open('edit', { id: c.id, name: c.name, icon: categoryIconOption(c.icon).key, version: c.version })}
                                >
                                    {i18n.t('Sửa')}
                                </Button>
                                <Button
                                    variant="dangerSoft"
                                    size="sm"
                                    className="h-11 lg:h-9"
                                    aria-label={i18n.t('Xóa danh mục {{name}}', { name: c.name })}
                                    onClick={() => {
                                        setReplacement('');
                                        setRemoving(c);
                                    }}
                                >
                                    {i18n.t('Xóa')}
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}

            {modal && (
                <Dialog title={modal === 'add' ? i18n.t('Thêm danh mục mới') : i18n.t('Chỉnh sửa danh mục')} onClose={() => setModal(null)}>
                    <div className="flex flex-col gap-5">
                        {serverError && <Notice>{serverError}</Notice>}
                        <TextField
                            label={i18n.t('Tên danh mục')}
                            required
                            value={form.name}
                            error={nameError}
                            maxLength={100}
                            onChange={(event) => {
                                setForm((f) => ({ ...f, name: event.target.value }));
                                setNameError('');
                            }}
                            placeholder={i18n.t('Ví dụ: Công nghệ thông tin')}
                        />
                        <fieldset>
                            <legend className="mb-2 text-sm font-semibold">{i18n.t('Biểu tượng')}</legend>
                            <div className="flex flex-wrap gap-2">
                                {CATEGORY_ICON_OPTIONS.map(({ key, label: name, Icon }) => ({ key, Icon, label: i18n.t(name) })).map(({ key, label, Icon }) => (
                                    <button
                                        key={key}
                                        type="button"
                                        aria-label={i18n.t('Chọn biểu tượng {{label}}', { label })}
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
                            <span className="text-sm font-bold">{form.name || i18n.t('Xem trước danh mục')}</span>
                        </div>
                        <div className="flex justify-end gap-3">
                            <Button variant="secondary" onClick={() => setModal(null)}>
                                {i18n.t('Hủy')}
                            </Button>
                            <Button loading={saving} onClick={() => void save()}>
                                {modal === 'add' ? i18n.t('Thêm danh mục') : i18n.t('Lưu thay đổi')}
                            </Button>
                        </div>
                    </div>
                </Dialog>
            )}

            {removing && (
                <ConfirmDialog
                    title={i18n.t('Xóa danh mục?')}
                    confirmLabel={i18n.t('Xóa danh mục')}
                    loading={removingBusy}
                    disabled={needsReplacement && !replacement}
                    onClose={() => setRemoving(null)}
                    onConfirm={() => void remove()}
                >
                    {i18n.t('Xóa danh mục')} <strong className="text-ink">“{removing.name}”</strong>?{' '}
                    {needsReplacement ? i18n.t('Chọn danh mục nhận {{jobCount}} bài đăng của danh mục này.', { jobCount: removing.jobCount }) : i18n.t('Danh mục này chưa có bài đăng nào.')}
                    {needsReplacement &&
                        (others.error ? (
                            <ErrorState message={others.error} onRetry={others.reload} />
                        ) : others.data && choices.length === 0 ? (
                            <p className="mt-3">{i18n.t('Hãy tạo một danh mục khác trước.')}</p>
                        ) : (
                            <SelectField label={i18n.t('Danh mục thay thế')} className="mt-3 text-ink" value={replacement} onChange={(event) => setReplacement(event.target.value)}>
                                <option value="">{i18n.t('Chọn danh mục')}</option>
                                {choices.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name}
                                    </option>
                                ))}
                            </SelectField>
                        ))}
                </ConfirmDialog>
            )}
        </>
    );
};

export default CategoriesTab;
