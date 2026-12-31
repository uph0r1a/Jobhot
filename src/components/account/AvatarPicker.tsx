import { useState, type ChangeEvent } from 'react';
import i18n from '../../i18n';
import { rest } from '../../lib/api';
import * as schemas from '../../lib/apiSchemas';
import { patchSession } from '../../lib/auth';

const MAX_BYTES = 2 * 1024 * 1024;

/** BUG-20: a new photo is saved as soon as it is chosen; the server checks the file again. */
const AvatarPicker = () => {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const pick = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        if (file.size > MAX_BYTES) return setError(i18n.t('Ảnh tối đa 2 MB.'));

        setError('');
        setBusy(true);
        const upload = new FormData();
        upload.append('file', file, file.name);
        const result = await rest('/me/avatar', { schema: schemas.sessionUser, method: 'PUT', body: upload });
        setBusy(false);
        if (!result.ok) return setError(result.message || i18n.t('Không tải được ảnh lên. Vui lòng thử lại.'));
        if (result.data?.avatar) patchSession({ avatar: result.data.avatar });
    };

    return (
        <div>
            <label className="inline-flex min-h-11 cursor-pointer items-center rounded-control border border-line-strong px-4 font-semibold focus-within:ring-2">
                {busy ? i18n.t('Đang tải ảnh lên…') : i18n.t('Đổi ảnh đại diện')}
                <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={busy} onChange={(event) => void pick(event)} />
            </label>
            {error && (
                <p role="alert" className="mt-1 text-sm font-semibold text-danger">
                    {error}
                </p>
            )}
        </div>
    );
};

export default AvatarPicker;
