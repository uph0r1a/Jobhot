import AccountLibrary from '../components/cv/AccountLibrary';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { FileText, Upload } from 'lucide-react';
import Avatar from '../components/ui/Avatar';
import Button from '../components/ui/Button';
import Chip from '../components/ui/Chip';
import { TextField, SelectField, TextArea } from '../components/ui/Field';
import { Notice, ErrorState } from '../components/ui/States';
import Skeleton from '../components/ui/Skeleton';
import { useToast } from '../providers/AppProviders';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { patchSession, useSession } from '../lib/auth';
import { cleanQuery, nfc } from '../lib/format';
import { WORK_TYPES } from '../types/api';
import type { ProfileDto } from '../types/rest';

interface ProfileForm {
    name: string;
    email: string;
    phone: string;
    dob: string;
    gender: string;
    address: string;
    position: string;
    experience: string;
    industry: string;
    jobType: string;
    skills: string;
    bio: string;
}

const CATEGORIES = ['Công nghệ thông tin', 'Marketing / PR', 'Thiết kế', 'Kế toán / Kiểm toán', 'Kinh doanh / Bán hàng', 'Nhân sự', 'Dịch vụ khách hàng'];
const EXPERIENCES = ['Không yêu cầu', 'Dưới 1 năm', '1-2 năm', '2-3 năm', '3-5 năm', 'Trên 5 năm'];
const MAX_CV_SIZE = 5 * 1024 * 1024;

const fileToBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Unreadable file')));
    reader.onerror = reject;
    reader.readAsDataURL(file);
});

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
    <section className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
        <h2 className="mb-5 text-2xl">{title}</h2>
        <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
);

const Account = () => {
    useDocumentTitle('Hồ sơ của tôi');
    const session = useSession();
    const toast = useToast();
    const fileRef = useRef<HTMLInputElement>(null);

    const [profile, setProfile] = useState<ProfileForm | null>(null);
    const [loadError, setLoadError] = useState('');
    const [cvFile, setCvFile] = useState<File | null>(null);
    const [owner, setOwner] = useState('');
    const [existingCv, setExistingCv] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setLoadError('');
        setProfile(null);
        const result = await rest<ProfileDto>('/me/profile');

        if (!result.ok || !result.data) return setLoadError(result.message || 'Không tải được hồ sơ.');
        const user = result.data;
        setProfile({
            name: user.fullName || session.name || '',
            email: user.email || session.email || '',
            phone: user.phone || '',
            dob: user.dob || '',
            gender: user.gender || 'Nam',
            address: user.address || '',
            position: user.position || '',
            experience: user.experience || 'Không yêu cầu',
            industry: user.industry || 'Công nghệ thông tin',
            jobType: WORK_TYPES[0],
            skills: user.skills || '',
            bio: user.bio || '',
        });
        setOwner(user.email || session.email || '');
        setExistingCv(user.cvName || '');
    }, [session.name, session.email]);

    useEffect(() => { void load(); // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per visit
    }, []);

    const set = (key: keyof ProfileForm) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        setProfile((current) => (current ? { ...current, [key]: event.target.value } : current));

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!profile) return;
        setError('');

        if (cvFile && cvFile.size > MAX_CV_SIZE) return setError('File CV không được vượt quá 5 MB.');

        setSaving(true);
        const payload: ProfileForm & { cv?: string; cvName?: string } = { ...profile, name: cleanQuery(profile.name), bio: nfc(profile.bio), skills: nfc(profile.skills) };
        if (cvFile) {
            payload.cv = await fileToBase64(cvFile);
            payload.cvName = cvFile.name;
        }

        const result = await rest<ProfileDto>('/me/profile', { method: 'PUT', body: { ...payload, fullName: payload.name } });
        setSaving(false);

        if (!result.ok) return setError(result.message || 'Có lỗi xảy ra. Vui lòng thử lại.');

        patchSession({ name: result.data?.fullName ?? payload.name, email: result.data?.email ?? payload.email, ...(result.data?.avatar && { avatar: result.data.avatar }) });
        cvFile && setExistingCv(cvFile.name);
        setCvFile(null);
        toast('Đã lưu hồ sơ');
    };

    if (loadError) return <div className="mx-auto max-w-page px-page py-16"><ErrorState message={loadError} onRetry={load} /></div>;

    if (!profile) {
        return (
            <div className="mx-auto max-w-3xl px-page py-10" role="status" aria-label="Đang tải hồ sơ">
                <Skeleton className="mb-6 h-12 w-64" />
                <Skeleton className="h-80 rounded-[28px]" />
            </div>
        );
    }

    const skillTags = profile.skills.split(',').map((skill) => skill.trim()).filter(Boolean);

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <AccountLibrary key={owner} owner={owner} profile={profile} uploaded={Boolean(existingCv || (cvFile && cvFile.size <= MAX_CV_SIZE))} avatar={session.avatar || undefined} />
            <div id="account-details" tabIndex={-1} className="max-w-3xl">
                <div className="flex items-center gap-4">
                    <Avatar name={profile.name} src={session.avatar} size="xl" />
                    <div>
                        <h2 className="text-[32px] md:text-4xl">{profile.name || 'Hồ sơ của tôi'}</h2>
                        <p className="mt-1 text-[15px] text-muted">{profile.position || 'Chưa cập nhật vị trí'} · {profile.experience}</p>
                    </div>
                </div>

                <form onSubmit={save} className="mt-8 flex flex-col gap-6">
                    {error && <Notice>{error}</Notice>}

                    <Section title="Thông tin cá nhân">
                        <TextField label="Họ và tên" required value={profile.name} onChange={set('name')} autoComplete="name" />
                        <TextField label="Email" type="email" value={profile.email} onChange={set('email')} autoComplete="email" />
                        <TextField label="Số điện thoại" type="tel" value={profile.phone} onChange={set('phone')} autoComplete="tel" />
                        <TextField label="Ngày sinh" type="date" value={profile.dob} onChange={set('dob')} autoComplete="bday" />
                        <SelectField label="Giới tính" value={profile.gender} onChange={set('gender')}>
                            <option>Nam</option><option>Nữ</option><option>Khác</option>
                        </SelectField>
                        <TextField label="Địa chỉ" value={profile.address} onChange={set('address')} autoComplete="street-address" />
                    </Section>

                    <Section title="Thông tin nghề nghiệp">
                        <TextField label="Vị trí mong muốn" value={profile.position} onChange={set('position')} />
                        <SelectField label="Kinh nghiệm" value={profile.experience} onChange={set('experience')}>{EXPERIENCES.map((item) => <option key={item}>{item}</option>)}</SelectField>
                        <SelectField label="Ngành nghề" value={profile.industry} onChange={set('industry')}>
                            {[...new Set([profile.industry, ...CATEGORIES])].map((item) => <option key={item}>{item}</option>)}
                        </SelectField>
                        <SelectField label="Loại công việc mong muốn" value={profile.jobType} onChange={set('jobType')}>{WORK_TYPES.map((item) => <option key={item}>{item}</option>)}</SelectField>
                        <div className="sm:col-span-2">
                            <TextField label="Kỹ năng" hint="Phân cách bằng dấu phẩy." value={profile.skills} onChange={set('skills')} placeholder="React, Node.js, Python" />
                            {skillTags.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{skillTags.map((skill) => <Chip key={skill} tone="sunken">{skill}</Chip>)}</div>}
                        </div>
                        <TextArea className="sm:col-span-2" label="Giới thiệu bản thân" rows={4} value={profile.bio} onChange={set('bio')} />
                    </Section>

                    <section className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                        <h2 className="mb-5 text-2xl">CV của bạn</h2>
                        <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full flex-col items-center gap-1.5 rounded-card border-[1.5px] border-dashed border-line-strong px-4 py-8 text-center hover:bg-sunken focus-ring">
                            {cvFile || existingCv ? <FileText className="size-8" aria-hidden="true" /> : <Upload className="size-8" aria-hidden="true" />}
                            <span className="text-[15px] font-bold">{cvFile ? cvFile.name : existingCv || 'Tải CV lên'}</span>
                            <span className="text-[13px] text-muted">{cvFile ? `${Math.round(cvFile.size / 1024)} KB · nhấn để đổi file` : existingCv ? 'CV hiện tại · nhấn để thay thế' : 'PDF, DOC, DOCX — tối đa 5 MB'}</span>
                        </button>
                        <input ref={fileRef} type="file" accept=".pdf,.doc,.docx" className="sr-only" tabIndex={-1} aria-label="Chọn file CV" onChange={(event) => setCvFile(event.target.files?.[0] ?? null)} />
                    </section>

                    <div className="flex gap-3">
                        <Button type="submit" size="lg" loading={saving}>{saving ? 'Đang lưu' : 'Lưu thay đổi'}</Button>
                        <Button variant="outline" size="lg" disabled={saving} onClick={load}>Hoàn tác</Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default Account;
