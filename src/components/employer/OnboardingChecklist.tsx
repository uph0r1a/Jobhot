import i18n from '../../i18n';
import { Check } from 'lucide-react';
import Button from '../ui/Button';

interface Props {
    profileDone: boolean;
    jobDone: boolean;
    reviewDone: boolean;
    onCompany: () => void;
    onJobs: () => void;
    onCandidates: () => void;
}

/** FEAT-28: the three first steps of a new employer. Gone once all are done. */
const OnboardingChecklist = ({ profileDone, jobDone, reviewDone, onCompany, onJobs, onCandidates }: Props) => {
    if (profileDone && jobDone && reviewDone) return null;

    const steps = [
        { done: profileDone, title: i18n.t('Hoàn thiện hồ sơ công ty'), hint: i18n.t('Tên, địa chỉ và mô tả. Cần có trước khi đăng tin.'), action: i18n.t('Cập nhật hồ sơ'), go: onCompany },
        { done: jobDone, title: i18n.t('Đăng tin tuyển dụng đầu tiên'), hint: i18n.t('Mô tả vị trí bạn đang cần tuyển.'), action: i18n.t('Đến tin đăng'), go: onJobs, locked: !profileDone },
        {
            done: reviewDone,
            title: i18n.t('Xem xét ứng viên'),
            hint: i18n.t('Đổi trạng thái một đơn ứng tuyển để ứng viên biết kết quả.'),
            action: i18n.t('Đến ứng viên'),
            go: onCandidates,
            locked: !jobDone,
        },
    ];

    return (
        <section aria-labelledby="onboarding-title" className="mb-6 rounded-card border border-line bg-surface p-5">
            <h2 id="onboarding-title" className="font-sans text-lg tracking-normal">
                {i18n.t('Bắt đầu tuyển dụng')}
            </h2>
            <p className="tnum mt-1 text-sm text-muted">{i18n.t('Đã xong {{length}}/3 bước', { length: steps.filter((step) => step.done).length })}</p>
            <ol className="mt-3 divide-y divide-line">
                {steps.map((step, index) => (
                    <li key={step.title} className="flex flex-wrap items-center gap-3 py-3">
                        <span aria-hidden="true" className="tnum flex size-8 items-center justify-center rounded-full border border-line text-sm font-bold">
                            {step.done ? <Check className="size-4" /> : index + 1}
                        </span>
                        <div className="min-w-0 flex-1 basis-48">
                            <p className="text-sm font-bold">
                                {step.title}
                                {step.done && <span className="sr-only"> {i18n.t('(đã xong)')}</span>}
                            </p>
                            <p className="text-xs text-muted">{step.hint}</p>
                        </div>
                        {!step.done && !step.locked && (
                            <Button variant="secondary" onClick={step.go}>
                                {step.action}
                            </Button>
                        )}
                    </li>
                ))}
            </ol>
        </section>
    );
};

export default OnboardingChecklist;
