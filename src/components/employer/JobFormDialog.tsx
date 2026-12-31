import i18n from '../../i18n';
import { Suspense, lazy, useState, type ChangeEvent, type FormEvent } from 'react';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { TextField, SelectField, Checkbox } from '../ui/Field';
import { Notice } from '../ui/States';
import { rest } from '../../lib/api';
import { jobFormSchema, type JobFormValues } from '../../lib/formSchemas';
import { fieldErrors } from '../../lib/zod';
import { cleanQuery, nfc, vietnamToday } from '../../lib/format';
import type { CategoryOption, EmployerJobBody, EmployerJobDetail } from '../../types/rest';
import Skeleton from '../ui/Skeleton';
import { LEVELS, LOCATIONS, withCurrent } from './constants';
import { useJobOptions } from '../../hooks/useJobOptions';
import { WORK_MODES } from '../../lib/workModes';

// The editor library is only downloaded by an employer who opens this form.
const RichTextField = lazy(() => import('./RichTextField'));

type Errors = Partial<Record<keyof JobFormValues, string>>;
type ControlEvent = ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;

interface JobFormDialogProps {
    /** `null` = a new posting. */
    job: EmployerJobDetail | null;
    /** NEW-173: an earlier posting that pre-fills a new one. Only read when `job` is null; nothing of its deadline, status or history is carried over. */
    copyOf?: EmployerJobDetail | undefined;
    categories: CategoryOption[];
    onClose: () => void;
    onSaved: (created: boolean, status?: string) => void;
}

const orNull = (value: string): string | null => (value.trim() === '' ? null : value);

// NEW-57: the API's length limits (EmployerService.ValidateJobAsync). Here, not in formSchemas.ts, which is part of the first download.
const LIMITS = { title: 200, salary: 100, description: 20_000, requirements: 20_000, responsibilities: 20_000, benefits: 20_000 } as const;

export const validateJobForm = (values: JobFormValues, today: string): Errors => {
    const errors: Errors = fieldErrors(jobFormSchema(today), values);
    for (const [field, max] of Object.entries(LIMITS) as [keyof typeof LIMITS, number][]) {
        // Measured as it is sent: composed characters, ends trimmed.
        if (!errors[field] && nfc(values[field]).trim().length > max) errors[field] = i18n.t('Tối đa {{max}} ký tự.', { max });
    }
    return errors;
};

/**
 * Create / edit a posting. `PUT` replaces the whole job, so the form carries every editable field and passes the ones it
 * does not show (gender) through untouched — editing must never silently blank data.
 */
const JobFormDialog = ({ job, copyOf, categories, onClose, onSaved }: JobFormDialogProps) => {
    const options = useJobOptions();
    // where the fields come from: the posting being edited, the one being copied, or nothing
    const source = job ?? copyOf;
    // FEAT-04
    const [requiresCv, setRequiresCv] = useState(source?.requiresCv ?? false);
    const [form, setForm] = useState<JobFormValues>({
        title: source?.title ?? '',
        salary: source?.salary ?? '',
        location: source ? source.location : (LOCATIONS[0] ?? ''),
        categoryId: source?.categoryId ? String(source.categoryId) : '',
        workType: source ? source.workType : 'Full-time',
        level: source ? source.level : (LEVELS[1] ?? ''),
        quantity: source?.quantity ? String(source.quantity) : '',
        experience: source?.experience ?? '',
        workMode: source?.workMode ?? '',
        // a copy needs its own closing date
        deadline: job?.deadline ?? '',
        description: source?.description ?? '',
        requirements: source?.requirements ?? '',
        responsibilities: source?.responsibilities ?? '',
        benefits: source?.benefits ?? '',
    });
    const [errors, setErrors] = useState<Errors>({});
    const [serverError, setServerError] = useState('');
    const [saving, setSaving] = useState(false);

    const today = vietnamToday();
    const set = (key: keyof JobFormValues) => (event: ControlEvent) => setForm((current) => ({ ...current, [key]: event.target.value }));

    const setText = (key: keyof JobFormValues) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setServerError('');

        const found = validateJobForm(form, today);
        setErrors(found);
        if (Object.keys(found).length > 0) return;

        const body: EmployerJobBody = {
            title: cleanQuery(form.title),
            description: nfc(form.description).trim(),
            requirements: orNull(nfc(form.requirements).trim()),
            benefits: orNull(nfc(form.benefits).trim()),
            responsibilities: orNull(nfc(form.responsibilities).trim()),
            salary: orNull(cleanQuery(form.salary)),
            location: form.location,
            workType: form.workType,
            level: form.level,
            categoryId: form.categoryId ? Number(form.categoryId) : null,
            quantity: form.quantity ? Number(form.quantity) : null,
            gender: source?.gender ?? null,
            experience: orNull(form.experience),
            workMode: orNull(form.workMode),
            deadline: form.deadline,
            requiresCv,
        };

        setSaving(true);
        const result = job ? await rest(`/employer/jobs/${job.id}`, { method: 'PUT', body }) : await rest('/employer/jobs', { method: 'POST', body });
        setSaving(false);

        if (!result.ok) return setServerError(result.message || i18n.t('Có lỗi xảy ra. Vui lòng thử lại.'));
        onSaved(!job, (result.data as { status?: string } | undefined)?.status);
    };

    return (
        <Dialog size="lg" title={job ? i18n.t('Chỉnh sửa tin tuyển dụng') : copyOf ? i18n.t('Sao chép tin tuyển dụng') : i18n.t('Tạo tin tuyển dụng mới')} onClose={onClose}>
            <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
                {!job && <Notice tone="info">{i18n.t('Tin mới sẽ ở trạng thái “Chờ duyệt” cho tới khi quản trị viên duyệt, sau đó mới hiển thị công khai.')}</Notice>}
                {!job && copyOf && (
                    <Notice tone="info">{i18n.t('Nội dung được chép từ “{{title}}”. Chưa có gì được lưu: hãy kiểm tra lại, chọn hạn nộp mới rồi bấm đăng.', { title: copyOf.title })}</Notice>
                )}
                {serverError && <Notice>{serverError}</Notice>}

                <TextField
                    label={i18n.t('Tiêu đề công việc')}
                    required
                    value={form.title}
                    error={errors.title}
                    onChange={set('title')}
                    maxLength={200}
                    placeholder={i18n.t('VD: Lập trình viên Full Stack')}
                />
                <div className="grid gap-5 sm:grid-cols-2">
                    <TextField label={i18n.t('Mức lương')} optional value={form.salary} error={errors.salary} onChange={set('salary')} maxLength={100} placeholder={i18n.t('VD: 20-35 triệu')} />
                    <SelectField label={i18n.t('Địa điểm')} required value={form.location} error={errors.location} onChange={set('location')}>
                        {source && !source.location && <option value="">{i18n.t('Chưa ghi, hãy chọn')}</option>}
                        {withCurrent(options.locations, source?.location).map((item) => (
                            <option key={item}>{item}</option>
                        ))}
                    </SelectField>
                    <SelectField label={i18n.t('Danh mục')} optional value={form.categoryId} onChange={set('categoryId')}>
                        <option value="">{i18n.t('Không chọn')}</option>
                        {/* The posting's own category stays visible when the list has not loaded or no longer has it. */}
                        {source?.categoryId && !categories.some((item) => item.id === source.categoryId) && (
                            <option value={source.categoryId}>{source.categoryName ?? i18n.t('Danh mục hiện tại')}</option>
                        )}
                        {categories.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.name}
                            </option>
                        ))}
                    </SelectField>
                    <SelectField label={i18n.t('Loại công việc')} required value={form.workType} error={errors.workType} onChange={set('workType')}>
                        {source && !source.workType && <option value="">{i18n.t('Chưa ghi, hãy chọn')}</option>}
                        {withCurrent(options.workTypes, source?.workType).map((item) => (
                            <option key={item} value={item}>
                                {i18n.t(item)}
                            </option>
                        ))}
                    </SelectField>
                    <SelectField label={i18n.t('Cấp bậc')} required value={form.level} error={errors.level} onChange={set('level')}>
                        {source && !source.level && <option value="">{i18n.t('Chưa ghi, hãy chọn')}</option>}
                        {withCurrent(options.levels, source?.level).map((item) => (
                            <option key={item} value={item}>
                                {i18n.t(item)}
                            </option>
                        ))}
                    </SelectField>
                    <SelectField label={i18n.t('Nơi làm việc')} optional value={form.workMode} onChange={set('workMode')}>
                        <option value="">{i18n.t('Không ghi')}</option>
                        {WORK_MODES.map((mode) => (
                            <option key={mode.key} value={mode.key}>
                                {mode.label}
                            </option>
                        ))}
                    </SelectField>
                    <SelectField label={i18n.t('Kinh nghiệm')} optional value={form.experience} onChange={set('experience')}>
                        <option value="">{i18n.t('Không chọn')}</option>
                        {withCurrent(options.experiences, source?.experience).map((item) => (
                            <option key={item} value={item}>
                                {i18n.t(item)}
                            </option>
                        ))}
                    </SelectField>
                    <TextField label={i18n.t('Số lượng tuyển')} optional type="number" min={1} max={10000} value={form.quantity} error={errors.quantity} onChange={set('quantity')} />
                    <TextField label={i18n.t('Hạn nộp hồ sơ')} required type="date" min={today} value={form.deadline} error={errors.deadline} onChange={set('deadline')} />
                </div>
                <Checkbox label={i18n.t('Yêu cầu CV khi ứng tuyển')} checked={requiresCv} onChange={(event) => setRequiresCv(event.target.checked)} />
                <Suspense fallback={<Skeleton className="h-96" />}>
                    <RichTextField
                        label={i18n.t('Mô tả công việc')}
                        required
                        value={form.description}
                        error={errors.description}
                        onChange={setText('description')}
                        placeholder={i18n.t('Mô tả chi tiết về công việc, trách nhiệm…')}
                    />
                    <RichTextField
                        label={i18n.t('Yêu cầu kỹ năng')}
                        lines
                        value={form.requirements}
                        error={errors.requirements}
                        onChange={setText('requirements')}
                        placeholder={i18n.t('Mỗi yêu cầu một dòng')}
                    />
                    <RichTextField
                        label={i18n.t('Trách nhiệm')}
                        lines
                        value={form.responsibilities}
                        error={errors.responsibilities}
                        onChange={setText('responsibilities')}
                        placeholder={i18n.t('Mỗi ý một dòng')}
                    />
                    <RichTextField label={i18n.t('Quyền lợi')} lines value={form.benefits} error={errors.benefits} onChange={setText('benefits')} placeholder={i18n.t('Mỗi quyền lợi một dòng')} />
                </Suspense>
                <div className="flex justify-end gap-3">
                    <Button variant="secondary" onClick={onClose}>
                        {i18n.t('Hủy')}
                    </Button>
                    <Button type="submit" loading={saving}>
                        {saving ? i18n.t('Đang lưu') : job ? i18n.t('Lưu thay đổi') : i18n.t('Đăng tuyển dụng')}
                    </Button>
                </div>
            </form>
        </Dialog>
    );
};

export default JobFormDialog;
