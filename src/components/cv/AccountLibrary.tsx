import { useState } from 'react';
import CvLibrary from './Library';
import { emptyLibrary, validLibrary, type Profile, type Library } from './model';
export default function AccountLibrary({ owner, profile, uploaded, avatar }: { owner: string; profile: Profile; uploaded: boolean; avatar?: string }) {
    const key = 'jobhot:cv:v1:' + owner.trim().toLowerCase();
    const [library, setLibrary] = useState<Library | null>(() => {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return emptyLibrary;
            const saved = JSON.parse(raw);
            return validLibrary(saved) ? saved : null;
        } catch {
            return null;
        }
    });
    if (!library || !owner) return <p role="alert">Không thể mở thư viện CV. Hãy kiểm tra tài khoản và bộ nhớ trình duyệt.</p>;
    return (
        <CvLibrary
            local
            avatar={avatar}
            profile={profile}
            library={library}
            uploaded={uploaded}
            save={async (next) => {
                localStorage.setItem(key, JSON.stringify(next));
                setLibrary(next);
            }}
            editProfile={() => document.getElementById('account-details')?.focus()}
        />
    );
}
