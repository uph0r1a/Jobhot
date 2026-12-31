import i18n from '../../i18n';
import { fromUrl, pageFromUrl, useUrlFilters } from '../../hooks/useUrlFilters';
import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { PageHead, TableWrap, Th, SortTh, Td } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Chip, { type ChipTone } from '../ui/Chip';
import { DenseInput, DenseSelect } from '../ui/Field';
import { useDebounced } from '../../hooks/useDebounced';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';
import { cleanQuery, formatDateTime } from '../../lib/format';
import { ADMIN_PAGE_SIZE } from './constants';
import * as schemas from '../../lib/apiSchemas';

export const AUDIT_ACTIONS: Record<string, { label: string; tone: ChipTone }> = {
    // NEW-128: taken on the server's command line, so no administrator is named (adminId 0).
    'admin.create': {
        get label() {
            return i18n.t('Tạo quản trị viên');
        },
        tone: 'success',
    },
    'admin.reset_password': {
        get label() {
            return i18n.t('Đặt lại mật khẩu quản trị');
        },
        tone: 'danger',
    },
    'admin.suspend': {
        get label() {
            return i18n.t('Khóa quản trị viên');
        },
        tone: 'danger',
    },
    'user.update': {
        get label() {
            return i18n.t('Sửa người dùng');
        },
        tone: 'info',
    },
    'user.delete': {
        get label() {
            return i18n.t('Xóa người dùng');
        },
        tone: 'danger',
    },
    'job.update': {
        get label() {
            return i18n.t('Sửa bài đăng');
        },
        tone: 'info',
    },
    'job.approve': {
        get label() {
            return i18n.t('Duyệt bài đăng');
        },
        tone: 'success',
    },
    'report.dismiss': {
        get label() {
            return i18n.t('Bỏ qua báo cáo');
        },
        tone: 'info',
    },
    'user.logo_remove': {
        get label() {
            return i18n.t('Gỡ logo công ty');
        },
        tone: 'danger',
    },
    'job.delete': {
        get label() {
            return i18n.t('Xóa bài đăng');
        },
        tone: 'danger',
    },
    'category.create': {
        get label() {
            return i18n.t('Thêm danh mục');
        },
        tone: 'success',
    },
    'category.update': {
        get label() {
            return i18n.t('Sửa danh mục');
        },
        tone: 'info',
    },
    'category.delete': {
        get label() {
            return i18n.t('Xóa danh mục');
        },
        tone: 'danger',
    },
    'message.status': {
        get label() {
            return i18n.t('Xử lý tin liên hệ');
        },
        tone: 'info',
    },
    'rating.publish': {
        get label() {
            return i18n.t('Công khai đánh giá');
        },
        tone: 'success',
    },
    'rating.unpublish': {
        get label() {
            return i18n.t('Ẩn đánh giá');
        },
        tone: 'info',
    },
};

/** Who did what, newest first. Append-only on the server: this screen has no way to edit or remove an entry. */
const AuditTab = () => {
    const [action, setAction] = useState(() => fromUrl('action', 'all', ['all', ...Object.keys(AUDIT_ACTIONS)]));
    const [page, setPage] = useState(pageFromUrl);
    const [search, setSearch] = useState(() => fromUrl('q', ''));
    const [sort, setSort] = useState(() => fromUrl('sort', '-created', ['created', '-created', 'action', '-action']));
    const term = useDebounced(cleanQuery(search));
    useUrlFilters({ q: [search, ''], action: [action, 'all'], sort: [sort, '-created'], page: [page, 1] });
    const sortBy = (value: string) => {
        setSort(value);
        setPage(1);
    };
    const list = useRest('/admin/audit-log', schemas.paged(schemas.auditEntry), { action: action === 'all' ? undefined : action, search: term || undefined, sort, page, pageSize: ADMIN_PAGE_SIZE });
    const entries = list.data?.items ?? [];

    return (
        <>
            <PageHead title={i18n.t('Nhật ký quản trị')} sub={list.data ? i18n.t('{{total}} thao tác đã ghi', { total: list.data.total }) : i18n.t('Mọi thay đổi do quản trị viên thực hiện.')} />
            <div className="mb-4 flex flex-wrap gap-3">
                <DenseInput
                    aria-label={i18n.t('Tìm trong nhật ký')}
                    type="search"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value);
                        setPage(1);
                    }}
                    placeholder={i18n.t('Tìm theo quản trị viên, đối tượng')}
                    className="max-w-xs"
                />
                <DenseSelect
                    aria-label={i18n.t('Lọc theo thao tác')}
                    value={action}
                    onChange={(event) => {
                        setAction(event.target.value);
                        setPage(1);
                    }}
                >
                    <option value="all">{i18n.t('Mọi thao tác')}</option>
                    {Object.entries(AUDIT_ACTIONS).map(([key, value]) => (
                        <option key={key} value={key}>
                            {value.label}
                        </option>
                    ))}
                </DenseSelect>
            </div>

            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <div className="space-y-3" role="status" aria-label={i18n.t('Đang tải')}>
                    <Skeleton className="h-12" />
                    <Skeleton className="h-64" />
                </div>
            ) : entries.length === 0 ? (
                <EmptyState icon={ScrollText} title={i18n.t('Chưa có thao tác nào')} className="rounded-card border border-line bg-surface">
                    {term ? i18n.t('Thử đổi từ khóa tìm kiếm.') : action === 'all' ? i18n.t('Các thay đổi của quản trị viên sẽ được ghi lại ở đây.') : i18n.t('Không có thao tác nào thuộc loại này.')}
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <TableWrap sticky>
                        <thead>
                            <tr>
                                <SortTh column="created" sort={sort} onSort={sortBy}>
                                    {i18n.t('Thời gian')}
                                </SortTh>
                                <Th>{i18n.t('Quản trị viên')}</Th>
                                <SortTh column="action" sort={sort} onSort={sortBy}>
                                    {i18n.t('Thao tác')}
                                </SortTh>
                                <Th>{i18n.t('Đối tượng')}</Th>
                                <Th>{i18n.t('Chi tiết')}</Th>
                            </tr>
                        </thead>
                        <tbody>
                            {entries.map((entry) => {
                                const known = AUDIT_ACTIONS[entry.action];
                                return (
                                    <tr key={entry.id} className="hover:bg-cream">
                                        <Td className="tnum whitespace-nowrap text-muted">{formatDateTime(entry.createdAt)}</Td>
                                        <Td className="whitespace-nowrap">{entry.adminName || entry.adminEmail || (entry.adminId === 0 ? i18n.t('Dòng lệnh') : `#${entry.adminId}`)}</Td>
                                        <Td>
                                            <Chip tone={known?.tone ?? 'neutral'}>{known?.label ?? entry.action}</Chip>
                                        </Td>
                                        <Td className="max-w-64">
                                            <p className="truncate font-bold">{entry.targetLabel || `${entry.targetType} #${entry.targetId ?? '?'}`}</p>
                                            {entry.targetId !== null && <p className="tnum text-xs text-muted">{`${entry.targetType} #${entry.targetId}`}</p>}
                                        </Td>
                                        <Td className="max-w-64 text-muted">{entry.details || '—'}</Td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </TableWrap>
                </div>
            )}

            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}
        </>
    );
};

export default AuditTab;
