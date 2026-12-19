import { useState } from 'react';
import { Users, Lock, LockOpen } from 'lucide-react';
import { PageHead, TableWrap, Th, Td, ConfirmDialog } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Chip from '../ui/Chip';
import Dialog from '../ui/Dialog';
import { TextField, SelectField, DenseInput, DenseSelect } from '../ui/Field';
import { EmptyState, ErrorState, Notice } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../../providers/AppProviders';
import { useRest } from '../../hooks/useRest';
import { useDebounced } from '../../hooks/useDebounced';
import { rest, type Paged } from '../../lib/api';
import { cleanQuery, formatDate } from '../../lib/format';
import type { UserStatus } from '../../types/api';
import type { AdminUserRow } from '../../types/rest';
import { ADMIN_PAGE_SIZE, ROLE } from './constants';

interface EditForm {
    fullName: string;
    email: string;
    role: 'user' | 'employer';
    status: UserStatus;
}

const UsersTab = ({ onChanged }: { onChanged: () => void }) => {
    const toast = useToast();
    const [search, setSearch] = useState('');
    const [role, setRole] = useState('all');
    const [status, setStatus] = useState('all');
    const [page, setPage] = useState(1);
    const term = useDebounced(cleanQuery(search));

    const list = useRest<Paged<AdminUserRow>>('/admin/users', {
        search: term || undefined,
        role: role === 'all' ? undefined : role,
        status: status === 'all' ? undefined : status,
        page,
        pageSize: ADMIN_PAGE_SIZE,
    });

    const [editing, setEditing] = useState<AdminUserRow | null>(null);
    const [form, setForm] = useState<EditForm | null>(null);
    const [formError, setFormError] = useState('');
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
        const result = await rest(`/admin/users/${user.id}`, { method: 'PATCH', body: { status: next } });
        setBusyId(null);

        if (!result.ok) return toast(result.message || 'Cập nhật thất bại', 'error');
        toast(next === 'suspended' ? 'Đã khóa tài khoản' : 'Đã mở khóa tài khoản');
        changed(status !== 'all');
    };

    const openEdit = (user: AdminUserRow) => {
        setEditing(user);
        setForm({ fullName: user.fullName, email: user.email, role: user.role, status: user.status });
        setFormError('');
    };

    const saveEdit = async () => {
        if (!editing || !form) return;

        const body: Record<string, string> = {};
        if (cleanQuery(form.fullName) !== editing.fullName) body['fullName'] = cleanQuery(form.fullName);
        if (cleanQuery(form.email) !== editing.email) body['email'] = cleanQuery(form.email);
        if (form.role !== editing.role) body['role'] = form.role;
        if (form.status !== editing.status) body['status'] = form.status;

        if (Object.keys(body).length === 0) return setEditing(null);

        setSaving(true);
        const result = await rest(`/admin/users/${editing.id}`, { method: 'PATCH', body });
        setSaving(false);

        if (!result.ok) return setFormError(result.message || 'Có lỗi xảy ra. Vui lòng thử lại.');
        toast('Đã cập nhật người dùng');
        setEditing(null);
        changed(role !== 'all' || status !== 'all');
    };

    const remove = async () => {
        if (!removing) return;
        setBusyId(removing.id);
        const result = await rest(`/admin/users/${removing.id}`, { method: 'DELETE' });
        setBusyId(null);
        setRemoving(null);

        if (!result.ok) return toast(result.message || 'Không thể xóa người dùng', 'error');
        toast('Đã xóa người dùng');
        changed(true);
    };

    const users = rows;
    const filtering = Boolean(term) || role !== 'all' || status !== 'all';

    return (
        <>
            <PageHead title="Quản lý người dùng" sub={list.data ? `${list.data.total} tài khoản${filtering ? ' phù hợp' : ' trong hệ thống'}` : undefined} />
            <div className="mb-4 flex flex-wrap gap-3">
                <DenseInput
                    aria-label="Tìm theo tên hoặc email"
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder="Tìm theo tên, email"
                    className="max-w-xs"
                />
                <DenseSelect
                    aria-label="Lọc theo vai trò"
                    value={role}
                    onChange={(event) => {
                        setRole(event.target.value);
                        setPage(1);
                    }}
                >
                    <option value="all">Tất cả vai trò</option>
                    <option value="user">Người tìm việc</option>
                    <option value="employer">Nhà tuyển dụng</option>
                </DenseSelect>
                <DenseSelect
                    aria-label="Lọc theo trạng thái"
                    value={status}
                    onChange={(event) => {
                        setStatus(event.target.value);
                        setPage(1);
                    }}
                >
                    <option value="all">Mọi trạng thái</option>
                    <option value="active">Hoạt động</option>
                    <option value="suspended">Bị khóa</option>
                </DenseSelect>
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-12" />
                    <Skeleton className="h-64" />
                </div>
            ) : users.length === 0 ? (
                <EmptyState icon={Users} title="Không tìm thấy người dùng" className="rounded-card border border-line bg-surface">
                    {filtering ? 'Thử đổi bộ lọc tìm kiếm.' : 'Chưa có người dùng nào.'}
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <TableWrap>
                        <thead>
                            <tr>
                                {['Người dùng', 'Email', 'Vai trò', 'Trạng thái', 'Ngày tạo', 'Hành động'].map((h) => (
                                    <Th key={h}>{h}</Th>
                                ))}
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
                                                <span className="font-bold">{u.fullName}</span>
                                            </div>
                                        </Td>
                                        <Td className="text-muted">{u.email}</Td>
                                        <Td>
                                            <Chip tone={roleConfig.tone}>{roleConfig.label}</Chip>
                                        </Td>
                                        <Td>
                                            <Chip tone={active ? 'success' : 'danger'}>{active ? 'Hoạt động' : 'Bị khóa'}</Chip>
                                        </Td>
                                        <Td className="tnum whitespace-nowrap text-muted">{formatDate(u.createdAt)}</Td>
                                        <Td>
                                            <div className="flex gap-2">
                                                <Button variant="soft" size="sm" onClick={() => openEdit(u)}>
                                                    Sửa
                                                </Button>
                                                <Button variant="outline" size="sm" disabled={busyId === u.id} onClick={() => void toggleLock(u)}>
                                                    {active ? <Lock className="size-4" aria-hidden="true" /> : <LockOpen className="size-4" aria-hidden="true" />}
                                                    {active ? 'Khóa' : 'Mở khóa'}
                                                </Button>
                                                <Button variant="dangerSoft" size="sm" disabled={busyId === u.id} onClick={() => setRemoving(u)}>
                                                    Xóa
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

            {editing && form && (
                <Dialog title="Chỉnh sửa người dùng" onClose={() => setEditing(null)}>
                    <div className="flex flex-col gap-4">
                        {formError && <Notice>{formError}</Notice>}
                        <TextField label="Họ và tên" value={form.fullName} maxLength={100} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />
                        <TextField label="Email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                        <SelectField label="Vai trò" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as EditForm['role'] })}>
                            <option value="user">Người tìm việc</option>
                            <option value="employer">Nhà tuyển dụng</option>
                        </SelectField>
                        <SelectField label="Trạng thái" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as UserStatus })}>
                            <option value="active">Hoạt động</option>
                            <option value="suspended">Bị khóa</option>
                        </SelectField>
                        <div className="flex justify-end gap-3">
                            <Button variant="outline" onClick={() => setEditing(null)}>
                                Hủy
                            </Button>
                            <Button loading={saving} onClick={() => void saveEdit()}>
                                Lưu thay đổi
                            </Button>
                        </div>
                    </div>
                </Dialog>
            )}

            {removing && (
                <ConfirmDialog title="Xóa tài khoản?" confirmLabel="Xóa tài khoản" loading={busyId === removing.id} onClose={() => setRemoving(null)} onConfirm={() => void remove()}>
                    Bạn có chắc muốn xóa tài khoản <strong className="text-ink">{removing.fullName}</strong>? Hành động này không thể hoàn tác.
                    {removing.role === 'employer' && ' Các tin tuyển dụng của nhà tuyển dụng này sẽ bị đóng.'}
                </ConfirmDialog>
            )}
        </>
    );
};

export default UsersTab;
