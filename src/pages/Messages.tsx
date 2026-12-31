import i18n from '../i18n';
import { useSearchParams } from 'react-router-dom';
import Inbox, { type RequestInbox } from '../components/messages/Inbox';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { useSession } from '../lib/auth';
import type { z } from '../lib/zod';
const request: RequestInbox = async <T,>(path: string, body?: object, schema?: z.ZodMiniType<T>) => {
    const result = await rest<T>('/messages' + path, body ? { method: 'POST', body } : { schema });
    if (!result.ok) throw new Error(result.message);
    return result.data as T;
};
export default function Messages() {
    useDocumentTitle(i18n.t('Tin nhắn'));
    const [params] = useSearchParams();
    const session = useSession();
    return <Inbox key={session.email} request={request} initial={Number(params.get('application')) || undefined} />;
}
