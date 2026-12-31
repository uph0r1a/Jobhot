import i18n from '../../i18n';
import { useState } from 'react';
import { Flag } from 'lucide-react';
import * as z from 'zod/mini';
import { PageHead, TableWrap, Th, Td, ConfirmDialog } from '../dashboard/kit';
import Pagination from '../dashboard/Pagination';
import Button from '../ui/Button';
import { EmptyState, ErrorState } from '../ui/States';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import { useRest } from '../../hooks/useRest';
import { rest } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { ADMIN_PAGE_SIZE } from './constants';

const report = z.object({ id: z.int(), jobId: z.int(), title: z.string(), company: z.string(), reporterEmail: z.string(), reason: z.string(), createdAt: z.string() });
const reports = z.object({ items: z.array(report), total: z.int(), page: z.int(), pageSize: z.int() });
type Report = z.infer<typeof report>;

/** FEAT-10: what seekers flagged, oldest first. */
const ReportsTab = ({ onChanged }: { onChanged: () => void }) => {
    const toast = useToast();
    const [page, setPage] = useState(1);
    const [busy, setBusy] = useState(false);
    const [removing, setRemoving] = useState<Report | null>(null);
    const list = useRest('/admin/reports', reports, { page, pageSize: ADMIN_PAGE_SIZE });
    const rows = list.data?.items ?? [];

    const act = async (path: string, method: 'POST' | 'DELETE', done: string) => {
        setBusy(true);
        const result = await rest(path, { method });
        setBusy(false);
        setRemoving(null);
        toast(result.ok ? done : result.message || i18n.t('Không thực hiện được'), result.ok ? 'success' : 'error');
        if (rows.length === 1 && page > 1) setPage(page - 1);
        else list.reload();
        onChanged();
    };

    return (
        <>
            <PageHead title={i18n.t('Báo cáo tin tuyển dụng')} sub={list.data ? i18n.t('{{total}} báo cáo chờ xử lý', { total: list.data.total }) : undefined} />
            {list.error && !list.data ? (
                <ErrorState message={list.error} onRetry={list.reload} className="rounded-card border border-line bg-surface" />
            ) : !list.data ? (
                <Skeleton className="h-48" />
            ) : rows.length === 0 ? (
                <EmptyState icon={Flag} title={i18n.t('Không có báo cáo chờ xử lý')} className="rounded-card border border-line bg-surface">
                    {i18n.t('Báo cáo từ người tìm việc sẽ xuất hiện ở đây.')}
                </EmptyState>
            ) : (
                <TableWrap>
                    <thead>
                        <tr>
                            <Th>{i18n.t('Bài đăng')}</Th>
                            <Th>{i18n.t('Lý do')}</Th>
                            <Th>{i18n.t('Người báo cáo')}</Th>
                            <Th>{i18n.t('Ngày')}</Th>
                            <Th>{i18n.t('Hành động')}</Th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((item) => (
                            <tr key={item.id}>
                                <Td className="max-w-56">
                                    <a href={`/jobs/${item.jobId}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 min-w-11 items-center font-bold underline">
                                        {item.title}
                                    </a>
                                    <p className="text-muted">{item.company}</p>
                                </Td>
                                <Td className="max-w-80 whitespace-pre-wrap break-words">{item.reason}</Td>
                                <Td className="text-muted">{item.reporterEmail}</Td>
                                <Td className="tnum whitespace-nowrap text-muted">{formatDate(item.createdAt)}</Td>
                                <Td>
                                    <div className="flex gap-2">
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            className="h-11 lg:h-9"
                                            disabled={busy}
                                            onClick={() => void act(`/admin/reports/${item.id}/dismiss`, 'POST', i18n.t('Đã bỏ qua báo cáo'))}
                                        >
                                            {i18n.t('Bỏ qua')}
                                        </Button>
                                        <Button variant="dangerSoft" size="sm" className="h-11 lg:h-9" disabled={busy} onClick={() => setRemoving(item)}>
                                            {i18n.t('Xóa tin')}
                                        </Button>
                                    </div>
                                </Td>
                            </tr>
                        ))}
                    </tbody>
                </TableWrap>
            )}
            {list.data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={list.data.total} onPage={setPage} disabled={list.loading} />}
            {removing && (
                <ConfirmDialog
                    title={i18n.t('Xóa bài đăng?')}
                    confirmLabel={i18n.t('Xóa bài đăng')}
                    loading={busy}
                    onClose={() => setRemoving(null)}
                    onConfirm={() => void act(`/admin/jobs/${removing.jobId}`, 'DELETE', i18n.t('Đã xóa bài đăng'))}
                >
                    {i18n.t('Xóa “{{title}}” của {{company}}? Mọi báo cáo về tin này cũng được đóng.', { title: removing.title, company: removing.company })}
                </ConfirmDialog>
            )}
        </>
    );
};

export default ReportsTab;
