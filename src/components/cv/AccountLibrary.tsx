import i18n from '../../i18n';
import { useState } from 'react';
import CvLibrary from './Library';
import { libraryKey, readLibrary, type Profile, type Library } from './model';
export default function AccountLibrary({ owner, profile, uploaded, avatar }: { owner: string; profile: Profile; uploaded: boolean; avatar?: string }) {
    const [library, setLibrary] = useState<Library | null>(() => readLibrary(owner));
    if (!library || !owner) return <p role="alert">{i18n.t('Không thể mở thư viện CV. Hãy kiểm tra tài khoản và bộ nhớ trình duyệt.')}</p>;
    return (
        <CvLibrary
            local
            avatar={avatar}
            profile={profile}
            library={library}
            uploaded={uploaded}
            save={async (next) => {
                localStorage.setItem(libraryKey(owner), JSON.stringify(next));
                setLibrary(next);
            }}
            editProfile={() => document.getElementById('account-details')?.focus()}
        />
    );
}
