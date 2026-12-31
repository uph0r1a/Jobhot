import { cleanQuery } from './format';
import { checkEmail, checkFullName, checkLoginEmail, checkLoginPassword } from './validation';
import { judged, z } from './zod';

/**
 * The forms outside `authSchemas.ts` (TS-08). The rules and limits repeat what the API enforces (`SeekerService`, `EmployerService`, `AdminService`),
 * so a person sees the problem beside the field; the API stays the authority.
 */

const required = (value: string, message: string): string => (cleanQuery(value) ? '' : message);
const atMost = (value: string, max: number): string => (cleanQuery(value).length > max ? `Tối đa ${max} ký tự.` : '');
const optionalEmail = (value: string): string => (cleanQuery(value) ? checkEmail(value) : '');
const fullName = (value: string): string => checkFullName(value) || atMost(value, 100);

export const loginSchema = judged({ email: z.string(), password: z.string(), rememberMe: z.boolean() }, { email: (v) => checkLoginEmail(v.email), password: (v) => checkLoginPassword(v.password) });
export type LoginValues = z.output<typeof loginSchema>;

export const contactSchema = judged(
    { name: z.string(), email: z.string(), message: z.string() },
    { name: (v) => checkFullName(v.name), email: (v) => checkEmail(v.email), message: (v) => required(v.message, 'Vui lòng nhập nội dung.') },
);
export type ContactValues = z.output<typeof contactSchema>;

export const MAX_CV_SIZE = 5 * 1024 * 1024;

/** The seeker profile. Selects and the date input cannot hold a wrong value, so only free text and the file are judged. */
export const profileSchema = judged(
    { name: z.string(), email: z.string(), phone: z.string(), address: z.string(), position: z.string(), cvSize: z.number() },
    {
        name: (v) => fullName(v.name),
        email: (v) => optionalEmail(v.email),
        phone: (v) => atMost(v.phone, 20),
        address: (v) => atMost(v.address, 200),
        position: (v) => atMost(v.position, 100),
        cvSize: (v) => (v.cvSize > MAX_CV_SIZE ? 'File CV không được vượt quá 5 MB.' : ''),
    },
);

const isHttpUrl = (value: string): boolean => /^https?:\/\/[^\s/]+/i.test(value);

export const companySchema = judged(
    { name: z.string(), website: z.string(), email: z.string(), phone: z.string(), address: z.string(), description: z.string(), taxCode: z.string() },
    {
        name: (v) => required(v.name, 'Vui lòng nhập tên công ty.') || atMost(v.name, 200),
        website: (v) => (!cleanQuery(v.website) || isHttpUrl(cleanQuery(v.website)) ? atMost(v.website, 255) : 'Website phải bắt đầu bằng http:// hoặc https://'),
        email: (v) => optionalEmail(v.email),
        phone: (v) => atMost(v.phone, 20),
        taxCode: (v) => (!v.taxCode.trim() || /^\d{10}(-\d{3})?$/.test(v.taxCode.trim()) ? '' : 'Mã số thuế gồm 10 chữ số (chi nhánh thêm -001).'),
        address: (v) => required(v.address, 'Vui lòng nhập địa chỉ.') || atMost(v.address, 200),
        description: (v) => required(v.description, 'Vui lòng nhập mô tả công ty.'),
    },
);

export const categorySchema = judged({ name: z.string() }, { name: (v) => required(v.name, 'Tên danh mục không được để trống.') });

/** The administrator's user edit. Only changed fields are sent, so only those are judged: an old record with an odd e-mail can still be suspended. */
export const userEditSchema = z.object({
    fullName: z.optional(z.string().check(z.superRefine((value, context) => void (fullName(value) && context.addIssue({ code: 'custom', message: fullName(value) }))))),
    email: z.optional(z.string().check(z.superRefine((value, context) => void (checkEmail(value) && context.addIssue({ code: 'custom', message: checkEmail(value) }))))),
    role: z.optional(z.enum(['user', 'employer'])),
    status: z.optional(z.enum(['active', 'suspended'])),
});
export type UserEdit = z.output<typeof userEditSchema>;

export const jobFormSchema = (today: string) =>
    judged(
        {
            title: z.string(),
            salary: z.string(),
            location: z.string(),
            categoryId: z.string(),
            workType: z.string(),
            level: z.string(),
            quantity: z.string(),
            experience: z.string(),
            workMode: z.string(),
            deadline: z.string(),
            description: z.string(),
            requirements: z.string(),
            responsibilities: z.string(),
            benefits: z.string(),
        },
        {
            title: (v) => required(v.title, 'Vui lòng nhập tiêu đề.'),
            description: (v) => required(v.description, 'Vui lòng nhập mô tả công việc.'),
            location: (v) => (v.location ? '' : 'Vui lòng chọn địa điểm.'),
            workType: (v) => (v.workType ? '' : 'Vui lòng chọn loại công việc.'),
            level: (v) => (v.level ? '' : 'Vui lòng chọn cấp bậc.'),
            deadline: (v) => (!v.deadline ? 'Vui lòng chọn hạn nộp hồ sơ.' : v.deadline < today ? 'Hạn nộp không được ở trong quá khứ.' : ''),
            quantity: (v) => {
                const quantity = Number(v.quantity);
                return v.quantity !== '' && (!Number.isInteger(quantity) || quantity < 1 || quantity > 10_000) ? 'Số lượng từ 1 đến 10.000.' : '';
            },
        },
    );
export type JobFormValues = z.output<ReturnType<typeof jobFormSchema>>;
