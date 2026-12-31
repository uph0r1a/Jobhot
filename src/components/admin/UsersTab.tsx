import i18n from '../../i18n';
import { fromUrl, pageFromUrl, useUrlFilters } from '../../hooks/useUrlFilters';
import { useState } from 'react';
import { Users, Lock, LockOpen } from 'lucide-react';
import ExportButton from './ExportButton';
import { PageHead, TableWrap, Th, SortTh, Td, ConfirmDialog } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import Dialog from '../ui/Dialog';
import { TextField, SelectField, DenseInput, DenseSelect } from '../ui/Field';
import { EmptyState, ErrorState, Notice } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { useRest } from '../../hooks/useRest';
import { useDebounced } from '../../hooks/useDebounced';
import { rest } from '../../lib/api';
import { userEditSchema, type UserEdit } from '../../lib/formSchemas';
import { fieldErrors } from '../../lib/zod';
import { cleanQuery, formatDate } from '../../lib/format';
import type { UserStatus } from '../../types/api';
import type { AdminUserRow } from '../../types/rest';
import { ADMIN_PAGE_SIZE, ROLE } from './constants';
import * as schemas from '../../lib/apiSchemas';
import type { AdminUserBody, EmployerVerificationBody } from '../../lib/api.generated';

interface EditForm {
    fullName: string;
    email: string;
    role: 'user' | 'employer';
    status: UserStatus;
}

const UsersTab = ({ onChanged }: { onChanged: () => void }) => {
    const toast = useToast();
    const [search, setSearch] = useState(() => fromUrl('q', ''));
    const [role, setRole] = useState(() => fromUrl('role', 'all', ['all', 'user', 'employer']));
    const [status, setStatus] = useState(() => fromUrl('status', 'all', ['all', 'active', 'suspended']));
    const [page, setPage] = useState(pageFromUrl);
    const [logoOf, setLogoOf] = useState<AdminUserRow | null>(null);
    const [sort, setSort] = useState(() => fromUrl('sort', '-created', ['name', '-name', 'email', '-email', 'created', '-created']));
    const term = useDebounced(cleanQuery(search));
    useUrlFilters({ q: [search, ''], role: [role, 'all'], status: [status, 'all'], sort: [sort, '-created'], page: [page, 1] });
    const sortBy = (value: string) => {
        setSort(value);
        setPage(1);
    };

    const list = useRest('/admin/users', schemas.paged(schemas.adminUser), {
        search: term || undefined,
        role: role === 'all' ? undefined : role,
        status: status === 'all' ? undefined : status,
        sort,
        page,
        pageSize: ADMIN_PAGE_SIZE,
    });

    const [editing, setEditing] = useState<AdminUserRow | null>(null);
    const [form, setForm] = useState<EditForm | null>(null);
    const [formError, setFormError] = useState('');
    const [fieldError, setFieldError] = useState<ReturnType<typeof fieldErrors<UserEdit>>>({});
    const [saving, setSaving] = useState(false);
    const [removing, setRemoving] = useState<AdminUserRow | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    const rows = list.data?.items ?? [];

    // Refetch the list and the counters. When the change took the last row off a later page (deleted, or moved out of a
    // filtered list), step back one page first.
    const changed = (removesRow: boolean) => {
        if (removesRow && page > 1 && rows.length === 1) setPage(page - 1);
        list.reload();
        onChanged();
    };

    const toggleLock = async (user: AdminUserRow) => {
        const next: UserStatus = user.status === 'active' ? 'suspended' : 'active';
        setBusyId(user.id);
        const result = await rest(`/admin/users/${user.id}`, { method: 'PATCH', body: { status: next, version: user.version } satisfies AdminUserBody });
        setBusyId(null);

        if (!result.ok) {
            if (result.status === 409) changed(false);
            return toast(result.message || i18n.t('Cập nhật thất bại'), 'error');
        }
        toast(next === 'suspended' ? i18n.t('Đã khóa tài khoản') : i18n.t('Đã mở khóa tài khoản'));
        changed(status !== 'all');
    };

    const toggleVerified = async (user: AdminUserRow) => {
        setBusyId(user.id);
        const result = await rest(`/admin/users/${user.id}/verification`, { method: 'PUT', body: { verified: !user.verified, company: user.company ?? '' } satisfies EmployerVerificationBody });
        setBusyId(null);

        if (!result.ok) {
            if (result.status === 409) changed(false);
            return toast(result.message || i18n.t('Cập nhật thất bại'), 'error');
        }
        toast(user.verified ? i18n.t('Đã bỏ xác minh') : i18n.t('Đã xác minh nhà tuyển dụng'));
        changed(false);
    };

    const removeLogo = async (user: AdminUserRow) => {
        setBusyId(user.id);
        const result = await rest(`/admin/users/${user.id}/logo`, { method: 'DELETE' });
        setBusyId(null);
        setLogoOf(null);
        toast(result.ok ? i18n.t('Đã gỡ logo công ty') : result.message || i18n.t('Không gỡ được logo'), result.ok ? 'success' : 'error');
    };

    const openEdit = (user: AdminUserRow) => {
        setEditing(user);
        setForm({ fullName: user.fullName, email: user.email, role: user.role, status: user.status });
        setFormError('');
        setFieldError({});
    };

    const saveEdit = async () => {
        if (!editing || !form) return;

        const body: Partial<Record<keyof AdminUserBody, string>> = {};
        if (cleanQuery(form.fullName) !== editing.fullName) body.fullName = cleanQuery(form.fullName);
        if (cleanQuery(form.email) !== editing.email) body.email = cleanQuery(form.email);
        if (form.role !== editing.role) body.role = form.role;
        if (form.status !== editing.status) body.status = form.status;

        if (Object.keys(body).length === 0) return setEditing(null);

        const invalid = fieldErrors(userEditSchema, body as UserEdit);
        setFieldError(invalid);
        if (Object.keys(invalid).length > 0) return;

        setSaving(true);
        const result = await rest(`/admin/users/${editing.id}`, { method: 'PATCH', body: { ...body, version: editing.version } });
        setSaving(false);

        if (!result.ok) {
            if (result.code !== 'admin.stale') return setFormError(result.message || i18n.t('Có lỗi xảy ra. Vui lòng thử lại.'));
            setEditing(null);
            changed(false);
            return toast(result.message || i18n.t('Bản ghi đã được thay đổi.'), 'error');
        }
        toast(i18n.t('Đã cập nhật người dùng'));
        setEditing(null);
        changed(role !== 'all' || status !== 'all');
    };

    const remove = async () => {
        if (!removing) return;
        setBusyId(removing.id);
        const result = await rest(`/admin/users/${removing.id}`, { method: 'DELETE' });
        setBusyId(null);
        setRemoving(null);

        if (!result.ok) return toast(result.message || i18n.t('Không thể xóa người dùng'), 'error');
        toast(i18n.t('Đã xóa người dùng'));
        changed(true);
    };

    const users = rows;
    const filtering = Boolean(term) || role !== 'all' || status !== 'all';

    return (
        <>
            <PageHead
                title={i18n.t('Quản lý người dùng')}
                sub={list.data ? i18n.t('{{total}} tài khoản{{value}}', { total: list.data.total, value: filtering ? i18n.t(' phù hợp') : i18n.t(' trong hệ thống') }) : undefined}
                action={
                    <ExportButton
                        path="/admin/users"
                        schema={schemas.adminUser}
                        query={{ search: term || undefined, role: role === 'all' ? undefined : role, status: status === 'all' ? undefined : status, sort }}
                        fileName="jobhot-nguoi-dung.csv"
                        columns={[
                            ['ID', (u) => u.id],
                            ['Họ tên', (u) => u.fullName],
                            ['Email', (u) => u.email],
                            ['Vai trò', (u) => u.role],
                            ['Trạng thái', (u) => u.status],
                            ['Công ty', (u) => u.company],
                            ['Ngày tạo', (u) => u.createdAt],
                        ]}
                    />
                }
            />
            <div className="mb-4 flex flex-wrap gap-3">
                <DenseInput
                    aria-label={i18n.t('Tìm theo tên hoặc email')}
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder={i18n.t('Tìm theo tên, email')}
                    className="max-w-xs"
                />
                <DenseSelect
                    aria-label={i18n.t('Lọc theo vai trò')}
                    value={role}
                    onChange={(event) => {
                        setRole(event.target.value);
                        setPage(1);
                    }}
                >
                    <option value="all">{i18n.t('Tất cả vai trò')}</option>
                    <option value="user">{i18n.t('Người tìm việc')}</option>
                    <option value="employer">{i18n.t('Nhà tuyển dụng')}</option>
                </DenseSelect>
                <DenseSelect
                    aria-label={i18n.t('Lọc theo trạng thái')}
                    value={status}
                    onChange={(event) => {
                        setStatus(event.target.value);
                        setPage(1);
                    }}
                >
                    <option value="all">{i18n.t('Mọi trạng thái')}</option>
                    <option value="active">{i18n.t('Hoạt động')}</option>
                    <option value="suspended">{i18n.t('Bị khóa')}</option>
                </DenseSelect>
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label={i18n.t('Đang tải')}>
                    <Skeleton className="h-12" />
                    <Skeleton className="h-64" />
                </div>
            ) : users.length === 0 ? (
                <EmptyState icon={Users} title={i18n.t('Không tìm thấy người dùng')} className="rounded-card border border-line bg-surface">
                    {filtering ? i18n.t('Thử đổi bộ lọc tìm kiếm.') : i18n.t('Chưa có người dùng nào.')}
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <TableWrap sticky>
                        <thead>
                            <tr>
                                <SortTh column="name" sort={sort} onSort={sortBy}>
                                    {i18n.t('Người dùng')}
                                </SortTh>
                                <SortTh column="email" sort={sort} onSort={sortBy}>
                                    Email
                                </SortTh>
                                <Th>{i18n.t('Vai trò')}</Th>
                                <Th>{i18n.t('Trạng thái')}</Th>
                                <SortTh column="created" sort={sort} onSort={sortBy}>
                                    {i18n.t('Ngày tạo')}
                                </SortTh>
                                <Th>{i18n.t('Hành động')}</Th>
                            </tr>
                        </thead>
                        <tbody>
                            {users.map((u) => {
                                const roleConfig = ROLE[u.role] ?? ROLE.user;
                                const active = u.status === 'active';
                                return (
                                    <tr key={u.id} className="hover:bg-cream">
                                        <Td>
                                            <div className="flex items-center gap-3">
                                                <Avatar name={u.fullName} size="sm" />
                                                <div>
                                                    <span className="font-bold">{u.fullName}</span>
                                                    {u.role === 'employer' && u.company && (
                                                        <p className="max-w-64 text-[13px] text-muted">
                                                            {u.company} · MST: {u.taxCode || i18n.t('chưa có')} · {u.website || i18n.t('chưa có website')}
                                                            {u.emailDomainMatch ? i18n.t(' · email khớp tên miền') : i18n.t(' · email không khớp tên miền')}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        </Td>
                                        <Td className="text-muted">{u.email}</Td>
                                        <Td>
                                            <Chip tone={roleConfig.tone}>{roleConfig.label}</Chip>
                                        </Td>
                                        <Td>
                                            <Chip tone={active ? 'success' : 'danger'}>{active ? i18n.t('Hoạt động') : i18n.t('Bị khóa')}</Chip>
                                        </Td>
                                        <Td className="tnum whitespace-nowrap text-muted">{formatDate(u.createdAt)}</Td>
                                        <Td>
                                            <div className="flex gap-2">
                                                <Button variant="soft" size="sm" className="h-11 lg:h-9" onClick={() => openEdit(u)}>
                                                    {i18n.t('Sửa')}
                                                </Button>
                                                {u.role === 'employer' && u.company && (
                                                    <Button
                                                        variant={u.verified ? 'secondary' : 'soft'}
                                                        size="sm"
                                                        className="h-11 lg:h-9"
                                                        disabled={busyId === u.id}
                                                        onClick={() => void toggleVerified(u)}
                                                    >
                                                        {u.verified ? i18n.t('Bỏ xác minh') : i18n.t('Xác minh')}
                                                    </Button>
                                                )}
                                                {u.role === 'employer' && u.company && (
                                                    <Button variant="secondary" size="sm" className="h-11 lg:h-9" disabled={busyId === u.id} onClick={() => setLogoOf(u)}>
                                                        {i18n.t('Gỡ logo')}
                                                    </Button>
                                                )}
                                                <Button variant="secondary" size="sm" className="h-11 lg:h-9" disabled={busyId === u.id} onClick={() => void toggleLock(u)}>
                                                    {active ? <Lock className="size-4" aria-hidden="true" /> : <LockOpen className="size-4" aria-hidden="true" />}
                                                    {active ? i18n.t('Khóa') : i18n.t('Mở khóa')}
                                                </Button>
                                                <Button variant="dangerSoft" size="sm" className="h-11 lg:h-9" disabled={busyId === u.id} onClick={() => setRemoving(u)}>
                                                    {i18n.t('Xóa')}
                                                </Button>
                                            </div>
                                        </Td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </TableWrap>
                </div>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}

            {logoOf && (
                <ConfirmDialog
                    title={i18n.t('Gỡ logo công ty?')}
                    confirmLabel={i18n.t('Gỡ logo')}
                    loading={busyId === logoOf.id}
                    onClose={() => setLogoOf(null)}
                    onConfirm={() => void removeLogo(logoOf)}
                >
                    {i18n.t('Logo của {{company}} sẽ bị xóa. Nhà tuyển dụng có thể tải logo khác lên.', { company: logoOf.company })}
                </ConfirmDialog>
            )}

            {editing && form && (
                <Dialog title={i18n.t('Chỉnh sửa người dùng')} onClose={() => setEditing(null)}>
                    <div className="flex flex-col gap-4">
                        {formError && <Notice>{formError}</Notice>}
                        <TextField
                            label={i18n.t('Họ và tên')}
                            value={form.fullName}
                            maxLength={100}
                            error={fieldError.fullName}
                            onChange={(event) => setForm({ ...form, fullName: event.target.value })}
                        />
                        <TextField label="Email" type="email" value={form.email} error={fieldError.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                        <SelectField label={i18n.t('Vai trò')} value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as EditForm['role'] })}>
                            <option value="user">{i18n.t('Người tìm việc')}</option>
                            <option value="employer">{i18n.t('Nhà tuyển dụng')}</option>
                        </SelectField>
                        <SelectField label={i18n.t('Trạng thái')} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as UserStatus })}>
                            <option value="active">{i18n.t('Hoạt động')}</option>
                            <option value="suspended">{i18n.t('Bị khóa')}</option>
                        </SelectField>
                        <div className="flex justify-end gap-3">
                            <Button variant="secondary" onClick={() => setEditing(null)}>
                                {i18n.t('Hủy')}
                            </Button>
                            <Button loading={saving} onClick={() => void saveEdit()}>
                                {i18n.t('Lưu thay đổi')}
                            </Button>
                        </div>
                    </div>
                </Dialog>
            )}

            {removing && (
                <ConfirmDialog
                    title={i18n.t('Xóa tài khoản?')}
                    confirmLabel={i18n.t('Xóa tài khoản')}
                    loading={busyId === removing.id}
                    onClose={() => setRemoving(null)}
                    onConfirm={() => void remove()}
                >
                    {i18n.t('Bạn có chắc muốn xóa tài khoản')} <strong className="text-ink">{removing.fullName}</strong>
                    {i18n.t('? Hành động này không thể hoàn tác.')}
                    {removing.role === 'employer' && i18n.t(' Các tin tuyển dụng của nhà tuyển dụng này sẽ bị đóng.')}
                </ConfirmDialog>
            )}
        </>
    );
};

export default UsersTab;
