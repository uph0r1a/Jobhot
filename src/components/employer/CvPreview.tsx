import i18n from '../../i18n';
import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import Button from '../ui/Button';
import { Notice } from '../ui/States';
import { restDownload } from '../../lib/api';

/**
 * Shows a candidate's PDF CV inside the profile dialog. The file is fetched with the employer's own session and framed from memory
 * (`frame-src blob:` in deploy/Caddyfile). Only a PDF is framed, and its type is forced, so the frame can never run a page.
 * Word files and browsers without a PDF viewer (many phones) use the download button instead.
 */
const CvPreview = ({ applicationId }: { applicationId: number }) => {
    const [url, setUrl] = useState('');
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');

    useEffect(
        () => () => {
            if (url) URL.revokeObjectURL(url);
        },
        [url],
    );

    const show = async () => {
        setMessage('');
        if (navigator.pdfViewerEnabled === false) return setMessage(i18n.t('Trình duyệt này không hiển thị được PDF. Hãy tải CV về máy.'));
        setLoading(true);
        const result = await restDownload(`/employer/applications/${applicationId}/cv`);
        setLoading(false);
        if (!result.ok || !result.blob) return setMessage(result.message || i18n.t('Không tải được CV.'));
        if (result.blob.type !== 'application/pdf') return setMessage(i18n.t('Chỉ xem trước được CV dạng PDF. Hãy tải CV về máy.'));
        setUrl(URL.createObjectURL(new Blob([result.blob], { type: 'application/pdf' })));
    };

    return (
        <div className="mt-3">
            <Button variant="secondary" size="sm" className="h-11" loading={loading} onClick={() => (url ? setUrl('') : void show())}>
                {url ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                {url ? i18n.t('Ẩn CV') : i18n.t('Xem trước CV')}
            </Button>
            {message && (
                <Notice tone="info" className="mt-3">
                    {message}
                </Notice>
            )}
            {url && <iframe title={i18n.t('Xem trước CV')} src={url} className="mt-3 h-[60vh] w-full rounded-control border border-line" />}
        </div>
    );
};

export default CvPreview;
