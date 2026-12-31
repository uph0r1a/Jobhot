import i18n from '../../i18n';
import { useState } from 'react';
import { Link2, Share2, Smartphone } from 'lucide-react';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { useToast } from '../ui/Toast';

interface Props {
    title: string;
    text: string;
    /** Defaults to the page the person is on. */
    url?: string;
}

/**
 * FEAT-17. Plain links only: the networks' own widgets are third-party scripts, which the CSP blocks and which would follow every reader.
 * Zalo publishes no share address that works without its script, so its link opens Zalo with the job's address already copied.
 */
const ShareButton = ({ title, text, url }: Props) => {
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const link = url ?? window.location.href;
    const encoded = encodeURIComponent(link);
    const canShare = typeof navigator.share === 'function';

    const copy = async (done: string) => {
        try {
            await navigator.clipboard.writeText(link);
            toast(done);
        } catch {
            toast(i18n.t('Không sao chép được. Hãy chọn liên kết trong ô và sao chép.'), 'error');
        }
    };

    const shareWithSystem = async () => {
        try {
            await navigator.share({ title, text, url: link });
        } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') return; // closed the share sheet
            toast(i18n.t('Không thể chia sẻ. Hãy sao chép liên kết.'), 'error');
        }
    };

    const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

    return (
        <>
            <Button variant="ghost" size="md" onClick={() => setOpen(true)} aria-label={i18n.t('Chia sẻ việc làm')} aria-haspopup="dialog">
                <Share2 className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">{i18n.t('Chia sẻ')}</span>
            </Button>
            {open && (
                <Dialog size="sm" variant="sheet" title={i18n.t('Chia sẻ việc làm')} onClose={() => setOpen(false)}>
                    <input
                        readOnly
                        value={link}
                        aria-label={i18n.t('Liên kết việc làm')}
                        onFocus={(event) => event.target.select()}
                        className="h-11 w-full rounded-control border-[1.5px] border-line-strong bg-sunken px-3 text-base focus-ring"
                    />
                    <div className="mt-3 flex flex-col gap-2">
                        <Button size="lg" onClick={() => void copy(i18n.t('Đã sao chép liên kết'))}>
                            <Link2 className="size-4" aria-hidden="true" />
                            {i18n.t('Sao chép liên kết')}
                        </Button>
                        <Button as="a" variant="secondary" size="lg" href={`https://www.facebook.com/sharer/sharer.php?u=${encoded}`} {...external}>
                            Facebook
                        </Button>
                        {/* The copy starts inside the click, while this page still has focus; the link then opens Zalo. */}
                        <Button
                            as="a"
                            variant="secondary"
                            size="lg"
                            href="https://chat.zalo.me/"
                            {...external}
                            aria-describedby="zalo-hint"
                            onClick={() => void copy(i18n.t('Đã sao chép liên kết. Dán vào cuộc trò chuyện Zalo.'))}
                        >
                            Zalo
                        </Button>
                        <p id="zalo-hint" className="text-sm text-muted">
                            {i18n.t('Zalo: liên kết được sao chép sẵn, bạn chỉ cần dán vào cuộc trò chuyện.')}
                        </p>
                        <Button as="a" variant="secondary" size="lg" href={`https://www.linkedin.com/sharing/share-offsite/?url=${encoded}`} {...external}>
                            LinkedIn
                        </Button>
                        {canShare && (
                            <Button variant="ghost" size="lg" onClick={() => void shareWithSystem()}>
                                <Smartphone className="size-4" aria-hidden="true" />
                                {i18n.t('Ứng dụng khác')}
                            </Button>
                        )}
                    </div>
                </Dialog>
            )}
        </>
    );
};

export default ShareButton;
