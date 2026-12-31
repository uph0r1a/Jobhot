import i18n from '../../i18n';
import { useState } from 'react';
import { Download } from 'lucide-react';
import type * as z from 'zod/mini';
import Button from '../ui/Button';
import { useToast } from '../ui/Toast';
import { restAll, saveBlob } from '../../lib/api';
import { toCsv } from '../../lib/csv';

interface Props<T> {
    path: string;
    schema: z.ZodMiniType<T>;
    query: Record<string, string | undefined>;
    columns: [string, (row: T) => unknown][];
    fileName: string;
}

/** The rows of the current filters, read through the same guarded list route the table uses. */
const ExportButton = <T,>({ path, schema, query, columns, fileName }: Props<T>) => {
    const toast = useToast();
    const [busy, setBusy] = useState(false);

    const run = async () => {
        setBusy(true);
        const result = await restAll(path, schema, { query });
        setBusy(false);
        if (!result.ok || !result.data) return toast(result.message || i18n.t('Không xuất được dữ liệu'), 'error');
        saveBlob(
            toCsv(
                columns.map(([title]) => title),
                result.data.map((row) => columns.map(([, value]) => value(row))),
            ),
            fileName,
        );
        // restAll stops at 2,000 rows; say so instead of handing over a silently short file
        if (result.data.length >= 2000) toast(i18n.t('Tệp chỉ gồm 2000 dòng đầu. Hãy lọc hẹp hơn để xuất phần còn lại.'), 'error');
    };

    return (
        <Button variant="secondary" size="sm" className="h-11" loading={busy} onClick={() => void run()}>
            <Download className="size-4" aria-hidden="true" />
            {i18n.t('Xuất CSV')}
        </Button>
    );
};

export default ExportButton;
