import i18n from '../../i18n';
import { useEffect, useState, type ReactNode } from 'react';
import Button from '../ui/Button';
import SystemPage from '../ui/SystemPage';
import { REST_URL } from '../../lib/config';
import { clearMaintenance, useMaintenance } from '../../lib/maintenance';

/** How often a page in maintenance looks again by itself. */
export const RECHECK_MS = 30_000;

/** Asks the API for one job. Anything but 503 (and a network error) means it is back. */
const serviceIsBack = async (): Promise<boolean> => {
    try {
        const response = await fetch(`${REST_URL}/jobs?page=1&pageSize=1`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        return response.status !== 503;
    } catch {
        return false;
    }
};

/** The maintenance screen (503). It replaces the app while the service is down, checks again every 30 s, and returns the app when the service answers. */
const MaintenanceGate = ({ children }: { children: ReactNode }) => {
    const down = useMaintenance();
    const [checking, setChecking] = useState(false);

    const check = async () => {
        setChecking(true);
        const back = await serviceIsBack();
        setChecking(false);
        if (back) clearMaintenance();
    };

    useEffect(() => {
        if (!down) return undefined;
        const timer = window.setInterval(() => {
            void check();
        }, RECHECK_MS);
        return () => window.clearInterval(timer);
    }, [down]);

    if (!down) return <>{children}</>;

    return (
        <SystemPage
            code="503"
            standalone
            title={i18n.t('JobHot đang bảo trì')}
            actions={
                <Button
                    size="lg"
                    loading={checking}
                    onClick={() => {
                        void check();
                    }}
                >
                    {i18n.t('Thử lại')}
                </Button>
            }
        >
            {i18n.t('Chúng tôi đang nâng cấp hệ thống và sẽ sớm quay lại. Trang sẽ tự kiểm tra lại sau mỗi 30 giây; dữ liệu của bạn được giữ nguyên.')}
        </SystemPage>
    );
};

export default MaintenanceGate;
