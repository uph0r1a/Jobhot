import { Share2 } from 'lucide-react';
import Button from '../ui/Button';
import { useToast } from '../../providers/AppProviders';

interface Props {
    title: string;
    text: string;
    /** Defaults to the page the person is on. */
    url?: string;
}

/** Opens the phone's share sheet when there is one, otherwise copies the link; either way the person is told what happened. */
const ShareButton = ({ title, text, url }: Props) => {
    const toast = useToast();

    const share = async () => {
        const link = url ?? window.location.href;
        try {
            if (typeof navigator.share === 'function') {
                await navigator.share({ title, text, url: link });
                return;
            }
            await navigator.clipboard.writeText(link);
            toast('Đã sao chép liên kết');
        } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') return; // closed the share sheet
            toast('Không thể chia sẻ. Hãy sao chép liên kết trên thanh địa chỉ.', 'error');
        }
    };

    return (
        <Button variant="ghost" size="md" onClick={() => void share()} aria-label="Chia sẻ việc làm">
            <Share2 className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Chia sẻ</span>
        </Button>
    );
};

export default ShareButton;
