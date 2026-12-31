import i18n from '../../i18n';
import { Check } from 'lucide-react';
import { cn } from '../../lib/cn';

/** Where the person is in a short, ordered task. `current` is the 0-based step being done; steps before it are done. */
const Stepper = ({ label, steps, current }: { label: string; steps: readonly string[]; current: number }) => (
    <ol aria-label={label} className="flex flex-col gap-3 sm:flex-row sm:gap-6">
        {steps.map((step, index) => (
            <li key={step} aria-current={index === current ? 'step' : undefined} className="flex items-center gap-2 text-sm">
                <span
                    className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line-strong font-bold text-muted',
                        index < current && 'border-ink bg-ink text-cream',
                        index === current && 'border-ember bg-ember text-on-ember',
                    )}
                >
                    {index < current ? <Check className="size-4" aria-hidden="true" /> : index + 1}
                </span>
                <span className={index === current ? 'font-bold' : 'text-muted'}>
                    {step}
                    {index < current && <span className="sr-only"> {i18n.t('(đã xong)')}</span>}
                </span>
            </li>
        ))}
    </ol>
);

export default Stepper;
