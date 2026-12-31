import { useId } from 'react';
import * as Radix from '@radix-ui/react-switch';

interface SwitchProps {
    label: string;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    disabled?: boolean;
}

/** For a setting that applies at once. A choice that is sent with a form is a Checkbox. */
const Switch = ({ label, ...props }: SwitchProps) => {
    const id = useId();

    return (
        <div className="flex min-h-11 items-center gap-3">
            <Radix.Root
                id={id}
                {...props}
                className="flex h-7 w-12 shrink-0 items-center rounded-pill border border-line-strong bg-sunken px-0.5 focus-ring disabled:opacity-60 data-[state=checked]:border-ink data-[state=checked]:bg-ink"
            >
                <Radix.Thumb className="block size-5 rounded-full bg-muted transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:bg-cream" />
            </Radix.Root>
            <label htmlFor={id} className="text-sm font-semibold">
                {label}
            </label>
        </div>
    );
};

export default Switch;
