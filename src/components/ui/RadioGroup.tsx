import { useId } from 'react';
import * as Radix from '@radix-ui/react-radio-group';

interface RadioGroupProps {
    legend: string;
    options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
    value?: string;
    defaultValue?: string;
    onValueChange?: (value: string) => void;
    name?: string;
}

/** One choice out of a few; arrow keys move the choice. */
const RadioGroup = ({ legend, options, ...props }: RadioGroupProps) => {
    const id = useId();

    return (
        <div>
            <p id={id} className="mb-1.5 text-sm font-bold">
                {legend}
            </p>
            <Radix.Root aria-labelledby={id} {...props}>
                {options.map((option) => (
                    <div key={option.value} className="flex min-h-11 items-center gap-3">
                        <Radix.Item
                            id={`${id}-${option.value}`}
                            value={option.value}
                            disabled={option.disabled ?? false}
                            className="flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line-strong bg-surface focus-ring disabled:opacity-60 data-[state=checked]:border-ink"
                        >
                            <Radix.Indicator className="block size-2.5 rounded-full bg-ink" />
                        </Radix.Item>
                        <label htmlFor={`${id}-${option.value}`} className="text-sm">
                            {option.label}
                        </label>
                    </div>
                ))}
            </Radix.Root>
        </div>
    );
};

export default RadioGroup;
