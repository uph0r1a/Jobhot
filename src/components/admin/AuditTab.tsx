import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { PageHead, TableWrap, Th, Td } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Chip, { type ChipTone } from '../ui/Chip';
import { DenseSelect } from '../ui/Field';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useRest } from '../../hooks/useRest';
import type { Paged } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { AuditEntry } from '../../types/rest';
import { ADMIN_PAGE_SIZE } from './constants';

export const AUDIT_ACTIONS: Record<string, { label: string; tone: ChipTone }> = {
    'user.update': { label: 'Sửa người dùng', tone: 'info' },
    'user.delete': { label: 'Xóa người dùng', tone: 'danger' },
    'job.update': { label: 'Sửa bài đăng', tone: 'info' },
    'job.approve': { label: 'Duyệt bài đăng', tone: 'success' },
    'job.delete': { label: 'Xóa bài đăng', tone: 'danger' },
    'category.create': { label: 'Thêm danh mục', tone: 'success' },
    'category.update': { label: 'Sửa danh mục', tone: 'info' },
    'category.delete': { label: 'Xóa danh mục', tone: 'danger' },
};

/** Who did what, newest first. Append-only on the server: this screen has no way to edit or remove an entry. */
const AuditTab = () => {
    const [action, setAction] = useState('all');
    const [page, setPage] = useState(1);
    const list = useRest<Paged<AuditEntry>>('/admin/audit-log', { action: action === 'all' ? undefined : action, page, pageSize: ADMIN_PAGE_SIZE });
    const entries = list.data?.items ?? [];

    return (
        <>
            <PageHead title="Nhật ký quản trị" sub={list.data ? `${list.data.total} thao tác đã ghi` : 'Mọi thay đổi do quản trị viên thực hiện.'} />
            <div className="mb-4">
                <DenseSelect
                    aria-label="Lọc theo thao tác"
                    value={action}
                    onChange={(event) => {
                        setAction(event.target.value);
                        setPage(1);
                    }}
                >
                    <option value="all">Mọi thao tác</option>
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
                <div className="space-y-3" role="status" aria-label="Đang tải">
                    <Skeleton className="h-12" />
                    <Skeleton className="h-64" />
                </div>
            ) : entries.length === 0 ? (
                <EmptyState icon={ScrollText} title="Chưa có thao tác nào" className="rounded-card border border-line bg-surface">
                    {action === 'all' ? 'Các thay đổi của quản trị viên sẽ được ghi lại ở đây.' : 'Không có thao tác nào thuộc loại này.'}
                </EmptyState>
            ) : (
                <div className={list.loading ? 'opacity-60' : undefined} aria-busy={list.loading}>
                    <TableWrap>
                        <thead>
                            <tr>
                                {['Thời gian', 'Quản trị viên', 'Thao tác', 'Đối tượng', 'Chi tiết'].map((h) => (
                                    <Th key={h}>{h}</Th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {entries.map((entry) => {
                                const known = AUDIT_ACTIONS[entry.action];
                                return (
                                    <tr key={entry.id} className="hover:bg-cream">
                                        <Td className="tnum whitespace-nowrap text-muted">{formatDateTime(entry.createdAt)}</Td>
                                        <Td className="whitespace-nowrap">{entry.adminName || entry.adminEmail || `#${entry.adminId}`}</Td>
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
