import { useState, type ChangeEvent, type FormEvent } from 'react';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import { TextField, SelectField, TextArea } from '../ui/Field';
import { Notice } from '../ui/States';
import { rest } from '../../lib/api';
import { cleanQuery, nfc } from '../../lib/format';
import type { CategoryOption, EmployerJobBody, EmployerJobDetail } from '../../types/rest';
import { EXPERIENCES, JOB_TYPES, LEVELS, LOCATIONS, withCurrent } from './constants';

interface FormValues {
    title: string;
    salary: string;
    location: string;
    categoryId: string;
    workType: string;
    level: string;
    quantity: string;
    experience: string;
    deadline: string;
    description: string;
    requirements: string;
    responsibilities: string;
    benefits: string;
}

type Errors = Partial<Record<keyof FormValues, string>>;
type ControlEvent = ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;

interface JobFormDialogProps {
    /** `null` = a new posting. */
    job: EmployerJobDetail | null;
    categories: CategoryOption[];
    onClose: () => void;
    onSaved: (created: boolean) => void;
}

/** Today as yyyy-MM-dd in Vietnam (UTC+7, no DST) — the same "today" the API uses for deadlines (ADR 0003 rule 4). */
export const todayInVietnam = (now: Date = new Date()): string => new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

const orNull = (value: string): string | null => (value.trim() === '' ? null : value);

export const validateJobForm = (values: FormValues, today: string): Errors => {
    const errors: Errors = {};
    if (!cleanQuery(values.title)) errors.title = 'Vui lòng nhập tiêu đề.';
    if (!cleanQuery(values.description)) errors.description = 'Vui lòng nhập mô tả công việc.';
    if (!values.location) errors.location = 'Vui lòng chọn địa điểm.';
    if (!values.workType) errors.workType = 'Vui lòng chọn loại công việc.';
    if (!values.level) errors.level = 'Vui lòng chọn cấp bậc.';

    if (!values.deadline) errors.deadline = 'Vui lòng chọn hạn nộp hồ sơ.';
    else if (values.deadline < today) errors.deadline = 'Hạn nộp không được ở trong quá khứ.';

    if (values.quantity !== '') {
        const quantity = Number(values.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10_000) errors.quantity = 'Số lượng từ 1 đến 10.000.';
    }

    return errors;
};

/**
 * Create / edit a posting. `PUT` replaces the whole job, so the form carries every editable field and passes the ones it
 * does not show (gender) through untouched — editing must never silently blank data.
 */
const JobFormDialog = ({ job, categories, onClose, onSaved }: JobFormDialogProps) => {
    const [form, setForm] = useState<FormValues>({
        title: job?.title ?? '',
        salary: job?.salary ?? '',
        location: job?.location ?? LOCATIONS[0] ?? '',
        categoryId: job?.categoryId ? String(job.categoryId) : '',
        workType: job?.workType ?? JOB_TYPES[0] ?? '',
        level: job?.level ?? LEVELS[1] ?? '',
        quantity: job?.quantity ? String(job.quantity) : '',
        experience: job?.experience ?? '',
        deadline: job?.deadline ?? '',
        description: job?.description ?? '',
        requirements: job?.requirements ?? '',
        responsibilities: job?.responsibilities ?? '',
        benefits: job?.benefits ?? '',
    });
    const [errors, setErrors] = useState<Errors>({});
    const [serverError, setServerError] = useState('');
    const [saving, setSaving] = useState(false);

    const today = todayInVietnam();
    const set = (key: keyof FormValues) => (event: ControlEvent) => setForm((current) => ({ ...current, [key]: event.target.value }));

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
            gender: job?.gender ?? null,
            experience: orNull(form.experience),
            deadline: form.deadline,
        };

        setSaving(true);
        const result = job ? await rest(`/employer/jobs/${job.id}`, { method: 'PUT', body }) : await rest('/employer/jobs', { method: 'POST', body });
        setSaving(false);

        if (!result.ok) return setServerError(result.message || 'Có lỗi xảy ra. Vui lòng thử lại.');
        onSaved(!job);
    };

    return (
        <Dialog size="lg" title={job ? 'Chỉnh sửa tin tuyển dụng' : 'Tạo tin tuyển dụng mới'} onClose={onClose}>
            <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
                {!job && <Notice tone="info">Tin mới sẽ ở trạng thái “Chờ duyệt” cho tới khi quản trị viên duyệt, sau đó mới hiển thị công khai.</Notice>}
                {serverError && <Notice>{serverError}</Notice>}

                <TextField label="Tiêu đề công việc" required value={form.title} error={errors.title} onChange={set('title')} maxLength={200} placeholder="VD: Lập trình viên Full Stack" />
                <div className="grid gap-5 sm:grid-cols-2">
                    <TextField label="Mức lương" optional value={form.salary} onChange={set('salary')} maxLength={100} placeholder="VD: 20-35 triệu" />
                    <SelectField label="Địa điểm" required value={form.location} error={errors.location} onChange={set('location')}>
                        {withCurrent(LOCATIONS, job?.location).map((item) => (
                            <option key={item}>{item}</option>
                        ))}
                    </SelectField>
                    <SelectField label="Danh mục" optional value={form.categoryId} onChange={set('categoryId')}>
                        <option value="">Không chọn</option>
                        {categories.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.name}
                            </option>
                        ))}
                    </SelectField>
                    <SelectField label="Loại công việc" required value={form.workType} error={errors.workType} onChange={set('workType')}>
                        {withCurrent(JOB_TYPES, job?.workType).map((item) => (
                            <option key={item}>{item}</option>
                        ))}
                    </SelectField>
                    <SelectField label="Cấp bậc" required value={form.level} error={errors.level} onChange={set('level')}>
                        {withCurrent(LEVELS, job?.level).map((item) => (
                            <option key={item}>{item}</option>
                        ))}
                    </SelectField>
                    <SelectField label="Kinh nghiệm" optional value={form.experience} onChange={set('experience')}>
                        <option value="">Không chọn</option>
                        {withCurrent(EXPERIENCES, job?.experience).map((item) => (
                            <option key={item}>{item}</option>
                        ))}
                    </SelectField>
                    <TextField label="Số lượng tuyển" optional type="number" min={1} max={10000} value={form.quantity} error={errors.quantity} onChange={set('quantity')} />
                    <TextField label="Hạn nộp hồ sơ" required type="date" min={today} value={form.deadline} error={errors.deadline} onChange={set('deadline')} />
                </div>
                <TextArea
                    label="Mô tả công việc"
                    required
                    rows={5}
                    value={form.description}
                    error={errors.description}
                    onChange={set('description')}
                    placeholder="Mô tả chi tiết về công việc, trách nhiệm…"
                />
                <TextArea label="Yêu cầu kỹ năng" optional rows={4} value={form.requirements} onChange={set('requirements')} placeholder="Mỗi yêu cầu một dòng" />
                <TextArea label="Trách nhiệm" optional rows={3} value={form.responsibilities} onChange={set('responsibilities')} placeholder="Mỗi ý một dòng" />
                <TextArea label="Quyền lợi" optional rows={3} value={form.benefits} onChange={set('benefits')} placeholder="Mỗi quyền lợi một dòng" />
                <div className="flex justify-end gap-3">
                    <Button variant="outline" onClick={onClose}>
                        Hủy
                    </Button>
                    <Button type="submit" loading={saving}>
                        {saving ? 'Đang lưu' : job ? 'Lưu thay đổi' : 'Đăng tuyển dụng'}
                    </Button>
                </div>
            </form>
        </Dialog>
    );
};

export default JobFormDialog;
