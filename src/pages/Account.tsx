import { useIndustries } from '../hooks/useIndustries';
import { useJobOptions } from '../hooks/useJobOptions';
import i18n from '../i18n';
import AccountLibrary from '../components/cv/AccountLibrary';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { FileText, Upload } from 'lucide-react';
import Avatar from '../components/ui/Avatar';
import AvatarPicker from '../components/account/AvatarPicker';
import Button from '../components/ui/Button';
import Chip from '../components/ui/Chip';
import { TextField, SelectField, TextArea } from '../components/ui/Field';
import { Notice, ErrorState } from '../components/ui/States';
import Skeleton from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import EmailVerificationNotice from '../components/account/EmailVerificationNotice';
import ConsentNotice from '../components/account/ConsentNotice';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { rest } from '../lib/api';
import { MAX_CV_SIZE, profileSchema } from '../lib/formSchemas';
import { fieldErrors, type z } from '../lib/zod';
import { patchSession, useSession } from '../lib/auth';
import { cleanQuery, nfc, vietnamToday } from '../lib/format';
import * as schemas from '../lib/apiSchemas';
import type { UpdateProfileBody } from '../lib/api.generated';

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
    skills: string;
    bio: string;
    education: string;
}


const Section = ({ title, children }: { title: string; children: ReactNode }) => (
    <section className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
        <h2 className="mb-5 text-2xl">{title}</h2>
        <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </section>
);

// NEW-121: the newest date of birth the server accepts (15 years before today in Vietnam).
const latestBirthday = (): string => {
    const today = vietnamToday();
    return `${Number(today.slice(0, 4)) - 15}${today.slice(4)}`.replace('-02-29', '-02-28');
};

const Account = () => {
    const industries = useIndustries();
    const jobOptions = useJobOptions();
    useDocumentTitle(i18n.t('Hồ sơ của tôi'));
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
    const [fieldError, setFieldError] = useState<ReturnType<typeof fieldErrors<z.input<typeof profileSchema>>>>({});

    const load = useCallback(async () => {
        setLoadError('');
        setProfile(null);
        const result = await rest('/me/profile', { schema: schemas.profile });

        if (!result.ok || !result.data) return setLoadError(result.message || i18n.t('Không tải được hồ sơ.'));
        const user = result.data;
        setProfile({
            name: user.fullName || session.name || '',
            email: user.email || session.email || '',
            phone: user.phone || '',
            dob: user.dob || '',
            gender: user.gender || '',
            address: user.address || '',
            position: user.position || '',
            experience: user.experience || '',
            industry: user.industry || '',
            skills: user.skills || '',
            bio: user.bio || '',
            education: user.education || '',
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

        const invalid = fieldErrors(profileSchema, { ...profile, cvSize: cvFile?.size ?? 0 });
        setFieldError(invalid);
        // The file has no input of its own to hang the message on, so it goes to the notice above the form.
        if (invalid.cvSize) setError(invalid.cvSize);
        if (Object.keys(invalid).length > 0) return;

        setSaving(true);
        // The CV is a file upload of its own (API-06); it goes first, so a refused file is reported before anything else changes.
        if (cvFile) {
            const upload = new FormData();
            upload.append('file', cvFile, cvFile.name);
            const uploaded = await rest('/me/cv', { schema: schemas.profile, method: 'PUT', body: upload });
            if (!uploaded.ok) {
                setSaving(false);
                return setError(uploaded.message || i18n.t('Không tải được CV lên. Vui lòng thử lại.'));
            }
            setExistingCv(uploaded.data?.cvName || cvFile.name);
            setCvFile(null);
        }

        const payload: ProfileForm = { ...profile, name: cleanQuery(profile.name), bio: nfc(profile.bio), skills: nfc(profile.skills) };
        const result = await rest('/me/profile', { schema: schemas.profile, method: 'PUT', body: {
                fullName: payload.name,
                email: payload.email,
                phone: payload.phone,
                dob: payload.dob,
                gender: payload.gender,
                address: payload.address,
                position: payload.position,
                experience: payload.experience,
                skills: payload.skills,
                industry: payload.industry,
                bio: payload.bio,
                education: payload.education,
            } satisfies UpdateProfileBody,
        });
        setSaving(false);

        if (!result.ok) return setError(result.message || i18n.t('Có lỗi xảy ra. Vui lòng thử lại.'));

        patchSession({ name: result.data?.fullName ?? payload.name, email: result.data?.email ?? payload.email, ...(result.data?.avatar && { avatar: result.data.avatar }) });
        toast(i18n.t('Đã lưu hồ sơ'));
    };

    if (loadError) return <div className="mx-auto max-w-page px-page py-16"><ErrorState message={loadError} onRetry={load} /></div>;

    if (!profile) {
        return (
            <div className="mx-auto max-w-3xl px-page py-10" role="status" aria-label={i18n.t('Đang tải hồ sơ')}>
                <Skeleton className="mb-6 h-12 w-64" />
                <Skeleton className="h-80 rounded-[28px]" />
            </div>
        );
    }

    const skillTags = profile.skills.split(',').map((skill) => skill.trim()).filter(Boolean);

    return (
        <div className="mx-auto max-w-page px-page pb-16 pt-6 md:pt-10">
            <ConsentNotice />
            <EmailVerificationNotice />
            <AccountLibrary key={owner} owner={owner} profile={profile} uploaded={Boolean(existingCv || (cvFile && cvFile.size <= MAX_CV_SIZE))} avatar={session.avatar || undefined} />
            <div id="account-details" tabIndex={-1} className="max-w-3xl">
                <div className="flex items-center gap-4">
                    <Avatar name={profile.name} src={session.avatar} size="xl" />
                    <AvatarPicker />
                    <div>
                        <h2 className="text-[32px] md:text-4xl">{profile.name || i18n.t('Hồ sơ của tôi')}</h2>
                        <p className="mt-1 text-[15px] text-muted">{[profile.position || i18n.t('Chưa cập nhật vị trí'), profile.experience].filter(Boolean).join(' · ')}</p>
                    </div>
                </div>

                <form onSubmit={save} noValidate className="mt-8 flex flex-col gap-6">
                    {error && <Notice>{error}</Notice>}

                    <Section title={i18n.t('Thông tin cá nhân')}>
                        <TextField label={i18n.t('Họ và tên')} required value={profile.name} onChange={set('name')} error={fieldError.name} autoComplete="name" />
                        <TextField label="Email" type="email" value={profile.email} readOnly hint={i18n.t('Đổi email trong Cài đặt tài khoản.')} error={fieldError.email} autoComplete="email" />
                        <TextField label={i18n.t('Số điện thoại')} type="tel" value={profile.phone} onChange={set('phone')} error={fieldError.phone} autoComplete="tel" />
                        <TextField label={i18n.t('Ngày sinh')} type="date" min="1900-01-01" max={latestBirthday()} value={profile.dob} onChange={set('dob')} autoComplete="bday" />
                        <SelectField label={i18n.t('Giới tính')} value={profile.gender} onChange={set('gender')}>
                            <option value="">{i18n.t('Chưa chọn')}</option><option value="Nam">{i18n.t('Nam')}</option>
<option value="Nữ">{i18n.t('Nữ')}</option>
<option value="Khác">{i18n.t('Khác')}</option>
                        </SelectField>
                        <TextField label={i18n.t('Địa chỉ')} value={profile.address} onChange={set('address')} error={fieldError.address} autoComplete="street-address" />
                    </Section>

                    <Section title={i18n.t('Thông tin nghề nghiệp')}>
                        <TextField label={i18n.t('Vị trí mong muốn')} value={profile.position} onChange={set('position')} error={fieldError.position} />
                        <SelectField label={i18n.t('Kinh nghiệm')} value={profile.experience} onChange={set('experience')}><option value="">{i18n.t('Chưa chọn')}</option>{[...new Set([profile.experience, ...jobOptions.experiences])].filter(Boolean).map((item) => <option key={item} value={item}>{i18n.t(item ?? '')}</option>)}</SelectField>
                        <SelectField label={i18n.t('Ngành nghề')} value={profile.industry} onChange={set('industry')}>
                            <option value="">{i18n.t('Chưa chọn')}</option>{[...new Set([profile.industry, ...industries])].filter(Boolean).map((item) => <option key={item} value={item}>{i18n.t(item ?? '')}</option>)}
                        </SelectField>
                        <div className="sm:col-span-2">
                            <TextField label={i18n.t('Kỹ năng')} hint={i18n.t('Phân cách bằng dấu phẩy.')} value={profile.skills} onChange={set('skills')} placeholder="React, Node.js, Python" />
                            {skillTags.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{skillTags.map((skill) => <Chip key={skill} tone="sunken">{skill}</Chip>)}</div>}
                        </div>
                        <TextField className="sm:col-span-2" label={i18n.t('Học vấn')} maxLength={255} value={profile.education} onChange={set('education')} />
                        <TextArea className="sm:col-span-2" label={i18n.t('Giới thiệu bản thân')} rows={4} value={profile.bio} onChange={set('bio')} />
                    </Section>

                    <section className="rounded-[28px] border border-line bg-surface p-6 sm:p-8">
                        <h2 className="mb-5 text-2xl">{i18n.t('CV của bạn')}</h2>
                        <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full flex-col items-center gap-1.5 rounded-card border-[1.5px] border-dashed border-line-strong px-4 py-8 text-center hover:bg-sunken focus-ring">
                            {cvFile || existingCv ? <FileText className="size-8" aria-hidden="true" /> : <Upload className="size-8" aria-hidden="true" />}
                            <span className="text-[15px] font-bold">{cvFile ? cvFile.name : existingCv || i18n.t('Tải CV lên')}</span>
                            <span className="text-[13px] text-muted">{cvFile ? i18n.t('{{value}} KB · nhấn để đổi file', { value: Math.round(cvFile.size / 1024) }) : existingCv ? i18n.t('CV hiện tại · nhấn để thay thế') : i18n.t('PDF, DOC, DOCX — tối đa 5 MB')}</span>
                        </button>
                        <input ref={fileRef} type="file" accept=".pdf,.doc,.docx" className="sr-only" tabIndex={-1} aria-label={i18n.t('Chọn file CV')} onChange={(event) => setCvFile(event.target.files?.[0] ?? null)} />
                    </section>

                    <div className="flex gap-3">
                        <Button type="submit" size="lg" loading={saving}>{saving ? i18n.t('Đang lưu') : i18n.t('Lưu thay đổi')}</Button>
                        <Button variant="secondary" size="lg" disabled={saving} onClick={load}>{i18n.t('Hoàn tác')}</Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default Account;
