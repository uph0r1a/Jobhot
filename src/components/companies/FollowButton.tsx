import i18n from '../../i18n';
import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import Button from '../ui/Button';
import { useToast } from '../ui/Toast';
import { useLoginPrompt } from '../../providers/AppProviders';
import { rest } from '../../lib/api';

interface FollowButtonProps {
    companyId: number;
    name: string;
    following: boolean;
    /** Called after the server accepted the change. */
    onChanged: () => void;
}

/** NEW-185. A visitor who is not signed in is asked to; following is private and sends no e-mail. */
const FollowButton = ({ companyId, name, following, onChanged }: FollowButtonProps) => {
    const toast = useToast();
    const requireLogin = useLoginPrompt();
    const [busy, setBusy] = useState(false);

    const toggle = async () => {
        if (!requireLogin(i18n.t('để theo dõi công ty'))) return;
        setBusy(true);
        const result = await rest(`/me/followed-companies/${companyId}`, { method: following ? 'DELETE' : 'PUT' });
        setBusy(false);
        if (!result.ok) return toast(result.message || i18n.t('Không lưu được. Hãy thử lại.'), 'error');
        toast(following ? i18n.t('Đã bỏ theo dõi {{name}}', { name }) : i18n.t('Đang theo dõi {{name}}', { name }));
        onChanged();
    };

    const Icon = following ? Check : Plus;
    const words = following ? i18n.t('Đang theo dõi') : i18n.t('Theo dõi');
    return (
        <Button variant={following ? 'soft' : 'secondary'} loading={busy} onClick={() => void toggle()} aria-label={`${words} ${name}`}>
            <Icon className="size-4" aria-hidden="true" />
            {words}
        </Button>
    );
};

export default FollowButton;
